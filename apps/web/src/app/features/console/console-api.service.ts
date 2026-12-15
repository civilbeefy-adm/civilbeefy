import { HttpClient, HttpErrorResponse, HttpHeaders, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, firstValueFrom } from 'rxjs';
import { API_URL } from '../../core/api/api-url';
import { uuidv7 } from '../../shared/uuid';
import { ConsoleAuthService } from './console-auth.service';

export interface ConsoleLicense {
  plan: string;
  maxUsers: number;
  features: string[];
  aiQuotaMonthly: number;
  validFrom: string;
  validUntil: string | null;
}

export interface ConsoleTenant {
  id: string;
  name: string;
  slug: string;
  kind: 'customer' | 'demo';
  status: ConsoleStatus;
  createdAt: string;
  license: ConsoleLicense | null;
}

export type ConsoleStatus = 'active' | 'suspended' | 'expired' | 'archived';

export interface ProfiloAzienda {
  vatNumber: string;
  taxCode: string | null;
  email: string;
  sdiCode: string | null;
  pec: string | null;
  street: string;
  postalCode: string;
  city: string;
  province: string;
  country: string;
  notes: string | null;
}

/** Un campo dell'anagrafica cambiato da un utente dell'azienda. */
export interface CampoModificato {
  field: string;
  from: string | null;
  to: string | null;
}

/** Avviso per la console: un'azienda ha modificato i propri dati. */
export interface NotificaConsole {
  id: string;
  tenantId: string;
  tenantName: string;
  type: string;
  actorName: string | null;
  changes: CampoModificato[];
  createdAt: string;
  readAt: string | null;
}

export interface NotificheConsole {
  unread: number;
  items: NotificaConsole[];
}

export interface Referente {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  jobRole: string | null;
  primary: boolean;
}

export type ReferenteInput = Omit<Referente, 'id'>;

/** Scheda azienda: aziende, licenza, anagrafica e referenti. */
export interface SchedaTenant extends ConsoleTenant {
  profile: ProfiloAzienda | null;
  contacts: Referente[];
}

export interface RiepilogoTenant {
  id: string;
  name: string;
  slug: string;
  status: ConsoleStatus;
  vatNumber: string | null;
  maxUsers: number | null;
  /** -1 se il provider di identità non ha risposto. */
  usedUsers: number;
  createdAt: string;
  /** Giorni di ritardo della scadenza non pagata più vecchia; `null` se in regola (voce 1.5). */
  overdueDays: number | null;
}

