import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { API_URL } from '../api/api-url';
import { etichettePermessiDelMenu } from '../layout/menu.config';

/** Profilo dell'utente corrente, come restituito da GET /api/me. */
export interface UtenteCorrente {
  userId: string;
  username: string | null;
  name: string | null;
  email: string | null;
  tenant: { id: string; name: string; kind: string; status: string } | null;
  roles: string[];
  permissions: string[];
}

/** Etichette dei ruoli applicativi. */
export const ROLE_LABELS: Record<string, string> = {
  admin: 'Amministratore',
  operator: 'Operatore',
  viewer: 'Consultazione',
};

/** Etichette dei permessi. */
export const PERMISSION_LABELS: Record<string, string> = {
  ...etichettePermessiDelMenu(),
  'assistant:use': "Usare l'assistente",
  'notifications:send': 'Inviare comunicazioni ai dipendenti',
  'users:manage': 'Gestire gli utenti',
  'attachments:read': 'Consultare gli allegati e le foto',
  'attachments:write': 'Aggiungere e rimuovere allegati e foto',
  'company:manage': "Modificare i dati anagrafici dell'azienda",
  'roles:manage': "Gestire i ruoli e le assegnazioni dell'azienda",
  'accounting:approve': 'Confermare e sbloccare i SAL, segnare i pagamenti',
};

/**
 * Profilo, ruoli e permessi dell'utente.
 * Serve a mostrare o nascondere la UI: i permessi sono verificati comunque dal backend.
 */
@Injectable({ providedIn: 'root' })
export class ProfiloService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = inject(API_URL);

  private readonly state = signal<UtenteCorrente | null>(null);
  private loading: Promise<UtenteCorrente | null> | null = null;

  readonly me = this.state.asReadonly();
  readonly permissions = computed(() => new Set(this.state()?.permissions ?? []));

  hasPermission(permission: string): boolean {
    return this.permissions().has(permission);
  }

  load(force = false): Promise<UtenteCorrente | null> {
    if (!this.loading || force) {
      this.loading = firstValueFrom(this.http.get<UtenteCorrente>(`${this.apiUrl}/me`))
        .then((value) => {
          this.state.set(value);
          return value;
        })
        .catch(() => {
          this.state.set(null);
          this.loading = null;
          return null;
        });
    }
    return this.loading;
  }
}
