import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { API_URL } from '../../core/api/api-url';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { SincronizzazioneService } from '../../core/sincronizzazione/sincronizzazione.service';
import { AziendaLocale, LOCAL_DB } from '../../db/db-locale';
import {
  Rimozione,
  annullaRimozione,
  rimuoviAnnullabile,
} from '../../shared/rimozione-annullabile';
import { uuidv7 } from '../../shared/uuid';
import {
  Azienda,
  DatiAzienda,
  LetturaAzienda,
  chiave,
  partitaIvaValida,
  pulisciPartitaIva,
  senzaDoppioni,
} from './fornitori.regole';

const FORNITORI = 'suppliers';

/** Nella copia locale un'azienda «da completare» non ha id: la si conserva con questo, derivato dal nome. */
const ID_DA_COMPLETARE = 'da-completare:';

/**
 * Indagine di mercato (voce 1.18a). Letture dal server con copia locale per lavorare offline (anche le aziende
 * trovate negli altri moduli); scritture solo dalla outbox (`PUT /api/suppliers/{id}`).
 */
@Injectable({ providedIn: 'root' })
export class FornitoriService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = `${inject(API_URL)}/${FORNITORI}`;
  private readonly db = inject(LOCAL_DB);
  private readonly sync = inject(SincronizzazioneService);
  private readonly profile = inject(ProfiloService);

  /** L'elenco unico per nome, dal server o, senza rete, dalla copia locale. */
  async load(): Promise<{ aziende: Azienda[]; offline: boolean }> {
    const pending = await this.sync.pendingByEntity(FORNITORI);
    let remote: Azienda[];
    try {
      remote = await firstValueFrom(this.http.get<Azienda[]>(this.apiUrl));
    } catch {
      return { aziende: await this.fromLocal(), offline: true };
    }
    const tenantId = (await this.profile.load())?.tenant?.id ?? '';
    const toPut = remote
      .filter((a) => !a.id || !pending.has(a.id))
      .map((a) => ({ ...a, id: a.id ?? ID_DA_COMPLETARE + a.key, tenantId }));
    await this.db.transaction('rw', this.db.suppliers, async () => {
      const keep = new Set([...pending.keys(), ...toPut.map((a) => a.id)]);
      const stale = (await this.db.suppliers.toCollection().primaryKeys()).filter(
        (k) => !keep.has(k),
      );
      await this.db.suppliers.bulkDelete(stale);
      await this.db.suppliers.bulkPut(toPut);
    });
    return { aziende: await this.fromLocal(), offline: false };
  }

  /** Nuova azienda, o scheda completata di un'azienda trovata negli altri moduli (`daCompletare`). */
  async create(dati: DatiAzienda, daCompletare: Azienda | null = null): Promise<void> {
    const id = uuidv7();
    const piva = pulisciPartitaIva(dati.vatNumber);
    await this.db.transaction('rw', this.db.suppliers, async () => {
      if (daCompletare) await this.db.suppliers.delete(ID_DA_COMPLETARE + daCompletare.key);
      await this.db.suppliers.delete(ID_DA_COMPLETARE + chiave(dati.name));
      await this.db.suppliers.put({
        ...dati,
        vatNumber: piva,
        id,
        key: chiave(dati.name),
        vatValid: piva ? partitaIvaValida(piva) : null,
        version: 0,
        toComplete: false,
        usedFor: daCompletare?.usedFor ?? [],
        foundIn: daCompletare?.foundIn ?? [],
      });
    });
    await this.sync.enqueue(FORNITORI, 'create', { id, ...dati, vatNumber: piva });
    void this.sync.flush();
  }

  async save(a: Azienda, dati: DatiAzienda): Promise<void> {
    if (!a.id) return;
    const piva = pulisciPartitaIva(dati.vatNumber);
    await this.db.suppliers.update(a.id, {
      ...dati,
      vatNumber: piva,
      key: chiave(dati.name),
      vatValid: piva ? partitaIvaValida(piva) : null,
    });
    await this.sync.enqueue(FORNITORI, 'update', { id: a.id, ...dati, vatNumber: piva });
    void this.sync.flush();
  }

  /** «Togli dall'elenco»: l'azienda torna «da completare» se compare negli altri moduli (al prossimo caricamento). */
  async remove(a: Azienda): Promise<Rimozione<AziendaLocale> | null> {
    if (!a.id) return null;
    return rimuoviAnnullabile(this.sync, this.db.suppliers, FORNITORI, a.id);
  }

  async annullaRimozione(rimozione: Rimozione<AziendaLocale>): Promise<boolean> {
    return annullaRimozione(this.sync, this.db.suppliers, rimozione);
  }

  /**
   * «Compila in automatico» (voce 1.18a2): il server fa leggere all'IA un documento (foto, PDF, fattura XML) o un
   * testo e risponde con i dati trovati. Solo online, e non salva niente: non passa dalla coda.
   */
  async leggi(documento: { file: File } | { testo: string }): Promise<LetturaAzienda> {
    const corpo =
      'file' in documento
        ? { mimeType: tipoDocumento(documento.file), data: await base64(documento.file) }
        : { text: documento.testo };
    return firstValueFrom(this.http.post<LetturaAzienda>(`${this.apiUrl}/read`, corpo));
  }

  private async fromLocal(): Promise<Azienda[]> {
    const righe = (await this.db.suppliers.toArray()) as unknown as Azienda[];
    return senzaDoppioni(
      righe.map((a) => (a.id?.startsWith(ID_DA_COMPLETARE) ? { ...a, id: null } : a)),
    ).sort((a, b) => a.name.localeCompare(b.name, 'it'));
  }
}

/** Massimo del server per un documento da leggere. */
export const MASSIMO_BYTE_DOCUMENTO = 10 * 1024 * 1024;

/** Il browser non sempre dà il tipo di una fattura XML: si riconosce dall'estensione. */
export function tipoDocumento(file: File): string {
  if (/\.xml$/i.test(file.name)) return 'text/xml';
  return file.type || 'application/octet-stream';
}

function base64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const lettore = new FileReader();
    lettore.onload = () => resolve(String(lettore.result).replace(/^data:[^,]*,/, ''));
    lettore.onerror = () => reject(lettore.error);
    lettore.readAsDataURL(file);
  });
}