export interface Pagina<T> {
  content: T[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

export interface FiltroElenco {
  page: number;
  size: number;
  q: string;
  /** `active`, `suspended`, `archived`, `all`; vuoto = tutte tranne le archiviate. */
  status: string;
  sort: string;
}

export interface TenantCreato {
  tenant: SchedaTenant;
  admin: { user: ConsoleUser; temporaryPassword: string };
}

export interface LicenzaInput {
  plan: string;
  maxUsers: number;
  features: string[];
  aiQuotaMonthly: number;
  validUntil: string | null;
}

export interface ConsoleUser {
  id: string;
  username: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  enabled: boolean;
  roles: string[];
  createdAt: string | null;
}

export interface NuovoUtenteInput {
  email: string;
  firstName: string;
  lastName: string;
  roles: string[];
}

export interface VoceAudit {
  id: string;
  actorName: string | null;
  action: string;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface Catalog {
  features: string[];
  /** Ruoli base (account e sito). */
  roles: string[];
  /** Codici dei permessi tra cui comporre un ruolo personalizzato. */
  permissions: string[];
}

/** Esito (o anteprima) della riconciliazione dei modelli di ruolo: solo codici e conteggi. */
export interface RapportoRiconciliazione {
  tenantId: string;
  applicato: boolean;
  ruoliAggiunti: string[];
  ruoliAggiornati: string[];
  ruoliSegnalati: string[];
  permessiRimossi: number;
  errore: string | null;
}

/** Ruolo personalizzato di un'azienda: `name` è il nome breve, senza la sigla dell'azienda. */
export interface RuoloAzienda {
  name: string;
  permissions: string[];
}

export interface VersioneContratto {
  id: string;
  fileName: string;
  mimeType: string | null;
  sizeBytes: number;
  sha256: string;
  uploadedAt: string;
  uploadedByName: string | null;
}

/** Contratto di un'azienda (voce 1.3): le date sono solo informative (`yyyy-MM-dd`). */
export interface Contratto {
  id: string;
  title: string;
  signedOn: string | null;
  startsOn: string | null;
  endsOn: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  /** Ultima versione del file, o `null` se non è ancora stato caricato. */
  currentFile: VersioneContratto | null;
  fileVersions: number;
}

export type ContrattoInput = Pick<
  Contratto,
  'title' | 'signedOn' | 'startsOn' | 'endsOn' | 'notes'
>;

/** Limite del file (decisione del titolare): lo ripete il backend. */
export const MAX_FILE_CONTRATTO = 50 * 1024 * 1024;

/** SHA-256 esadecimale del file, calcolato nel browser (il backend lo verifica sull'archivio). */
export async function sha256Hex(file: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export type TipoPeriodo = 'month' | 'quarter' | 'year';

export interface Confronto {
  current: number;
  previous: number;
}

export interface ClienteDashboard {
  tenantId: string;
  name: string;
  status: string;
  maxUsers: number | null;
  /** -1 se il provider di identità non risponde. */
  usedUsers: number;
  licenseValidUntil: string | null;
  attributedCosts: number;
  /** Quota mensile netta di oggi; null senza condizione economica in vigore. */
  monthlyFee: number | null;
  /** Incassato netto nel periodo. */
  collected: number;
  /** Residuo lordo in ritardo a oggi. */
  overdue: number;
  /** Incassato − costi attribuiti. */
  margin: number;
  contractEndsOn: string | null;
}

export interface Dashboard {
  period: { type: TipoPeriodo; from: string; to: string; previousFrom: string; previousTo: string };
  clientsByStatus: Record<string, number>;
  newClients: Confronto;
  lostClients: Confronto;
  purchasedUsers: number;
  usedUsers: number;
  costs: Confronto;
  /** Ricavi netti: attesi per mese di competenza, incassati per data di incasso. */
  expectedRevenue: Confronto;
  collectedRevenue: Confronto;
  /** Incassato − costi del periodo. */
  margin: Confronto;
  monthlyRecurringRevenue: number;
  generalCosts: number;
  attributedCosts: number;
  costsByCategory: Record<string, number>;
  costsByMonth: { month: string; costs: number; expected: number; collected: number }[];
  expiringLicenses: { tenantId: string; name: string; validUntil: string }[];
  expiringContracts: { tenantId: string; name: string; title: string; endsOn: string }[];
  overduePayments: { tenantId: string; name: string; oldestDueOn: string; amountGross: number }[];
  clients: ClienteDashboard[];
}

export interface Costo {
  id: string;
  incurredOn: string;
  amountEur: number;
  category: string;
  description: string | null;
  tenantId: string | null;
  tenantName: string | null;
  updatedAt: string;
}

export interface CostoInput {
  incurredOn: string;
  amountEur: number;
  category: string;
  description: string | null;
  tenantId: string | null;
}

/** Errori uguali (stessa impronta) nel periodo filtrato (voce 1.6). */
export interface GruppoErrore {
  fingerprint: string;
  level: 'WARN' | 'ERROR';
  logger: string;
  messageTemplate: string;
  exceptionClass: string | null;
  count: number;
  tenantCount: number;
  firstAt: string;
  lastAt: string;
}

export interface OccorrenzaErrore {
  id: string;
  occurredAt: string;
  level: 'WARN' | 'ERROR';
  tenantId: string | null;
  tenantName: string | null;
  requestId: string | null;
}

export interface DettaglioGruppoErrore {
  group: GruppoErrore;
  stackTrace: string | null;
  occurrences: Pagina<OccorrenzaErrore>;
}

export interface FiltroErrori {
  page: number;
  size: number;
  /** Giorni `yyyy-MM-dd`, entrambi compresi. */
  from?: string;
  to?: string;
  level?: string;
  tenantId?: string;
  requestId?: string;
}

// --- Condizioni economiche e pagamenti (voce 1.5) ---------------------------------------------
// Importi in euro come numeri (NUMERIC(12,2) nel database); le date sono `yyyy-MM-dd`.

export interface CondizioneEconomica {
  id: string;
  validFrom: string;
  salePrice: number | null;
  unitFee: number;
  vatRate: number;
  discountPercent: number;
  freeMonths: number;
  dueDay: number;
  notes: string | null;
  createdAt: string | null;
  createdByName: string | null;
}

export type CondizioneInput = Omit<CondizioneEconomica, 'id' | 'createdAt' | 'createdByName'>;

/** Stato calcolato dal server: gratuita, da incassare, parziale, incassata, in ritardo, annullata. */
export type StatoScadenza = 'free' | 'to_collect' | 'partial' | 'paid' | 'overdue' | 'cancelled';

export type MetodoIncasso = 'transfer' | 'card' | 'cash' | 'other';

export interface Incasso {
  id: string;
  receivedOn: string;
  /** Negativo nello storno. */
  amount: number;
  reversesId: string | null;
  method: MetodoIncasso;
  invoiceRef: string | null;
  notes: string | null;
  createdAt: string;
  createdByName: string | null;
}

export interface Scadenza {
  id: string;
  /** Primo giorno del mese di competenza. */
  periodMonth: string;
  dueOn: string;
  usersBilled: number;
  amountNet: number;
  vatRate: number;
  amountGross: number;
  received: number;
  balance: number;
  state: StatoScadenza;
  daysOverdue: number;
  notes: string | null;
  /** Creata dal processo giornaliero (non a mano). */
  generated: boolean;
  receipts: Incasso[];
}

export interface ScadenzaInput {
  periodMonth: string;
  dueOn: string;
  usersBilled: number;
  amountNet: number;
  vatRate: number;
  status: 'open' | 'cancelled';
  notes: string | null;
}

export interface IncassoInput {
  receivedOn: string;
  amount: number;
  method: MetodoIncasso;
  invoiceRef: string | null;
  notes: string | null;
}

export interface EconomiaAzienda {
  /** Utenti acquistati (`licenses.max_users`). */
  usersPurchased: number | null;
  current: CondizioneEconomica | null;
  pricing: CondizioneEconomica[];
  dues: Scadenza[];
  summary: { received: number; toCollect: number; overdue: number };
  billing: {
    /** `null` = nessuna sospensione automatica. */
    autoSuspendDays: number | null;
    autoSuspendedAt: string | null;
    reactivatedAt: string | null;
  };
}

/** Scadenza nella pagina Pagamenti; `tenantStatus` vuoto se l'azienda è stata eliminata. */
export interface RigaScadenza {
  tenantId: string;
  tenantName: string | null;
  tenantStatus: ConsoleStatus | null;
  due: Scadenza;
}

export interface FiltroCosti {
  page: number;
  size: number;
  from?: string;
  to?: string;
  category?: string;
  tenantId?: string;
  q?: string;
}

/**
 * API della console di piattaforma. Usa SOLO il token degli amministratori (realm piattaforma):
 * l'interceptor dell'app non aggiunge qui il token dei dipendenti.
 * Console solo online: nessuna outbox, le modifiche vanno subito al server (ADR 0010).
 */
@Injectable({ providedIn: 'root' })
export class ConsoleApiService {
  private readonly http = inject(HttpClient);
  private readonly base = `${inject(API_URL)}/platform`;
  private readonly auth = inject(ConsoleAuthService);

  catalog(): Promise<Catalog> {
    return this.call(this.http.get<Catalog>(`${this.base}/catalog`, this.options()));
  }

  tenants(filter?: Partial<FiltroElenco>): Promise<Pagina<RiepilogoTenant>> {
    let params = new HttpParams();
    for (const [key, value] of Object.entries(filter ?? {})) {
      if (value !== undefined && value !== '') {
        params = params.set(key, String(value));
      }
    }
    return this.call(
      this.http.get<Pagina<RiepilogoTenant>>(`${this.base}/tenants`, { ...this.options(), params }),
    );
  }

  tenant(id: string): Promise<SchedaTenant> {
    return this.call(this.http.get<SchedaTenant>(`${this.base}/tenants/${id}`, this.options()));
  }

  createTenant(input: {
    id: string;
    name: string;
    slug: string;
    license: LicenzaInput;
    profile: ProfiloAzienda;
    contacts: ReferenteInput[];
  }): Promise<TenantCreato> {
    return this.call(this.http.post<TenantCreato>(`${this.base}/tenants`, input, this.options()));
  }

  updateTenant(
    id: string,
    input: { name: string; status: 'active' | 'suspended' | 'archived' },
  ): Promise<ConsoleTenant> {
    return this.call(
      this.http.put<ConsoleTenant>(`${this.base}/tenants/${id}`, input, this.options()),
    );
  }

  notifications(): Promise<NotificheConsole> {
    return this.call(this.http.get<NotificheConsole>(`${this.base}/notifications`, this.options()));
  }

  markNotificationRead(id: string): Promise<void> {
    return this.call(
      this.http.post<void>(`${this.base}/notifications/${id}/read`, null, this.options()),
    );
  }

  markAllNotificationsRead(): Promise<void> {
    return this.call(
      this.http.post<void>(`${this.base}/notifications/read-all`, null, this.options()),
    );
  }

  updateProfile(id: string, input: ProfiloAzienda): Promise<ProfiloAzienda> {
    return this.call(
      this.http.put<ProfiloAzienda>(`${this.base}/tenants/${id}/profile`, input, this.options()),
    );
  }

  saveContact(tenantId: string, contactId: string, input: ReferenteInput): Promise<Referente[]> {
    return this.call(
      this.http.put<Referente[]>(
        `${this.base}/tenants/${tenantId}/contacts/${contactId}`,
        input,
        this.options(),
      ),
    );
  }

  deleteContact(tenantId: string, contactId: string, newPrimary?: string): Promise<void> {
    const params = newPrimary ? new HttpParams().set('newPrimary', newPrimary) : new HttpParams();
    return this.call(
      this.http.delete<void>(`${this.base}/tenants/${tenantId}/contacts/${contactId}`, {
        ...this.options(),
        params,
      }),
    );
  }

  /** Eliminazione definitiva: solo per aziende archiviate, con la ragione sociale digitata. */
  deleteTenant(id: string, confirmName: string): Promise<void> {
    return this.call(
      this.http.delete<void>(`${this.base}/tenants/${id}`, {
        ...this.options(),
        body: { confirmName },
      }),
    );
  }

  updateLicense(id: string, input: LicenzaInput): Promise<ConsoleTenant> {
    return this.call(
      this.http.put<ConsoleTenant>(`${this.base}/tenants/${id}/license`, input, this.options()),
    );
  }

  users(tenantId: string): Promise<ConsoleUser[]> {
    return this.call(
      this.http.get<ConsoleUser[]>(`${this.base}/tenants/${tenantId}/users`, this.options()),
    );
  }

  createUser(
    tenantId: string,
    input: NuovoUtenteInput,
  ): Promise<{ user: ConsoleUser; temporaryPassword: string }> {
    return this.call(
      this.http.post<{ user: ConsoleUser; temporaryPassword: string }>(
        `${this.base}/tenants/${tenantId}/users`,
        input,
        this.options(),
      ),
    );
  }

  roles(tenantId: string): Promise<RuoloAzienda[]> {
    return this.call(
      this.http.get<RuoloAzienda[]>(`${this.base}/tenants/${tenantId}/roles`, this.options()),
    );
  }

  saveRole(tenantId: string, name: string, permissions: string[]): Promise<RuoloAzienda> {
    return this.call(
      this.http.put<RuoloAzienda>(
        `${this.base}/tenants/${tenantId}/roles/${encodeURIComponent(name)}`,
        { permissions },
        this.options(),
      ),
    );
  }

  /** Anteprima (apply = false) o applicazione dei modelli di ruolo aggiornati alle aziende (ADR 0035, voce 2.8). */
  riconciliaModelli(tenantId: string, apply: boolean): Promise<RapportoRiconciliazione> {
    return this.call(
      this.http.post<RapportoRiconciliazione>(
        `${this.base}/tenants/${tenantId}/roles/reconcile?apply=${apply}`,
        {},
        this.options(),
      ),
    );
  }

  /** Assegnazioni dei ruoli nel database (solo `sub` e codici dei ruoli). */
  assegnazioniRuoli(tenantId: string): Promise<{ userId: string; roles: string[] }[]> {
    return this.call(
      this.http.get<{ userId: string; roles: string[] }[]>(
        `${this.base}/tenants/${tenantId}/roles/assignments`,
        this.options(),
      ),
    );
  }

  /** Rimedio di emergenza (ADR 0035, sezione 6): ruolo di sistema a un utente dell'azienda. */
  rimedioTitolare(tenantId: string, userId: string): Promise<{ assigned: boolean }> {
    return this.call(
      this.http.post<{ assigned: boolean }>(
        `${this.base}/tenants/${tenantId}/users/${encodeURIComponent(userId)}/emergency-owner`,
        { confirm: true },
        this.options(),
      ),
    );
  }

  deleteRole(tenantId: string, name: string): Promise<void> {
    return this.call(
      this.http.delete<void>(
        `${this.base}/tenants/${tenantId}/roles/${encodeURIComponent(name)}`,
        this.options(),
      ),
    );
  }

  updateUser(
    tenantId: string,
    userId: string,
    input: { enabled?: boolean; roles?: string[] },
  ): Promise<ConsoleUser> {
    return this.call(
      this.http.put<ConsoleUser>(
        `${this.base}/tenants/${tenantId}/users/${userId}`,
        input,
        this.options(),
      ),
    );
  }

  resetPassword(tenantId: string, userId: string): Promise<{ temporaryPassword: string }> {
    return this.call(
      this.http.post<{ temporaryPassword: string }>(
        `${this.base}/tenants/${tenantId}/users/${userId}/password`,
        {},
        this.options(),
      ),
    );
  }

  // --- Contratti (voce 1.3) -------------------------------------------------------------------

  contracts(tenantId: string): Promise<Contratto[]> {
    return this.call(
      this.http.get<Contratto[]>(`${this.base}/tenants/${tenantId}/contracts`, this.options()),
    );
  }

  /** Crea o aggiorna: l'id lo sceglie il client (UUID v7), la richiesta è idempotente. */
  saveContract(tenantId: string, id: string, input: ContrattoInput): Promise<Contratto> {
    return this.call(
      this.http.put<Contratto>(
        `${this.base}/tenants/${tenantId}/contracts/${id}`,
        input,
        this.options(),
      ),
    );
  }

  contractVersions(tenantId: string, contractId: string): Promise<VersioneContratto[]> {
    return this.call(
      this.http.get<VersioneContratto[]>(
        `${this.base}/tenants/${tenantId}/contracts/${contractId}/files`,
        this.options(),
      ),
    );
  }

  /**
   * Carica una nuova versione del file in due passi: URL firmato, `PUT` diretto al bucket (senza il token
   * dell'app: l'URL è già firmato) e conferma, che il server verifica su dimensione e SHA-256.
   */
  async uploadContractFile(
    tenantId: string,
    contractId: string,
    file: File,
  ): Promise<VersioneContratto> {
    if (file.size === 0) {
      throw new Error('Il file è vuoto');
    }
    if (file.size > MAX_FILE_CONTRATTO) {
      throw new Error('Il file supera il limite di 50 MB');
    }
    const descrizione = {
      fileName: file.name,
      mimeType: file.type || null,
      sizeBytes: file.size,
      sha256: await sha256Hex(file),
    };
    const fileId = uuidv7();
    const base = `${this.base}/tenants/${tenantId}/contracts/${contractId}/files/${fileId}`;
    const firmato = await this.call(
      this.http.post<{ url: string; headers: Record<string, string> }>(
        `${base}/upload-url`,
        descrizione,
        this.options(),
      ),
    );
    let response: Response;
    try {
      response = await fetch(firmato.url, { method: 'PUT', headers: firmato.headers, body: file });
    } catch {
      throw new Error(
        'Caricamento non riuscito: archivio non raggiungibile (controlla il CORS del bucket)',
      );
    }
    if (!response.ok) {
      throw new Error(`Caricamento non riuscito (errore ${response.status} dell'archivio)`);
    }
    return this.call(this.http.put<VersioneContratto>(base, descrizione, this.options()));
  }

  /** URL firmato di scarico (10 minuti): il file è sempre `attachment`, non si apre nel browser. */
  async contractDownloadUrl(tenantId: string, contractId: string, fileId: string): Promise<string> {
    const risposta = await this.call(
      this.http.get<{ url: string }>(
        `${this.base}/tenants/${tenantId}/contracts/${contractId}/files/${fileId}/download-url`,
        this.options(),
      ),
    );
    return risposta.url;
  }

  // --- Condizioni economiche e pagamenti (voce 1.5) -------------------------------------------

  economics(tenantId: string): Promise<EconomiaAzienda> {
    return this.call(this.http.get<EconomiaAzienda>(this.economicsUrl(tenantId), this.options()));
  }

  /** Nuova condizione (le condizioni non si modificano: una variazione è una nuova decorrenza). */
  savePricing(tenantId: string, input: CondizioneInput): Promise<EconomiaAzienda> {
    return this.call(
      this.http.put<EconomiaAzienda>(
        `${this.economicsUrl(tenantId)}/pricing/${uuidv7()}`,
        input,
        this.options(),
      ),
    );
  }

  saveDue(tenantId: string, id: string, input: ScadenzaInput): Promise<EconomiaAzienda> {
    return this.call(
      this.http.put<EconomiaAzienda>(
        `${this.economicsUrl(tenantId)}/dues/${id}`,
        input,
        this.options(),
      ),
    );
  }

  addReceipt(tenantId: string, dueId: string, input: IncassoInput): Promise<EconomiaAzienda> {
    return this.call(
      this.http.put<EconomiaAzienda>(
        `${this.economicsUrl(tenantId)}/dues/${dueId}/receipts/${uuidv7()}`,
        input,
        this.options(),
      ),
    );
  }

  /** Storno di un incasso per intero, con il motivo. */
  reverseReceipt(
    tenantId: string,
    dueId: string,
    receiptId: string,
    input: { receivedOn: string; notes: string },
  ): Promise<EconomiaAzienda> {
    return this.call(
      this.http.put<EconomiaAzienda>(
        `${this.economicsUrl(tenantId)}/dues/${dueId}/receipts/${receiptId}/reversal/${uuidv7()}`,
        input,
        this.options(),
      ),
    );
  }

  /** Soglia di sospensione automatica in giorni; `null` la disattiva. */
  saveBilling(tenantId: string, autoSuspendDays: number | null): Promise<EconomiaAzienda> {
    return this.call(
      this.http.put<EconomiaAzienda>(
        `${this.economicsUrl(tenantId)}/billing`,
        { autoSuspendDays },
        this.options(),
      ),
    );
  }

  /** Scadenze di tutte le aziende: `month` come `yyyy-MM`; senza mese solo quelle da incassare. */
  allDues(filter: { month?: string; state?: string }): Promise<RigaScadenza[]> {
    let params = new HttpParams();
    for (const key of ['month', 'state'] as const) {
      const value = filter[key];
      if (value) {
        params = params.set(key, value);
      }
    }
    return this.call(
      this.http.get<RigaScadenza[]>(`${this.base}/economics/dues`, { ...this.options(), params }),
    );
  }

  /** Genera subito le scadenze del mese corrente (lo fa comunque il processo giornaliero). */
  generateDues(): Promise<{ created: number }> {
    return this.call(
      this.http.post<{ created: number }>(`${this.base}/economics/generate`, null, this.options()),
    );
  }

  private economicsUrl(tenantId: string): string {
    return `${this.base}/tenants/${tenantId}/economics`;
  }

  audit(tenantId: string): Promise<VoceAudit[]> {
    return this.call(
      this.http.get<VoceAudit[]>(`${this.base}/tenants/${tenantId}/audit`, this.options()),
    );
  }

  dashboard(period: TipoPeriodo, year: number, n: number): Promise<Dashboard> {
    const params = new HttpParams().set('period', period).set('year', year).set('n', n);
    return this.call(
      this.http.get<Dashboard>(`${this.base}/dashboard`, { ...this.options(), params }),
    );
  }

  /** Scarica un CSV con il token degli amministratori (un semplice link non lo invierebbe). */
  async exportCsv(
    what: 'clients' | 'costs',
    period: TipoPeriodo,
    year: number,
    n: number,
  ): Promise<void> {
    const params = new HttpParams().set('period', period).set('year', year).set('n', n);
    const blob = await this.call(
      this.http.get(`${this.base}/dashboard/export/${what}.csv`, {
        ...this.options(),
        params,
        responseType: 'blob',
      }),
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = what === 'clients' ? 'clienti.csv' : 'costi.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    // Revocare subito può interrompere il download in alcuni browser e WebView.
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  private errorParams(filter: FiltroErrori): HttpParams {
    let params = new HttpParams().set('page', filter.page).set('size', filter.size);
    for (const key of ['from', 'to', 'level', 'tenantId', 'requestId'] as const) {
      const value = filter[key];
      if (value) {
        params = params.set(key, value);
      }
    }
    return params;
  }

  errorGroups(filter: FiltroErrori): Promise<Pagina<GruppoErrore>> {
    return this.call(
      this.http.get<Pagina<GruppoErrore>>(`${this.base}/errors`, {
        ...this.options(),
        params: this.errorParams(filter),
      }),
    );
  }

  errorGroup(fingerprint: string, filter: FiltroErrori): Promise<DettaglioGruppoErrore> {
    return this.call(
      this.http.get<DettaglioGruppoErrore>(
        `${this.base}/errors/${encodeURIComponent(fingerprint)}`,
        {
          ...this.options(),
          params: this.errorParams(filter),
        },
      ),
    );
  }

  costs(filter: FiltroCosti): Promise<Pagina<Costo>> {
    let params = new HttpParams().set('page', filter.page).set('size', filter.size);
    for (const key of ['from', 'to', 'category', 'tenantId', 'q'] as const) {
      const value = filter[key];
      if (value) {
        params = params.set(key, value);
      }
    }
    return this.call(
      this.http.get<Pagina<Costo>>(`${this.base}/costs`, { ...this.options(), params }),
    );
  }

  saveCost(id: string, input: CostoInput): Promise<Costo> {
    return this.call(this.http.put<Costo>(`${this.base}/costs/${id}`, input, this.options()));
  }

  deleteCost(id: string): Promise<void> {
    return this.call(this.http.delete<void>(`${this.base}/costs/${id}`, this.options()));
  }

  private options(): { headers: HttpHeaders } {
    const token = this.auth.accessToken();
    return {
      headers: token ? new HttpHeaders({ Authorization: `Bearer ${token}` }) : new HttpHeaders(),
    };
  }

  private async call<T>(request: Observable<T>): Promise<T> {
    try {
      return await firstValueFrom(request);
    } catch (error) {
      throw new Error(describeError(error), { cause: error });
    }
  }
}

/** Messaggio leggibile da un errore dell'API (RFC 9457 detail). */
export function describeError(error: unknown): string {
  if (error instanceof HttpErrorResponse) {
    if (error.status === 0) {
      return 'Server non raggiungibile';
    }
    if (error.status === 401) {
      return 'Sessione scaduta: accedi di nuovo';
    }
    if (error.status === 403) {
      return 'Operazione non consentita';
    }
    const detail = (error.error as { detail?: string } | null)?.detail;
    return detail ?? `Errore ${error.status}`;
  }
  return error instanceof Error ? error.message : String(error);
}
