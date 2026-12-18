import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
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

/**
 * Titolare di un incarico: un nome libero, oppure una persona dell'azienda (`user_id`, con il suo nome al momento
 * della scelta). Il vecchio formato era solo il nome come stringa: si legge ancora, con `nominaDi()`.
 */
export interface Nomina {
  name: string;
  user_id?: string;
}

/** Persona dell'azienda tra cui scegliere una nomina (`GET /api/sites/people`). */
export interface PersonaScelta {
  id: string;
  name: string;
}

/** Riporta una nomina letta dal server (anche in formato vecchio, stringa) al formato corrente. */
export function nominaDi(valore: string | Nomina | null | undefined): Nomina {
  if (!valore) return { name: '' };
  if (typeof valore === 'string') return { name: valore };
  return valore.user_id
    ? { name: valore.name ?? '', user_id: valore.user_id }
    : { name: valore.name ?? '' };
}

/** Ruoli del personale esterno (voce 1.9f), nell'ordine del menu; il valore è il testo salvato in `role`. */
export const RUOLI_ESTERNI: readonly string[] = [
  'RUP',
  'Direttore lavori',
  'CSE',
  'CSP',
  'Collaudatore',
  'Progettista',
];

export const ETICHETTE_RUOLI_ESTERNI: Readonly<Record<string, string>> = {
  RUP: 'RUP (responsabile unico del progetto)',
  'Direttore lavori': 'Direttore dei lavori',
  CSE: 'CSE (sicurezza in esecuzione)',
  CSP: 'CSP (sicurezza in progettazione)',
  Collaudatore: 'Collaudatore',
  Progettista: 'Progettista',
};

/** Persona esterna del cantiere, senza accesso all'app: ruolo, nome, azienda o studio, telefono, email. */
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
  appointments: Record<string, string | Nomina>;
  contacts: Contatto[];
  version: number;
}

/** Sezione «Dati e semaforo»: tutti i campi tranne id, nomine, contatti e versione. */
export type DatiCantiere = Omit<Cantiere, 'id' | 'appointments' | 'contacts' | 'version'>;

/** Incarichi di cantiere con la loro etichetta (chiave → titolo), nell'ordine in cui compaiono. */
export const NOMINE: readonly { chiave: string; etichetta: string }[] = [
  { chiave: 'responsabile_commessa', etichetta: 'Responsabile di commessa' },
  { chiave: 'dt', etichetta: 'Direttore di cantiere' },
  { chiave: 'capocantiere', etichetta: 'Capocantiere' },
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
  private readonly ultimoElenco = signal<Cantiere[] | null>(null);
  /** Ultimo elenco letto (null finché non se n'è letto uno): lo segue il cantiere corrente nell'intestazione. */
  readonly elenco = this.ultimoElenco.asReadonly();

  /**
   * Persone tra cui scegliere una nomina. Dal server se raggiungibile (e tiene l'ultima copia nei dati locali,
   * che si cancellano all'uscita), altrimenti dall'ultima copia; senza né l'una né l'altra, nessuna: resta il nome libero.
   */
  async persone(): Promise<PersonaScelta[]> {
    const chiave = 'cantieri-persone';
    try {
      const persone = await firstValueFrom(this.http.get<PersonaScelta[]>(`${this.apiUrl}/people`));
      await this.db.meta.put({ key: chiave, value: JSON.stringify(persone) });
      return persone;
    } catch {
      const copia = await this.db.meta.get(chiave);
      return copia ? (JSON.parse(copia.value) as PersonaScelta[]) : [];
    }
  }

  /** Cresce ogni volta che la sincronizzazione porta modifiche ai cantieri fatte da altri (voce 1.9). */
  readonly aggiornamentiRemoti = computed(() => this.sync.aggiornamentiRemoti()['sites'] ?? 0);

  /** Elenco per codice dalla sola copia locale, senza chiamare il server. */
  locale(): Promise<Cantiere[]> {
    return this.fromLocal();
  }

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

  async saveNomine(c: Cantiere, appointments: Record<string, Nomina>): Promise<void> {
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
    const elenco = (await this.db.sites.orderBy('code').toArray()) as unknown as Cantiere[];
    this.ultimoElenco.set(elenco);
    return elenco;
  }
}
