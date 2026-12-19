import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { API_URL } from '../../core/api/api-url';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { SincronizzazioneService } from '../../core/sincronizzazione/sincronizzazione.service';
import { AttrezzaturaLocale, LOCAL_DB, SegnalazioneLocale } from '../../db/db-locale';
import {
  Rimozione,
  annullaRimozione,
  rimuoviAnnullabile,
} from '../../shared/rimozione-annullabile';
import { uuidv7 } from '../../shared/uuid';
import {
  Attrezzatura,
  DatiAttrezzatura,
  DatiSegnalazione,
  Segnalazione,
  datiDi,
} from './attrezzature.model';

const ATTREZZATURE = 'equipment';
const CARICHI = 'equipment-assignments';
const SEGNALAZIONI = 'equipment-reports';

/**
 * Carico fatto senza rete e rifiutato perché il mezzo era già stato caricato su un altro cantiere (voce 1.16m): vale
 * il primo arrivato, questo resta sul dispositivo «da rivedere» finché l'utente non sceglie.
 */
export interface CaricoDaRivedere {
  entryId: string;
  equipmentId: string;
  siteId: string;
  quantity: number;
  motivo: string;
}

/** Tipo di allegato delle foto delle segnalazioni (lo stesso nome della tabella sul server). */
export const ENTITA_FOTO_SEGNALAZIONI = 'equipment_reports';

/**
 * Attrezzature (voci 1.16a-b). Le letture vengono dal server e, offline, dalla copia locale; le scritture passano
 * solo dalla outbox (`PUT`/`DELETE` idempotenti su `/api/equipment`, `/api/equipment-assignments`,
 * `/api/equipment-reports`).
 */
