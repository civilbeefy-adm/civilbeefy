import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, firstValueFrom } from 'rxjs';
import { API_URL } from '../../core/api/api-url';
import { descriviErroreRuoli } from '../ruoli/ruoli.service';

export interface UtenteAzienda {
  id: string;
  username: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  enabled: boolean;
  roles: string[];
  createdAt: string | null;
  /** Ultima email d'invito partita; `null` = mai mandata (ad esempio utente importato da file). */
  invitedAt?: string | null;
}

export interface EsitoInvito {
  user: UtenteAzienda;
  invitoInviato: boolean;
  errore: string | null;
}

export interface InvitoInput {
  email: string;
  firstName: string;
  lastName: string;
  roles: string[];
  /** `false` crea l'utente senza mandare l'email d'invito; assente = sì. */
  sendInvite?: boolean;
}

/** Importazione da file in background (voce 2.11c). */
export interface ImportazioneInput {
  fileName: string | null;
  rows: { email: string; firstName: string; lastName: string; roles: string[] }[];
}

export interface Importazione {
  id: string;
  fileName: string | null;
  status: 'running' | 'done';
  total: number;
  created: number;
  errors: number;
  pending: number;
  createdByName: string | null;
  createdAt: string;
  finishedAt: string | null;
}

export interface RigaImportata {
  position: number;
  email: string;
  firstName: string;
  lastName: string;
  roles: string[];
  status: 'pending' | 'created' | 'error';
  error: string | null;
  userId: string | null;
  processedAt: string | null;
}

export interface DettaglioImportazione {
  importazione: Importazione;
  rows: RigaImportata[];
}

/**
 * Associazione delle colonne di un file proposta dall'assistente (voce 2.11b): indici da 0, `null` = nessuna colonna.
 * `roles` associa i valori della colonna del ruolo ai codici dei ruoli dell'azienda.
 */
export interface SuggerimentoMappatura {
  email: number | null;
  firstName: number | null;
  lastName: number | null;
  fullName: number | null;
  surnameFirst: boolean;
  username: number | null;
  role: number | null;
  roles: Record<string, string>;
}

export interface RichiestaSuggerimento {
  headers: string[];
  sample: string[][];
  roleValues: string[];
}

/** Ruolo dell'azienda assegnabile agli utenti, dal database (voce 2.7): `roles` degli utenti sono questi codici. */
export interface RuoloDisponibile {
  code: string;
  label: string;
  kind: 'system' | 'standard' | 'custom';
}

/**
 * Utenti dell'azienda dell'utente collegato (voce 5.4). Solo online, come la console: sono chiamate
 * al provider di identità, non dati di dominio, quindi niente outbox né copia locale (ADR 0027).
 * L'azienda non compare mai nelle richieste: la deduce il server dal token.
 */
@Injectable({ providedIn: 'root' })
export class UtentiService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = `${inject(API_URL)}/users`;

  list(): Promise<UtenteAzienda[]> {
    return this.call(this.http.get<UtenteAzienda[]>(this.apiUrl));
  }

  roles(): Promise<RuoloDisponibile[]> {
    return this.call(this.http.get<RuoloDisponibile[]>(`${this.apiUrl}/roles`));
  }

  invite(input: InvitoInput): Promise<EsitoInvito> {
    return this.call(this.http.post<EsitoInvito>(this.apiUrl, input));
  }

  /** Avvia l'importazione: il server risponde subito e crea gli utenti in background, senza email d'invito. */
  avviaImportazione(input: ImportazioneInput): Promise<Importazione> {
    return this.call(this.http.post<Importazione>(`${this.apiUrl}/imports`, input));
  }

  importazioni(): Promise<Importazione[]> {
    return this.call(this.http.get<Importazione[]>(`${this.apiUrl}/imports`));
  }

  importazione(id: string): Promise<DettaglioImportazione> {
    return this.call(this.http.get<DettaglioImportazione>(`${this.apiUrl}/imports/${id}`));
  }

  suggestMapping(input: RichiestaSuggerimento): Promise<SuggerimentoMappatura> {
    return this.call(
      this.http.post<SuggerimentoMappatura>(`${this.apiUrl}/import/suggest-mapping`, input),
    );
  }

  update(id: string, input: { enabled?: boolean; roles?: string[] }): Promise<UtenteAzienda> {
    return this.call(this.http.put<UtenteAzienda>(`${this.apiUrl}/${id}`, input));
  }

  reinvite(id: string): Promise<void> {
    return this.call(this.http.post<void>(`${this.apiUrl}/${id}/invite`, {}));
  }

  private async call<T>(request: Observable<T>): Promise<T> {
    try {
      return await firstValueFrom(request);
    } catch (error) {
      throw new Error(descriviErroreRuoli(error), { cause: error });
    }
  }
}
