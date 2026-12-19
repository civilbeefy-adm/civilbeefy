import { InjectionToken } from '@angular/core';
import Dexie, { DexieOptions, Table } from 'dexie';

/** Tipo di modifica registrata nella outbox. */
export type OutboxOperation = 'create' | 'update' | 'delete';

/** Modifica locale in attesa di essere inviata al server. */
export interface OutboxEntry {
  /** UUID v7 generato dal client. */
  id: string;
  /** Nome dell'entità (es. "attachments"). */
  entity: string;
  operation: OutboxOperation;
  payload: unknown;
  /** Timestamp ISO 8601 della modifica. */
  createdAt: string;
  /** Tentativi di invio falliti. */
  attempts: number;
  /**
   * Istante ISO 8601 prima del quale la voce non si invia (voce 4.2 della roadmap): una cancellazione
   * resta qualche secondo sul dispositivo perché l'utente possa annullarla con `ritira()`.
   */
  nonPrimaDi?: string;
  /** Ultimo errore definitivo del server (es. dati non validi): la voce resta in coda da correggere. */
  lastError?: string;
  /**
   * Versione del record sul server da cui parte questa modifica (roadmap 1.5, ADR 0029): viene
   * inviata come `If-Match`. Assente per i record creati sul dispositivo e per le entità che non
   * controllano la versione: vale l'ultima scrittura.
   */
  baseVersion?: number;
  /** Il server ha rifiutato la modifica perché il record è cambiato: stato attuale del server. */
  conflict?: { server: Record<string, unknown> };
  /**
   * Il server ha rifiutato la modifica perché qualcun altro ha già preso la stessa risorsa (voce 1.16m, 409
   * `urn:civil-beefy:gia-impegnato`, es. un mezzo caricato prima su un altro cantiere): vale il primo arrivato. La
   * voce non riparte da sola; l'utente sceglie «Riprova» o «Rinuncia» (`rivedi()`).
   */
  daRivedere?: { motivo: string };
}

/** Copia locale dei metadati di un allegato (stesso schema dell'API; i byte stanno in `FileInCache`). */
export interface AllegatoLocale {
  id: string;
  tenantId: string;
  entityType: string;
  entityId: string;
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  /** null finché il caricamento non è confermato dal server. */
  sha256: string | null;
  updatedAt: string;
}

/** File scelto o scattato che aspetta di essere caricato sull'archivio (roadmap 2.5, ADR 0016). */
export interface CaricamentoInAttesa {
  id: string;
  entityType: string;
  entityId: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  blob: Blob;
  createdAt: string;
  attempts: number;
  /** Ultimo errore definitivo del server (es. tipo non ammesso): il file resta qui, da rimuovere. */
  lastError?: string;
}

/** Byte di un allegato già caricato, tenuti sul dispositivo: cache selettiva a spazio limitato. */
export interface FileInCache {
  id: string;
  blob: Blob;
  sizeBytes: number;
  /** Ultimo utilizzo (ms epoch): chi è stato usato meno di recente esce per primo. */
  lastAccess: number;
}

/** Copia locale di una notifica dell'utente (stesso schema di GET /api/notifications). */
export interface NotificaLocale {
  id: string;
  kind: 'system' | 'announcement';
  type: string;
  title: string;
  body: string;
  link: string | null;
  senderName: string | null;
  createdAt: string;
  requiresAck: boolean;
  readAt: string | null;
  acknowledgedAt: string | null;
}

/** Stato della sincronizzazione, ad esempio il cursore dell'ultimo pull per entità. */
export interface StatoSincronizzazione {
  key: string;
  cursor: string | null;
}

/** Informazioni sul database locale stesso (es. a chi appartengono i dati). */
export interface MetaLocale {
  key: string;
  value: string;
}

/**
 * Database locale (IndexedDB) per l'uso offline.
 * Contiene dati personali: appartiene a un solo utente (`meta.owner`) e si svuota all'uscita
 * (vedi DatiLocaliService).
 * Ogni modifica allo schema richiede una nuova `version()`: non modificare quelle esistenti.
 */
