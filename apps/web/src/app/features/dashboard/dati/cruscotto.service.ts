import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { API_URL } from '../../../core/api/api-url';
import { LOCAL_DB } from '../../../db/db-locale';

/** Esito della lettura di un blocco: il dato, quando è arrivato dal server, e se viene solo dal dispositivo. */
export interface Lettura<T> {
  dati: T;
  aggiornatoAlle: Date;
  offline: boolean;
}

/**
 * Letture dei blocchi della Dashboard (voce 1.8d, `GET /api/dashboard/...`). Ogni risposta si salva in
 * `dashboard_views`: senza rete il blocco mostra l'ultima, con l'ora in cui era arrivata. Nessuna scrittura.
 */
@Injectable({ providedIn: 'root' })
export class CruscottoService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = `${inject(API_URL)}/dashboard`;
  private readonly db = inject(LOCAL_DB);

  /** Letture in corso: due blocchi che chiedono lo stesso endpoint insieme (la coda e un blocco) fanno una chiamata. */
  private readonly inCorso = new Map<string, Promise<Lettura<unknown> | null>>();

  /** `null` se il server non risponde e non c'è una copia locale; un 403 o un 400 si propagano. */
  leggi<T>(percorso: string, params: Record<string, string> = {}): Promise<Lettura<T> | null> {
    const query = new URLSearchParams(params).toString();
    const key = query ? `${percorso}?${query}` : percorso;
    let lettura = this.inCorso.get(key);
    if (!lettura) {
      lettura = this.scarica(percorso, params, key).finally(() => this.inCorso.delete(key));
      this.inCorso.set(key, lettura);
    }
    return lettura as Promise<Lettura<T> | null>;
  }

  private async scarica<T>(
    percorso: string,
    params: Record<string, string>,
    key: string,
  ): Promise<Lettura<T> | null> {
    try {
      const dati = await firstValueFrom(this.http.get<T>(`${this.apiUrl}/${percorso}`, { params }));
      const savedAt = new Date().toISOString();
      await this.db.dashboard_views.put({ key, data: dati, savedAt });
      return { dati, aggiornatoAlle: new Date(savedAt), offline: false };
    } catch (errore) {
      if (errore instanceof HttpErrorResponse && errore.status >= 400 && errore.status < 500) {
        throw errore;
      }
      const copia = await this.db.dashboard_views.get(key);
      return copia
        ? { dati: copia.data as T, aggiornatoAlle: new Date(copia.savedAt), offline: true }
        : null;
    }
  }
}
