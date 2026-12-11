import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { API_URL } from '../../core/api/api-url';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { SincronizzazioneService } from '../../core/sincronizzazione/sincronizzazione.service';
import { LOCAL_DB } from '../../db/db-locale';
import { uuidv7 } from '../../shared/uuid';

export type StatoCantiere = 'running' | 'suspended' | 'closed';

export const ETICHETTE_STATO: Record<StatoCantiere, string> = {
  running: 'In corso',
  suspended: 'Sospeso',
  closed: 'Chiuso',
};

/** Una nomina: un incarico con il nome del titolare (es. RUP, direttore lavori, CSE). */
export interface Contatto {
  role: string;
  name: string;
  company?: string;
  phone?: string;
  email?: string;
}

/** Cantiere come lo restituisce `GET /api/sites`. */
export interface Cantiere {
  id: string;
  code: string;
  name: string;
  client: string | null;
  cig: string | null;
  cup: string | null;
  address: string | null;
  amount: number;
  bidCost: number;
  deliveryDate: string | null;
  endDate: string | null;
  status: StatoCantiere;
  progress: number;
  managerId: string | null;
  costsManual: number;
  invoicedManual: number;
  collectedManual: number;
  thresholds: Record<string, unknown>;
  appointments: Record<string, string>;
  contacts: Contatto[];
  version: number;
}

/** Sezione «Dati e semaforo»: tutti i campi tranne id, nomine, contatti e versione. */
export type DatiCantiere = Omit<Cantiere, 'id' | 'appointments' | 'contacts' | 'version'>;

/** Incarichi di cantiere con la loro etichetta (chiave → titolo), nell'ordine in cui compaiono. */
export const NOMINE: readonly { chiave: string; etichetta: string }[] = [
  { chiave: 'rup', etichetta: 'Responsabile unico del progetto (RUP)' },
  { chiave: 'dl', etichetta: 'Direttore dei lavori' },
  { chiave: 'dt', etichetta: 'Direttore tecnico di cantiere' },
  { chiave: 'cse', etichetta: 'Coordinatore per la sicurezza in esecuzione (CSE)' },
  { chiave: 'rspp', etichetta: 'Responsabile del servizio di prevenzione (RSPP)' },
  { chiave: 'preposto', etichetta: 'Preposto' },
  { chiave: 'collaudatore', etichetta: 'Collaudatore' },
];

/**
 * Cantieri dell'azienda (voce 1.9). Le letture vengono dal server e, offline, dalla copia locale; le scritture
 * passano solo da `SincronizzazioneService.enqueue()` (la outbox invia `PUT /api/sites/{id}`).
 */
@Injectable({ providedIn: 'root' })
export class CantieriService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = `${inject(API_URL)}/sites`;
  private readonly db = inject(LOCAL_DB);
  private readonly sync = inject(SincronizzazioneService);
  private readonly profile = inject(ProfiloService);

  /** Elenco per codice. Dal server se raggiungibile (e aggiorna la copia locale), altrimenti dalla copia locale. */
  async load(): Promise<Cantiere[]> {
    const pending = await this.sync.pendingByEntity('sites');
    let remote: Cantiere[];
    try {
      remote = await firstValueFrom(this.http.get<Cantiere[]>(this.apiUrl));
    } catch {
      return this.fromLocal();
    }
    const tenantId = (await this.profile.load())?.tenant?.id ?? '';
    // Un record con una modifica ancora in coda resta com'è in locale: non lo si sovrascrive né lo si ripristina.
    const toPut = remote.filter((c) => !pending.has(c.id)).map((c) => ({ ...c, tenantId }));
    await this.db.transaction('rw', this.db.sites, async () => {
      const keep = new Set([...pending.keys(), ...toPut.map((c) => c.id)]);
      const stale = (await this.db.sites.toCollection().primaryKeys()).filter((k) => !keep.has(k));
      await this.db.sites.bulkDelete(stale);
      await this.db.sites.bulkPut(toPut);
    });
    return this.fromLocal();
  }

  async get(id: string): Promise<Cantiere | undefined> {
    const local = (await this.db.sites.get(id)) as unknown as Cantiere | undefined;
    if (local) {
      return local;
    }
    return (await this.load()).find((c) => c.id === id);
  }

  /** Crea un cantiere: id UUID v7 dal client, scrittura in outbox. */
  async create(dati: DatiCantiere): Promise<Cantiere> {
    const cantiere: Cantiere = {
      ...dati,
      id: uuidv7(),
      appointments: {},
      contacts: [],
      version: 0,
    };
    await this.db.sites.put({ ...cantiere });
    await this.sync.enqueue('sites', 'create', { id: cantiere.id, dati });
    void this.sync.flush();
    return cantiere;
  }

  async saveDati(c: Cantiere, dati: DatiCantiere): Promise<void> {
    await this.db.sites.update(c.id, { ...dati });
    await this.sync.enqueue('sites', 'update', { id: c.id, dati }, { baseVersion: c.version });
    void this.sync.flush();
  }

  async saveNomine(c: Cantiere, appointments: Record<string, string>): Promise<void> {
    await this.db.sites.update(c.id, { appointments });
    await this.sync.enqueue(
      'sites',
      'update',
      { id: c.id, appointments },
      { baseVersion: c.version },
    );
    void this.sync.flush();
  }

  async saveContatti(c: Cantiere, contacts: Contatto[]): Promise<void> {
    await this.db.sites.update(c.id, { contacts });
    await this.sync.enqueue('sites', 'update', { id: c.id, contacts }, { baseVersion: c.version });
    void this.sync.flush();
  }

  async remove(c: Cantiere): Promise<void> {
    await this.db.sites.delete(c.id);
    await this.sync.enqueue('sites', 'delete', { id: c.id });
    void this.sync.flush();
  }

  private async fromLocal(): Promise<Cantiere[]> {
    return (await this.db.sites.orderBy('code').toArray()) as unknown as Cantiere[];
  }
}