export class DbLocale extends Dexie {
  outbox!: Table<OutboxEntry, string>;
  notifications!: Table<NotificaLocale, string>;
  syncState!: Table<StatoSincronizzazione, string>;
  meta!: Table<MetaLocale, string>;
  site_tasks!: Table<AttivitaLocale, string>;
  site_calendars!: Table<CalendarioLocale, string>;
  site_baselines!: Table<BaselineLocale, string>;
  attachments!: Table<AllegatoLocale, string>;
  pendingUploads!: Table<CaricamentoInAttesa, string>;
  fileCache!: Table<FileInCache, string>;
  sites!: Table<CantiereLocale, string>;
  workers!: Table<PersonaLocale, string>;
  work_hours!: Table<OraLocale, string>;
  work_hours_views!: Table<VistaOreLocale, string>;
  daily_reports!: Table<RapportinoLocale, string>;
  daily_report_works!: Table<LavorazioneLocale, string>;
  daily_report_views!: Table<VistaRapportiniLocale, string>;
  materials!: Table<MaterialeLocale, string>;
  delivery_notes!: Table<DdtLocale, string>;
  delivery_note_views!: Table<VistaDdtLocale, string>;
  equipment!: Table<AttrezzaturaLocale, string>;
  equipment_reports!: Table<SegnalazioneLocale, string>;
  equipment_hours!: Table<OraMacchinaLocale, string>;
  fuel_tanks!: Table<CisternaLocale, string>;
  fuel_movements!: Table<MovimentoGasolioLocale, string>;
  material_movements!: Table<MovimentoLocale, string>;
  suppliers!: Table<AziendaLocale, string>;
  equipment_maintenance_invoices!: Table<FatturaManutenzioneLocale, string>;
  quote_requests!: Table<RichiestaOffertaLocale, string>;
  quote_request_events!: Table<EventoRichiestaLocale, string>;
  equipment_hours_settings!: Table<CalendarioLocale, string>;
  todo_tasks!: Table<CompitoLocale, string>;
  todo_task_outcomes!: Table<EsitoCompitoLocale, string>;
  todo_task_views!: Table<VistaCompitiLocale, string>;
  daily_report_dictations!: Table<RaccontoLocale, string>;
  dashboard_views!: Table<VistaDashboardLocale, string>;
  dashboard_preferences!: Table<PreferenzeDashboardLocale, string>;
  site_costs!: Table<RigaLocale, string>;
  subcontract_sals!: Table<RigaLocale, string>;
  accounting_views!: Table<VistaLocale, string>;
  active_documents!: Table<RigaLocale, string>;
  site_statements!: Table<RigaLocale, string>;

