import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, firstValueFrom } from 'rxjs';
import { API_URL } from '../../core/api/api-url';
import { describeError } from '../console/console-api.service';

/** Ruolo dell'azienda, come restituito da GET /api/roles (ADR 0035). */
export interface Ruolo {
  code: string;
  label: string;
  /** `system` (tutto il catalogo, sola lettura), `standard` (modello copiato) o `custom`. */
  kind: 'system' | 'standard' | 'custom';
  customized: boolean;
  dataScope: string;
  /** Contatore delle modifiche: si rimanda al salvataggio per il blocco ottimistico. */
  version: number;
  templateCode: string | null;
  templateVersion: number | null;
  permissions: string[];
  userCount: number;
  /** Livello nella gerarchia dell'azienda: 0 in cima, più ruoli possono averne uno uguale. `null` per il ruolo di sistema, che ne sta fuori. */
  hierarchyLevel: number | null;
  /** Nuova versione del modello di un ruolo standard personalizzato, finché l'amministratore non decide (voce 2.8). */
  templateUpdate?: AggiornamentoModello | null;
}

/** Che cosa cambierebbe applicando la nuova versione del modello: permessi che il ruolo riceverebbe e perderebbe. */
export interface AggiornamentoModello {
  version: number;
  label: string;
  dataScope: string;
  added: string[];
  removed: string[];
}

/** Permesso del catalogo con l'indicazione se chi agisce può concederlo ora (GET /api/roles/permissions). */
export interface PermessoConcedibile {
  code: string;
  module: string;
  level: 'VIEW' | 'EDIT' | 'APPROVE' | 'MANAGE';
  label: string;
  implies: string[];
  interfaceOnly: boolean;
  grantable: boolean;
  /** Perché non è concedibile: «non lo hai» o «escluso dal piano». */
  reason: string | null;
}

export interface NuovoRuolo {
  code: string;
  label: string;
  permissions: string[];
}

export interface ModificaRuolo {
  label: string;
  permissions: string[];
  version: number;
}

/**
 * Ruoli dell'azienda (voce 2.7). Solo online, come la gestione utenti: sono impostazioni dell'azienda, non
 * dati di dominio, quindi niente outbox né copia locale. L'azienda non compare mai: la deduce il server dal token.
 */
@Injectable({ providedIn: 'root' })
export class RuoliService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = `${inject(API_URL)}/roles`;

  list(): Promise<Ruolo[]> {
    return this.call(this.http.get<Ruolo[]>(this.apiUrl));
  }

  permissions(): Promise<PermessoConcedibile[]> {
    return this.call(this.http.get<PermessoConcedibile[]>(`${this.apiUrl}/permissions`));
  }

  create(input: NuovoRuolo): Promise<Ruolo> {
    return this.call(this.http.post<Ruolo>(this.apiUrl, input));
  }

  /** Salva la gerarchia: i codici di tutti i ruoli per livello, dal più alto al più basso. */
  saveHierarchy(levels: string[][]): Promise<Ruolo[]> {
    return this.call(this.http.put<Ruolo[]>(`${this.apiUrl}/hierarchy`, { levels }));
  }

  update(code: string, input: ModificaRuolo): Promise<Ruolo> {
    return this.call(this.http.put<Ruolo>(`${this.apiUrl}/${encodeURIComponent(code)}`, input));
  }

  /** Applica (il ruolo torna al modello) o ignora la nuova versione del modello per un ruolo personalizzato. */
  decideTemplateUpdate(
    code: string,
    action: 'apply' | 'ignore',
    templateVersion: number,
  ): Promise<Ruolo> {
    return this.call(
      this.http.put<Ruolo>(`${this.apiUrl}/${encodeURIComponent(code)}/template-update`, {
        action,
        templateVersion,
      }),
    );
  }

  delete(code: string): Promise<void> {
    return this.call(this.http.delete<void>(`${this.apiUrl}/${encodeURIComponent(code)}`));
  }

  private async call<T>(request: Observable<T>): Promise<T> {
    try {
      return await firstValueFrom(request);
    } catch (error) {
      throw new Error(descriviErroreRuoli(error), { cause: error });
    }
  }
}

/**
 * Messaggio per l'utente. Qui il 403 e il 409 dell'API hanno un testo preciso (nessuna escalation, ruolo assegnato,
 * modifica concorrente, ultimo titolare): si mostra quello, non il generico «Operazione non consentita».
 */
export function descriviErroreRuoli(error: unknown): string {
  if (
    error instanceof HttpErrorResponse &&
    (error.status === 403 || error.status === 409 || error.status === 400)
  ) {
    const detail = (error.error as { detail?: string } | null)?.detail;
    if (detail) {
      return detail;
    }
    if (error.status === 403) {
      return 'Non hai il permesso di fare questa modifica.';
    }
    if (error.status === 409) {
      return 'Operazione in conflitto con lo stato attuale: ricarica la pagina e riprova.';
    }
  }
  return describeError(error);
}
