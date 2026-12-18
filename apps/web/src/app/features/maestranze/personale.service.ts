import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { API_URL } from '../../core/api/api-url';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { SincronizzazioneService } from '../../core/sincronizzazione/sincronizzazione.service';
import { LOCAL_DB, PersonaLocale } from '../../db/db-locale';
import {
  Rimozione,
  annullaRimozione,
  rimuoviAnnullabile,
} from '../../shared/rimozione-annullabile';
import { uuidv7 } from '../../shared/uuid';

export type TipoPersona = 'company' | 'subcontract' | 'piecework';

export const ETICHETTE_TIPO: Record<TipoPersona, string> = {
  company: 'Ditta',
  subcontract: 'Subappalto',
  piecework: 'Cottimo',
};

/** Persona dell'elenco come la restituisce `GET /api/workers`. */
export interface Persona {
  id: string;
  kind: TipoPersona;
  firstName: string;
  lastName: string;
  qualification: string | null;
  companyName: string | null;
  hourlyCost: number;
  phone: string | null;
  email: string | null;
  active: boolean;
  siteId: string | null;
  /** Inizio e fine dell'impegno sul cantiere (`yyyy-MM-dd`), vuote se non indicate. */
  siteFrom: string | null;
  siteUntil: string | null;
  teamLeader: boolean;
  teamLeaderId: string | null;
  /** La squadra in cui sta oggi (voce 1.12o): per chi ci sta, il cantiere è quello della squadra. */
  squadId: string | null;
  squadName: string | null;
  userId: string | null;
  notes: string | null;
  version: number;
}

/** Campi modificabili: tutto tranne id, versione e squadra, che è derivata (è anche il corpo di `PUT /api/workers/{id}`). */
export type DatiPersona = Omit<Persona, 'id' | 'version' | 'squadId' | 'squadName'>;

export function nomeCompleto(p: Pick<Persona, 'firstName' | 'lastName'>): string {
  return `${p.lastName} ${p.firstName}`.trim();
}