  // Nota: in Dexie si dichiarano solo chiave primaria e indici; i campi non indicizzati
  // (es. OutboxEntry.lastError) si aggiungono senza nuova versione.
  constructor(name = 'civil-beefy', options?: DexieOptions) {
    super(name, options);
    // Schema iniziale della base. Da qui ogni modifica richiede una NUOVA version(): mai modificare
    // quelle esistenti. Le tabelle di un'entità di dominio si aggiungono con una version() propria.
    this.version(1).stores({
      outbox: 'id, createdAt, entity',
      syncState: 'key',
      notifications: 'id, createdAt',
      meta: 'key',
      attachments: 'id, tenantId, [entityType+entityId], updatedAt',
      pendingUploads: 'id, [entityType+entityId], createdAt',
      fileCache: 'id, lastAccess',
    });
    // Cantieri (voce 1.9): copia locale per l'elenco offline; le scritture passano dalla outbox.
    this.version(2).stores({
      sites: 'id, tenantId, code',
    });
    // Gantt del cantiere (voce 1.10): attività per cantiere.
    this.version(3).stores({
      site_tasks: 'id, tenantId, siteId',
    });
    // Calendario lavorativo del cantiere (voce 1.10c): una riga per cantiere, con id uguale a quello del cantiere.
    this.version(4).stores({
      site_calendars: 'id, tenantId, siteId',
    });
    // Baseline del cantiere (voce 1.10d): fotografie del piano da confrontare con le date attuali.
    this.version(5).stores({
      site_baselines: 'id, tenantId, siteId',
    });
    // Elenco personale (voce 1.12a): persone della ditta, dei subappaltatori e a cottimo.
    this.version(6).stores({
      workers: 'id, tenantId, siteId',
    });
    // Ore del giorno (voci 1.12b-d): righe per persona, cantiere e giorno, più l'ultima risposta di ogni pagina
    // (persone e cantieri, senza costi) per aprirla anche senza rete.
    this.version(7).stores({
      work_hours: 'id, tenantId, siteId, workerId, workDate',
      work_hours_views: 'key',
    });
    // Rapportini (voce 1.13a): rapportino per cantiere e giorno, lavorazioni per gruppo, più l'ultima risposta di
    // ogni pagina (presenti del giorno e archivio, senza costi) per aprirla anche senza rete.
    this.version(8).stores({
      daily_reports: 'id, tenantId, siteId, reportDate',
      daily_report_works: 'id, tenantId, reportId',
      daily_report_views: 'key',
    });
    // Materiali e DDT (voce 1.14a): elenco materiali, DDT con le loro righe, più le ultime voci WBS di ogni cantiere e
    // il cantiere proposto per «Carica DDT», per lavorare anche senza rete.
    this.version(9).stores({
      materials: 'id, tenantId, name',
      delivery_notes: 'id, tenantId, siteId, status, uploadedBy',
      delivery_note_views: 'key',
    });
    // Attrezzature (voci 1.16a-b): parco, noleggi e acquisti con i carichi sui cantieri, segnalazioni; materiale usato
    // (voce 1.14c): scarichi dal cantiere. Per lavorare e segnalare anche senza rete.
    this.version(10).stores({
      equipment: 'id, tenantId, origin, siteId',
      equipment_reports: 'id, tenantId, equipmentId, siteId, status',
      material_movements: 'id, tenantId, siteId, materialId',
    });
    // Rapportini: lista da fare (voce 1.13c) con gli esiti e l'ultima risposta di ogni pagina, racconti a voce o
    // scritti (voce 1.13b). L'audio dei racconti sta negli allegati in attesa (pendingUploads) finché non parte.
    this.version(11).stores({
      todo_tasks: 'id, tenantId, siteId',
      todo_task_outcomes: 'id, tenantId, taskId',
      todo_task_views: 'key',
      daily_report_dictations: 'id, tenantId, reportId',
    });
    // Dashboard (voci 1.8b e 1.8d): l'ultima risposta di ogni blocco, per mostrarla senza rete con «aggiornato alle»,
    // e la disposizione dei blocchi scelta dall'utente (scritta sul server solo dalla outbox).
    this.version(12).stores({
      dashboard_views: 'key',
      dashboard_preferences: 'id',
    });
    // Contabilità (voci 1.17a-b): costi scritti a mano, SAL dei subappaltatori, e l'ultima risposta dei calcoli del
    // server (costi industriali per cantiere e periodo, dati del contratto) per vederli anche senza rete.
    // Versione 13 (non 12): la 12 è della Dashboard (PR 111); Dexie accetta i numeri non consecutivi.
    this.version(13).stores({
      site_costs: 'id, tenantId, siteId',
      subcontract_sals: 'id, tenantId, siteId',
      accounting_views: 'key',
    });
    // Contabilità (voci 1.17c-d): documenti della contabilità attiva e situazioni del cantiere (con le righe scritte a
    // mano dentro la situazione). I numeri automatici della situazione stanno in accounting_views.
    this.version(14).stores({
      active_documents: 'id, tenantId, siteId',
      site_statements: 'id, tenantId, siteId',
    });
    // Attrezzature (voce 1.16c): ore delle macchine, una riga per mezzo e giorno (dal rapportino o dal registro).
    this.version(15).stores({
      equipment_hours: 'id, tenantId, [siteId+workDate], equipmentId',
    });
    // Maestranze, squadre di cantiere (voce 1.12n): squadre e periodi di appartenenza. I nomi sono quelli
    // dell'entità del backend (`/api/squads`, `/api/squad-members`), come vuole la outbox.
    this.version(16).stores({
      squads: 'id, tenantId, siteId',
      squad_members: 'id, tenantId, squadId, workerId',
    });
    // Attrezzature, registro gasolio (voce 1.16d): cisterne di cantiere e loro movimenti (carichi e rifornimenti).
    this.version(17).stores({
      fuel_tanks: 'id, tenantId, siteId',
      fuel_movements: 'id, tenantId, siteId, tankId',
    });
    // Maestranze, squadre (voce 1.12q, ADR 0066): la squadra è il caposquadra della scheda persona, non più
    // un'entità: le tabelle della 1.12n si tolgono, con le loro modifiche ancora in coda (il server non ha più
    // `/api/squads` né `/api/squad-members`).
    this.version(18)
      .stores({
        squads: null,
        squad_members: null,
      })
      .upgrade((tx) =>
        tx.table('outbox').where('entity').anyOf('squads', 'squad-members').delete(),
      );
    // Fornitori, Indagine di mercato (voce 1.18a): l'elenco unico delle aziende, comprese quelle trovate negli altri
    // moduli (id `da-completare:<nome normalizzato>`, finché non si completa la scheda).
    this.version(19).stores({
      suppliers: 'id, tenantId, name',
    });
    // Fatture di manutenzione dei mezzi (voce 1.16e): una riga per mezzo dentro la fattura, come le righe dei DDT. Il
    // nome è quello dell'entità del backend (`/api/equipment-maintenance-invoices`) con i trattini bassi.
    this.version(20).stores({
      equipment_maintenance_invoices: 'id, tenantId, invoiceDate',
    });
    // Come si segnano le ore dei mezzi sul cantiere (voce 1.16l), con il calendario lavorativo del cantiere per dividere
    // i totali anche senza rete. Una riga per cantiere, l'id è quello del cantiere. La 21 non è usata: Dexie accetta
    // i numeri saltati.
    this.version(22).stores({
      equipment_hours_settings: 'id, tenantId, siteId',
    });
    // Richieste di offerta (voce 1.18b): righe, aziende e offerte dentro la richiesta, come sul server; la storia
    // (messaggi e passaggi di stato) a parte, perché il capocantiere scrive messaggi anche senza rete.
    // Versione 23 e non 21: la 22 (voce 1.16l) è arrivata prima in produzione, e un database già alla 22 non
    // riceverebbe più una tabella dichiarata in una versione più bassa.
    this.version(23).stores({
      quote_requests: 'id, tenantId, siteId, status',
      quote_request_events: 'id, tenantId, requestId, createdAt',
    });
  }
}

