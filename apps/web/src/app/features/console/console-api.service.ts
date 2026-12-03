import { HttpClient, HttpErrorResponse, HttpHeaders, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, firstValueFrom } from 'rxjs';
import { API_URL } from '../../core/api/api-url';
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
  username: string;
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

/** Ruolo personalizzato di un'azienda: `name` è il nome breve, senza la sigla dell'azienda. */
export interface RuoloAzienda {
  name: string;
  permissions: string[];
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
}

export interface Dashboard {
  period: { type: TipoPeriodo; from: string; to: string; previousFrom: string; previousTo: string };
  clientsByStatus: Record<string, number>;
  newClients: Confronto;
  lostClients: Confronto;
  purchasedUsers: number;
  usedUsers: number;
  costs: Confronto;
  generalCosts: number;
  attributedCosts: number;
  costsByCategory: Record<string, number>;
  costsByMonth: { month: string; costs: number }[];
  expiringLicenses: { tenantId: string; name: string; validUntil: string }[];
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

  audit(tenantId: string): Promise<VoceAudit[]> {
    return this.call(
      this.http.get<VoceAudit[]>(`${this.base}/tenants/${tenantId}/audit`, this.options()),
    );
  }

  dashboard(period: TipoPeriodo, year: number, n: number): Promise<Dashboard> {
    const params = new HttpParams().set('period', period).set('year', year).set('n', n);
    return this.call(this.http.get<Dashboard>(`${this.base}/dashboard`, { ...this.options(), params }));
  }

  /** Scarica un CSV con il token degli amministratori (un semplice link non lo invierebbe). */
  async exportCsv(what: 'clients' | 'costs', period: TipoPeriodo, year: number, n: number): Promise<void> {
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
    a.click();
    URL.revokeObjectURL(url);
  }

  costs(filter: FiltroCosti): Promise<Pagina<Costo>> {
    let params = new HttpParams().set('page', filter.page).set('size', filter.size);
    for (const key of ['from', 'to', 'category', 'tenantId', 'q'] as const) {
      const value = filter[key];
      if (value) {
        params = params.set(key, value);
      }
    }
    return this.call(this.http.get<Pagina<Costo>>(`${this.base}/costs`, { ...this.options(), params }));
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
      throw new Error(describeError(error));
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