/** Data di oggi come `yyyy-MM-dd` (ora locale). */
export function oggiIso(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Dati togliendo id, versione e azienda della copia locale: ciò che si invia al server. */
export function datiDi(p: Persona): DatiPersona {
  const {
    id: _id,
    version: _version,
    squadId: _squadId,
    squadName: _squadName,
    tenantId: _tenant,
    ...dati
  } = p as Persona & { tenantId?: string };
  return dati;
}

/**
 * Elenco personale (voce 1.12a). Le letture vengono dal server e, offline, dalla copia locale; le scritture
 * passano solo da `SincronizzazioneService.enqueue()` (la outbox invia `PUT /api/workers/{id}`).
 */
@Injectable({ providedIn: 'root' })
export class PersonaleService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = `${inject(API_URL)}/workers`;
  private readonly db = inject(LOCAL_DB);
  private readonly sync = inject(SincronizzazioneService);
  private readonly profile = inject(ProfiloService);

  /** Elenco per cognome. Dal server se raggiungibile (e aggiorna la copia locale), altrimenti dalla copia locale. */
  async load(): Promise<Persona[]> {
    const pending = await this.sync.pendingByEntity('workers');
    let remote: Persona[];
    try {
      remote = await firstValueFrom(this.http.get<Persona[]>(this.apiUrl));
    } catch {
      return this.fromLocal();
    }
    const tenantId = (await this.profile.load())?.tenant?.id ?? '';
    // Un record con una modifica ancora in coda resta com'è in locale: non lo si sovrascrive né lo si ripristina.
    const toPut = remote.filter((p) => !pending.has(p.id)).map((p) => ({ ...p, tenantId }));
    await this.db.transaction('rw', this.db.workers, async () => {
      const keep = new Set([...pending.keys(), ...toPut.map((p) => p.id)]);
      const stale = (await this.db.workers.toCollection().primaryKeys()).filter(
        (k) => !keep.has(k),
      );
      await this.db.workers.bulkDelete(stale);
      await this.db.workers.bulkPut(toPut);
    });
    return this.fromLocal();
  }

  /**
   * Chiede al server di creare le schede degli utenti operaio e caposquadra che ancora non ne hanno una (solo
   * online, idempotente). Un errore non blocca l'elenco.
   */
  async allineaDagliUtenti(): Promise<void> {
    try {
      await firstValueFrom(
        this.http.post(`${this.apiUrl.replace(/\/workers$/, '')}/users/allinea-persone`, {}),
      );
    } catch {
      // offline o senza permesso: l'elenco si apre comunque
    }
  }

  /** Aggiunge una persona: id UUID v7 dal client, scrittura in outbox. */
  async create(dati: DatiPersona): Promise<Persona> {
    const persona: Persona = { ...dati, id: uuidv7(), version: 0, squadId: null, squadName: null };
    await this.db.workers.put({ ...persona });
    await this.sync.enqueue('workers', 'create', { id: persona.id, ...dati });
    void this.sync.flush();
    return persona;
  }

  async save(p: Persona, dati: DatiPersona): Promise<void> {
    await this.db.workers.update(p.id, { ...dati });
    if (p.teamLeader && p.siteId && (!dati.siteId || !dati.teamLeader || !dati.active)) {
      await this.sciogliSquadra(p.id);
    }
    await this.sync.enqueue('workers', 'update', { id: p.id, ...dati }, { baseVersion: p.version });
    void this.sync.flush();
  }

  /**
   * Impegna sul cantiere (o rilascia, con `siteId` nullo) più persone insieme. «Dal» è oggi (resta com'è per
   * chi è già su quel cantiere), «fino al» la fine prevista del cantiere, se c'è.
   */
  async assegnaCantiere(
    persone: Persona[],
    siteId: string | null,
    fine: string | null = null,
    oggi: string = oggiIso(),
  ): Promise<void> {
    for (const p of persone) {
      const giaLi = siteId !== null && p.siteId === siteId;
      await this.save(p, {
        ...datiDi(p),
        siteId,
        siteFrom: siteId ? (giaLi ? p.siteFrom : oggi) : null,
        siteUntil: siteId ? (giaLi ? p.siteUntil : fine) : null,
      });
    }
  }

  /**
   * Copia locale dopo il rilascio di un caposquadra: la sua squadra si scioglie e le persone restano sul cantiere
   * (voce 1.12w). Lo fa il server con la stessa scrittura in outbox; qui si allinea solo ciò che si vede offline.
   */
  private async sciogliSquadra(capoId: string): Promise<void> {
    await this.db.workers
      .filter((w) => w.id !== capoId && (w['teamLeaderId'] === capoId || w['squadId'] === capoId))
      .modify({ teamLeaderId: null, squadId: null, squadName: null });
    await this.db.workers.update(capoId, { squadId: null, squadName: null });
  }

  /**
   * Applica le righe di un import da Excel (voce 1.12i): crea le persone nuove e aggiorna quelle già in elenco,
   * tutte in outbox, con un solo invio alla fine.
   */
  async importa(righe: readonly { esistente?: Persona; dati: DatiPersona }[]): Promise<void> {
    for (const { esistente, dati } of righe) {
      if (esistente) {
        await this.db.workers.update(esistente.id, { ...dati });
        await this.sync.enqueue(
          'workers',
          'update',
          { id: esistente.id, ...dati },
          { baseVersion: esistente.version },
        );
      } else {
        const id = uuidv7();
        await this.db.workers.put({ ...dati, id, version: 0, squadId: null, squadName: null });
        await this.sync.enqueue('workers', 'create', { id, ...dati });
      }
    }
    void this.sync.flush();
  }

  /** Toglie la persona; la cancellazione parte dopo `RITARDO_INVIO_ANNULLABILE`, fino ad allora si annulla. */
  async remove(p: Persona): Promise<Rimozione<PersonaLocale>> {
    return rimuoviAnnullabile(this.sync, this.db.workers, 'workers', p.id);
  }

  async annullaRimozione(rimozione: Rimozione<PersonaLocale>): Promise<boolean> {
    return annullaRimozione(this.sync, this.db.workers, rimozione);
  }

  private async fromLocal(): Promise<Persona[]> {
    const righe = (await this.db.workers.toArray()) as unknown as Persona[];
    return righe.sort((a, b) => nomeCompleto(a).localeCompare(nomeCompleto(b), 'it'));
  }
}