/** Ultima risposta di un blocco della Dashboard: `key` è l'indirizzo letto (con i parametri). */
export interface VistaDashboardLocale {
  key: string;
  data: unknown;
  /** Ora ISO 8601 in cui il dato è arrivato dal server. */
  savedAt: string;
}

/** Disposizione dei blocchi della Dashboard (stessi campi di `GET /api/dashboard/preferences`). */
export interface PreferenzeDashboardLocale {
  id: string;
  layout: LayoutDashboard;
  version?: number;
}

export interface LayoutDashboard {
  versione: number;
  blocchi: { id: string; visibile: boolean; ordine: number; dimensione: string }[];
}

/** Cantiere nella copia locale: stessi campi di `GET /api/sites` (vedi `features/cantieri/cantieri.service.ts`). */
export interface CantiereLocale {
  id: string;
  tenantId?: string;
  code: string;
  name: string;
  [campo: string]: unknown;
}

/** Attività del Gantt nella copia locale: stessi campi di `GET /api/site-tasks` (vedi `features/gantt/gantt.service.ts`). */
export interface AttivitaLocale {
  id: string;
  tenantId?: string;
  siteId: string;
  [campo: string]: unknown;
}

/** Baseline nella copia locale: stessi campi di `GET /api/site-baselines`. */
export interface BaselineLocale {
  id: string;
  tenantId?: string;
  siteId: string;
  [campo: string]: unknown;
}

/** Calendario lavorativo nella copia locale: stessi campi di `GET /api/site-calendars/{siteId}`. */
export interface CalendarioLocale {
  id: string;
  tenantId?: string;
  siteId: string;
  [campo: string]: unknown;
}

/** Persona dell'elenco nella copia locale: stessi campi di `GET /api/workers` (vedi `features/maestranze/personale.service.ts`). */
/** Riga di ore nella copia locale: stessi campi di `GET /api/work-hours` (vedi `features/maestranze/ore.service.ts`). */
export interface OraLocale {
  id: string;
  tenantId?: string;
  workerId: string;
  siteId: string;
  workDate: string;
  [campo: string]: unknown;
}

/** Ultima risposta di una pagina delle ore (`mine`, `team`, `site:<id>`): persone e cantieri. */
export interface VistaOreLocale {
  key: string;
  [campo: string]: unknown;
}

/** Rapportino nella copia locale: stessi campi di `RapportinoDto` (vedi `features/rapportini/rapportini.service.ts`). */
export interface RapportinoLocale {
  id: string;
  tenantId?: string;
  siteId: string;
  reportDate: string;
  [campo: string]: unknown;
}

/** Lavorazione di un gruppo del rapportino nella copia locale. */
export interface LavorazioneLocale {
  id: string;
  tenantId?: string;
  reportId: string;
  groupKind: string;
  groupKey: string;
  [campo: string]: unknown;
}

export interface PersonaLocale {
  id: string;
  tenantId?: string;
  [campo: string]: unknown;
}

/** Istanza condivisa del database locale, sostituibile nei test. */
export const LOCAL_DB = new InjectionToken<DbLocale>('LOCAL_DB', {
  providedIn: 'root',
  factory: () => new DbLocale(),
});

/** Ultima risposta di una pagina dei rapportini (presenti del giorno o archivio), per aprirla senza rete. */
export interface VistaRapportiniLocale {
  key: string;
  [campo: string]: unknown;
}

