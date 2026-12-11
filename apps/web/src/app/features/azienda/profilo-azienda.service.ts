import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { API_URL } from '../../core/api/api-url';
import { descriviErroreRuoli } from '../ruoli/ruoli.service';

/** Anagrafica dell'azienda (stessi campi della console di piattaforma). */
export interface AnagraficaAzienda {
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

export interface DatiAzienda {
  /** Ragione sociale: la cambia solo la console. */
  name: string;
  profile: AnagraficaAzienda;
}

/**
 * Dati anagrafici dell'azienda del chiamante (permesso `company:manage`, ruolo Proprietà). Solo online: la
 * modifica va subito al server, che avvisa la console. Non è un'entità sincronizzata, quindi niente outbox
 * (come la gestione utenti).
 */
@Injectable({ providedIn: 'root' })
export class ProfiloAziendaService {
  private readonly http = inject(HttpClient);
  private readonly url = `${inject(API_URL)}/company/profile`;

  async load(): Promise<DatiAzienda> {
    return this.call(this.http.get<DatiAzienda>(this.url));
  }

  async save(profile: AnagraficaAzienda): Promise<DatiAzienda> {
    return this.call(this.http.put<DatiAzienda>(this.url, profile));
  }

  private async call<T>(request: import('rxjs').Observable<T>): Promise<T> {
    try {
      return await firstValueFrom(request);
    } catch (error) {
      throw new Error(descriviErroreRuoli(error), { cause: error });
    }
  }
}
