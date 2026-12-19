import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { API_URL } from '../../core/api/api-url';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { SincronizzazioneService } from '../../core/sincronizzazione/sincronizzazione.service';
import { AttivitaLocale, LOCAL_DB, OutboxEntry } from '../../db/db-locale';
import { RITARDO_INVIO_ANNULLABILE } from '../../shared/avvisi';
import {
  Rimozione,
  annullaRimozione,
  rimuoviAnnullabile,
} from '../../shared/rimozione-annullabile';
import { uuidv7 } from '../../shared/uuid';
import { CALENDARIO_PREDEFINITO, Calendario } from './gantt.calendario';

/** Tipo di collegamento con la precedente: fine-inizio, inizio-inizio, fine-fine, inizio-fine. */
export type TipoCollegamento = 'FS' | 'SS' | 'FF' | 'SF';

/** Collegamento di un'attività alla sua precedente, con ritardo in giorni (negativo = anticipo). */
export interface Collegamento {
  id: string;
  type: TipoCollegamento;
  lag: number;
}

/** Colori ammessi per una barra: nomi dei ruoli del tema, mai valori fissi. */
export type ColoreAttivita = 'primary' | 'secondary' | 'tertiary' | 'error';

/** Attività del cronoprogramma come la restituisce `GET /api/site-tasks`. Le date sono `AAAA-MM-GG`. */
export interface Attivita {
  id: string;
  siteId: string;
  /** Raggruppamento che la contiene; nei gruppi date e avanzamento sono calcolati dai figli. */
  parentId: string | null;
  name: string;
  startDate: string;
  endDate: string;
  progress: number;
  milestone: boolean;
  /** Posizione tra le attività sorelle (a parità vale la data di inizio). */
  sortOrder: number;
  color: ColoreAttivita | null;
  assignee: string | null;
  /** Precedenti da cui dipende. */
  links: Collegamento[];
  notes: string | null;
  version: number;
}

/** Ordine delle attività sorelle: ordine manuale, poi inizio, poi nome (come il server). */
export function ordineAttivita(a: Attivita, b: Attivita): number {
  return (
    (a.sortOrder ?? 0) - (b.sortOrder ?? 0) ||
    a.startDate.localeCompare(b.startDate) ||
    a.name.localeCompare(b.name)
  );
}

/** Campi modificabili di un'attività (il cantiere si fissa alla creazione). */
export type DatiAttivita = Omit<Attivita, 'id' | 'siteId' | 'version'>;

/**
 * Attività del Gantt (voce 1.10). Le letture vengono dal server e, offline, dalla copia locale; le scritture
 * passano solo da `SincronizzazioneService.enqueue()` (la outbox invia `PUT /api/site-tasks/{id}`).
 */