@Injectable({ providedIn: 'root' })
export class AttrezzatureService {
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_URL);
  private readonly db = inject(LOCAL_DB);
  private readonly sync = inject(SincronizzazioneService);
  private readonly profile = inject(ProfiloService);

  /** Parco, noleggi e acquisti visibili, per nome. */
  async load(): Promise<{ attrezzature: Attrezzatura[]; offline: boolean }> {
    const pending = await this.sync.pendingByEntity(ATTREZZATURE);
    let remote: Attrezzatura[];
    try {
      remote = await firstValueFrom(this.http.get<Attrezzatura[]>(`${this.api}/${ATTREZZATURE}`));
    } catch {
      return { attrezzature: await this.localiAttrezzature(), offline: true };
    }
    await this.inLocale(this.db.equipment, remote, pending);
    return { attrezzature: await this.localiAttrezzature(), offline: false };
  }

  async create(dati: DatiAttrezzatura): Promise<Attrezzatura> {
    const a = await this.accodaNuova(dati);
    void this.sync.flush();
    return a;
  }

  async save(a: Attrezzatura, dati: DatiAttrezzatura): Promise<void> {
    await this.accodaModifica(a, dati);
    void this.sync.flush();
  }

  /**
   * Applica le righe di un import da Excel (voce 1.16h): crea le attrezzature nuove del parco e aggiorna quelle già
   * presenti, tutte in outbox, con un solo invio alla fine.
   */
  async importa(
    righe: readonly { esistente?: Attrezzatura; dati: DatiAttrezzatura }[],
  ): Promise<void> {
    for (const { esistente, dati } of righe) {
      await (esistente ? this.accodaModifica(esistente, dati) : this.accodaNuova(dati));
    }
    void this.sync.flush();
  }

  private async accodaNuova(dati: DatiAttrezzatura): Promise<Attrezzatura> {
    const a: Attrezzatura = {
      ...dati,
      id: uuidv7(),
      version: 0,
      assignments: [],
      costsVisible: true,
    };
    await this.db.equipment.put({ ...a });
    await this.sync.enqueue(ATTREZZATURE, 'create', { id: a.id, ...dati });
    return a;
  }

  private async accodaModifica(a: Attrezzatura, dati: DatiAttrezzatura): Promise<void> {
    // Chi non vede i costi non li rimanda: il server tiene quelli salvati.
    await this.db.equipment.update(a.id, { ...dati });
    await this.sync.enqueue(
      ATTREZZATURE,
      'update',
      { id: a.id, ...dati },
      { baseVersion: a.version },
    );
  }

  /** Modifica rapida di pochi campi (prolunga, restituita, venduta) partendo dai dati attuali. */
  async aggiorna(a: Attrezzatura, campi: Partial<DatiAttrezzatura>): Promise<void> {
    await this.save(a, { ...datiDi(a), ...campi });
  }

  /**
   * Toglie l'attrezzatura dall'inventario. La cancellazione parte dopo `RITARDO_INVIO_ANNULLABILE`:
   * fino ad allora `annullaRimozione()` la ritira e rimette la copia locale.
   */
  async remove(a: Attrezzatura): Promise<Rimozione<AttrezzaturaLocale>> {
    return rimuoviAnnullabile(this.sync, this.db.equipment, ATTREZZATURE, a.id);
  }

  /** Annulla una rimozione non ancora inviata. `false` se la cancellazione è già partita. */
  async annullaRimozione(rimozione: Rimozione<AttrezzaturaLocale>): Promise<boolean> {
    return annullaRimozione(this.sync, this.db.equipment, rimozione);
  }

  /** Carichi da rivedere su questo dispositivo, in ordine di registrazione. */
  async carichiDaRivedere(): Promise<CaricoDaRivedere[]> {
    return (await this.sync.daRivedere(CARICHI)).map((e) => {
      const p = e.payload as Pick<CaricoDaRivedere, 'equipmentId' | 'siteId' | 'quantity'>;
      return { ...p, entryId: e.id, motivo: e.daRivedere?.motivo ?? '' };
    });
  }

  /** «Riprova» rimanda il carico (il mezzo potrebbe essersi liberato), «Rinuncia» lo toglie dalla coda. */
  rivedi(c: CaricoDaRivedere, scelta: 'riprova' | 'rinuncia'): Promise<void> {
    return this.sync.rivedi(c.entryId, scelta);
  }

  /**
   * Carica sul cantiere la quantità indicata di un'attrezzatura del parco (0 = rilascia). La riga si riconosce da
   * attrezzatura e cantiere, quindi l'id di un carico esistente si riusa; la copia locale si aggiorna subito.
   */
  async carica(a: Attrezzatura, siteId: string, quantita: number): Promise<void> {
    const esistente = a.assignments.find((c) => c.siteId === siteId);
    const id = esistente?.id ?? uuidv7();
    const altri = a.assignments.filter((c) => c.siteId !== siteId);
    const assignments =
      quantita > 0
        ? [...altri, { id, equipmentId: a.id, siteId, quantity: quantita, version: 0 }]
        : altri;
    await this.db.equipment.update(a.id, { assignments });
    await this.sync.enqueue(CARICHI, esistente ? 'update' : 'create', {
      id,
      equipmentId: a.id,
      siteId,
      quantity: quantita,
    });
    void this.sync.flush();
  }

  /** Segnalazioni: tutte quelle dei cantieri visibili per chi le gestisce, le proprie per gli altri. */
  async segnalazioni(): Promise<{ segnalazioni: Segnalazione[]; offline: boolean }> {
    const pending = await this.sync.pendingByEntity(SEGNALAZIONI);
    let remote: Segnalazione[];
    try {
      remote = await firstValueFrom(this.http.get<Segnalazione[]>(`${this.api}/${SEGNALAZIONI}`));
    } catch {
      return { segnalazioni: await this.localiSegnalazioni(), offline: true };
    }
    await this.inLocale(this.db.equipment_reports, remote, pending);
    return { segnalazioni: await this.localiSegnalazioni(), offline: false };
  }

  /** Nuova segnalazione. L'id lo genera il dispositivo prima, così le foto si accodano subito con lo stesso id. */
  async segnala(
    id: string,
    dati: DatiSegnalazione,
    autore: { id: string; nome: string | null },
  ): Promise<Segnalazione> {
    const s: Segnalazione = {
      ...dati,
      id,
      reportedBy: autore.id,
      reportedByName: autore.nome,
      takenBy: null,
      takenAt: null,
      closedBy: null,
      closedAt: null,
      createdAt: new Date().toISOString(),
      version: 0,
    };
    await this.db.equipment_reports.put({ ...s });
    await this.sync.enqueue(SEGNALAZIONI, 'create', { id: s.id, ...dati });
    void this.sync.flush();
    return s;
  }

  async aggiornaSegnalazione(s: Segnalazione, dati: DatiSegnalazione): Promise<void> {
    await this.db.equipment_reports.update(s.id, { ...dati });
    await this.sync.enqueue(
      SEGNALAZIONI,
      'update',
      { id: s.id, ...dati },
      { baseVersion: s.version },
    );
    void this.sync.flush();
  }

  async eliminaSegnalazione(s: Segnalazione): Promise<Rimozione<SegnalazioneLocale>> {
    return rimuoviAnnullabile(this.sync, this.db.equipment_reports, SEGNALAZIONI, s.id);
  }

  async annullaEliminazione(rimozione: Rimozione<SegnalazioneLocale>): Promise<boolean> {
    return annullaRimozione(this.sync, this.db.equipment_reports, rimozione);
  }

  /** Aggiorna la copia locale senza toccare i record con modifiche ancora in coda. */
  private async inLocale<T extends { id: string }>(
    tabella: import('dexie').Table<any, string>, // eslint-disable-line @typescript-eslint/no-explicit-any
    remote: T[],
    pending: Map<string, unknown>,
  ): Promise<void> {
    const tenantId = (await this.profile.load())?.tenant?.id ?? '';
    const toPut = remote.filter((r) => !pending.has(r.id)).map((r) => ({ ...r, tenantId }));
    await this.db.transaction('rw', tabella, async () => {
      const keep = new Set([...pending.keys(), ...toPut.map((r) => r.id)]);
      const stale = (await tabella.toCollection().primaryKeys()).filter((k) => !keep.has(k));
      await tabella.bulkDelete(stale);
      await tabella.bulkPut(toPut);
    });
  }

  private async localiAttrezzature(): Promise<Attrezzatura[]> {
    const righe = (await this.db.equipment.toArray()) as unknown as Attrezzatura[];
    return righe
      .map((a) => ({ ...a, assignments: a.assignments ?? [] }))
      .sort((x, y) => x.name.localeCompare(y.name, 'it'));
  }

  private async localiSegnalazioni(): Promise<Segnalazione[]> {
    const righe = (await this.db.equipment_reports.toArray()) as unknown as Segnalazione[];
    return righe.sort((x, y) => y.createdAt.localeCompare(x.createdAt));
  }
}