/** Richiesta di offerta nella copia locale: stessi campi di `GET /api/quote-requests` (`features/fornitori`). */
export interface RichiestaOffertaLocale {
  id: string;
  tenantId?: string;
  siteId: string;
  status: string;
  [campo: string]: unknown;
}

/** Messaggio o passaggio di stato di una richiesta: stessi campi di `GET /api/quote-request-events`. */
export interface EventoRichiestaLocale {
  id: string;
  tenantId?: string;
  requestId: string;
  createdAt: string;
  [campo: string]: unknown;
}

/** Fattura di manutenzione nella copia locale: stessi campi di `GET /api/equipment-maintenance-invoices`. */
export interface FatturaManutenzioneLocale {
  id: string;
  tenantId?: string;
  invoiceDate: string;
  [campo: string]: unknown;
}

/** Azienda dell'Indagine di mercato nella copia locale: stessi campi di `GET /api/suppliers` (`features/fornitori`). */
export interface AziendaLocale {
  id: string;
  tenantId?: string;
  name: string;
  [campo: string]: unknown;
}

/** Materiale nella copia locale: stessi campi di `GET /api/materials` (vedi `features/materiali/materiali.service.ts`). */
export interface MaterialeLocale {
  id: string;
  tenantId?: string;
  name: string;
  [campo: string]: unknown;
}

/** DDT nella copia locale, con le sue righe: stessi campi di `DdtDto`. */
export interface DdtLocale {
  id: string;
  tenantId?: string;
  siteId: string;
  status: string;
  [campo: string]: unknown;
}

/** Ultima risposta di una pagina dei DDT (voci WBS di un cantiere, cantiere proposto). */
export interface VistaDdtLocale {
  key: string;
  [campo: string]: unknown;
}

/** Attrezzatura nella copia locale: stessi campi di `GET /api/equipment` (vedi `features/attrezzature`). */
export interface AttrezzaturaLocale {
  id: string;
  tenantId?: string;
  origin: string;
  [campo: string]: unknown;
}

/** Segnalazione nella copia locale: stessi campi di `GET /api/equipment-reports`. */
export interface SegnalazioneLocale {
  id: string;
  tenantId?: string;
  equipmentId: string;
  [campo: string]: unknown;
}

/** Ore di un mezzo in un giorno nella copia locale: stessi campi di `GET /api/equipment-hours`. */
export interface OraMacchinaLocale {
  id: string;
  tenantId?: string;
  equipmentId: string;
  siteId: string;
  workDate: string;
  [campo: string]: unknown;
}

/** Cisterna di gasolio nella copia locale: stessi campi di `GET /api/fuel-tanks`. */
export interface CisternaLocale {
  id: string;
  tenantId?: string;
  siteId: string;
  [campo: string]: unknown;
}

/** Movimento del registro gasolio nella copia locale: stessi campi di `GET /api/fuel-movements`. */
export interface MovimentoGasolioLocale {
  id: string;
  tenantId?: string;
  siteId: string;
  tankId: string;
  [campo: string]: unknown;
}

/** Materiale usato nella copia locale: stessi campi di `GET /api/material-movements`. */
export interface MovimentoLocale {
  id: string;
  tenantId?: string;
  siteId: string;
  [campo: string]: unknown;
}

/** Compito della lista da fare nella copia locale: stessi campi di `GET /api/todo-tasks`. */
export interface CompitoLocale {
  id: string;
  tenantId?: string;
  siteId: string;
  [campo: string]: unknown;
}

/** Esito di un compito mandato dal dispositivo e non ancora arrivato al server. */
export interface EsitoCompitoLocale {
  id: string;
  tenantId?: string;
  taskId: string;
  [campo: string]: unknown;
}

/** Ultima risposta di una pagina della lista da fare (`list:…` o `mine:…`), per aprirla senza rete. */
export interface VistaCompitiLocale {
  key: string;
  [campo: string]: unknown;
}

/** Racconto del rapportino nella copia locale: stessi campi di `RaccontoDto`. */
export interface RaccontoLocale {
  id: string;
  tenantId?: string;
  reportId: string;
  [campo: string]: unknown;
}

/** Riga generica di una tabella di dominio nella copia locale: stessi campi della sua API. */
export interface RigaLocale {
  id: string;
  tenantId?: string;
  siteId?: string;
  [campo: string]: unknown;
}

/** Ultima risposta di una lettura calcolata dal server, per chiave (es. `costi:<cantiere>:<dal>:<al>`). */
export interface VistaLocale {
  key: string;
  [campo: string]: unknown;
}