@Injectable({ providedIn: 'root' })
export class GanttService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = `${inject(API_URL)}/site-tasks`;
  private readonly calendariUrl = `${inject(API_URL)}/site-calendars`;
  private readonly db = inject(LOCAL_DB);
  private readonly sync = inject(SincronizzazioneService);
  private readonly profile = inject(ProfiloService);

  /** Attività di un cantiere per data di inizio. Dal server se raggiungibile, altrimenti dalla copia locale. */
  async load(siteId: string): Promise<Attivita[]> {
    const pending = await this.sync.pendingByEntity('site-tasks');
    let remote: Attivita[];
    try {
      remote = await firstValueFrom(this.http.get<Attivita[]>(this.apiUrl, { params: { siteId } }));
    } catch {
      return this.fromLocal(siteId);
    }
    const tenantId = (await this.profile.load())?.tenant?.id ?? '';
    // Un record con una modifica ancora in coda resta com'è in locale: non lo si sovrascrive né lo si ripristina.
    const toPut = remote.filter((a) => !pending.has(a.id)).map((a) => ({ ...a, tenantId }));
    await this.db.transaction('rw', this.db.site_tasks, async () => {
      const keep = new Set([...pending.keys(), ...toPut.map((a) => a.id)]);
      const locali = await this.db.site_tasks.where('siteId').equals(siteId).primaryKeys();
      await this.db.site_tasks.bulkDelete(locali.filter((k) => !keep.has(k)));
      await this.db.site_tasks.bulkPut(toPut);
    });
    return this.fromLocal(siteId);
  }

  /** Crea un'attività: id UUID v7 dal client, scrittura in outbox. */
  async create(siteId: string, dati: DatiAttivita): Promise<Attivita> {
    const attivita: Attivita = { ...dati, id: uuidv7(), siteId, version: 0 };
    await this.db.site_tasks.put({ ...attivita });
    await this.sync.enqueue('site-tasks', 'create', { id: attivita.id, siteId, ...dati });
    void this.sync.flush();
    return attivita;
  }

  async save(a: Attivita, dati: DatiAttivita): Promise<void> {
    await this.db.site_tasks.update(a.id, { ...dati });
    await this.sync.enqueue(
      'site-tasks',
      'update',
      { id: a.id, siteId: a.siteId, ...dati },
      { baseVersion: a.version },
    );
    void this.sync.flush();
  }

  /** Toglie l'attività (copia locale subito, invio dopo il tempo per annullare): vedi `annullaRimozione`. */
  async remove(a: Attivita): Promise<Rimozione<AttivitaLocale>> {
    return rimuoviAnnullabile(this.sync, this.db.site_tasks, 'site-tasks', a.id);
  }

  /** Rimette le attività tolte con `remove`; `false` se anche una sola era già partita. */
  async annullaRimozioni(rimozioni: Rimozione<AttivitaLocale>[]): Promise<boolean> {
    let tutte = true;
    for (const r of rimozioni) {
      tutte = (await annullaRimozione(this.sync, this.db.site_tasks, r)) && tutte;
    }
    return tutte;
  }

  /**
   * Come `save`, ma con il ritardo per annullare (es. togliere un collegamento): restituisce la voce in coda
   * da ritirare con `annullaSalvataggio`.
   */
  async saveAnnullabile(a: Attivita, dati: DatiAttivita): Promise<OutboxEntry> {
    await this.db.site_tasks.update(a.id, { ...dati });
    return this.sync.enqueue(
      'site-tasks',
      'update',
      { id: a.id, siteId: a.siteId, ...dati },
      { baseVersion: a.version, ritardoMs: RITARDO_INVIO_ANNULLABILE },
    );
  }

  /** Ritira il salvataggio non ancora inviato e rimette i dati di prima; `false` se era già partito. */
  async annullaSalvataggio(voce: OutboxEntry, prima: Attivita): Promise<boolean> {
    if (!(await this.sync.ritira(voce.id))) {
      return false;
    }
    const { id: _id, siteId: _siteId, version: _version, ...vecchi } = prima;
    await this.db.site_tasks.update(prima.id, { ...vecchi });
    return true;
  }

  /** Calendario lavorativo del cantiere: dal server, altrimenti dalla copia locale, altrimenti quello predefinito. */
  async loadCalendario(siteId: string): Promise<Calendario & { version: number }> {
    try {
      const remoto = await firstValueFrom(
        this.http.get<Calendario & { version: number }>(`${this.calendariUrl}/${siteId}`),
      );
      if (!(await this.sync.pendingByEntity('site-calendars')).has(siteId)) {
        const tenantId = (await this.profile.load())?.tenant?.id ?? '';
        await this.db.site_calendars.put({ ...remoto, id: siteId, siteId, tenantId });
      }
    } catch {
      // Offline: si usa la copia locale.
    }
    const locale = (await this.db.site_calendars.get(siteId)) as unknown as
      (Calendario & { version: number }) | undefined;
    return locale
      ? {
          workDays: locale.workDays,
          nationalHolidays: locale.nationalHolidays,
          closures: locale.closures,
          version: locale.version ?? 0,
        }
      : { ...CALENDARIO_PREDEFINITO, version: 0 };
  }

  async saveCalendario(siteId: string, calendario: Calendario, versione: number): Promise<void> {
    await this.db.site_calendars.put({ id: siteId, siteId, ...calendario, version: versione });
    await this.sync.enqueue(
      'site-calendars',
      'update',
      { id: siteId, ...calendario },
      { baseVersion: versione },
    );
    void this.sync.flush();
  }

  private async fromLocal(siteId: string): Promise<Attivita[]> {
    const righe = (await this.db.site_tasks
      .where('siteId')
      .equals(siteId)
      .toArray()) as unknown as Attivita[];
    return righe.sort(ordineAttivita);
  }
}
