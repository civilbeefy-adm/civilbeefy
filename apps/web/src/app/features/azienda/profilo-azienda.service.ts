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

/** I due loghi dell'azienda: nome usato nel percorso dell'API. */
export type TipoLogo = 'vertical' | 'horizontal';

/** Formati e dimensione ammessi per i loghi (gli stessi li controlla il server). */
export const FORMATI_LOGO = ['image/png', 'image/jpeg', 'image/webp'];
export const DIMENSIONE_MASSIMA_LOGO = 2 * 1024 * 1024;

export interface DatiAzienda {
  /** Ragione sociale: la cambia solo la console. */
  name: string;
  profile: AnagraficaAzienda;
  /** URL firmati e temporanei dei loghi (null se il logo non c'è). */
  logos?: Record<TipoLogo, string | null>;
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

  /**
   * Carica un logo: URL firmato dal server, file direttamente sull'archivio S3 (i byte non passano dall'API),
   * poi conferma della chiave. Il logo precedente resta in uso finché la conferma non riesce.
   */
  async uploadLogo(tipo: TipoLogo, file: File): Promise<DatiAzienda> {
    const firmato = await this.call(
      this.http.post<{ key: string; uploadUrl: string }>(`${this.url}/logos/${tipo}/upload-url`, {
        mimeType: file.type,
        sizeBytes: file.size,
      }),
    );
    let response: Response;
    try {
      response = await fetch(firmato.uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': file.type },
        body: file,
      });
    } catch {
      throw new Error('Caricamento del logo non riuscito: controlla la connessione e riprova.');
    }
    if (!response.ok) {
      throw new Error(`Caricamento del logo non riuscito (archivio: HTTP ${response.status}).`);
    }
    return this.call(this.http.put<DatiAzienda>(`${this.url}/logos/${tipo}`, { key: firmato.key }));
  }

  async removeLogo(tipo: TipoLogo): Promise<DatiAzienda> {
    return this.call(this.http.delete<DatiAzienda>(`${this.url}/logos/${tipo}`));
  }

  private async call<T>(request: import('rxjs').Observable<T>): Promise<T> {
    try {
      return await firstValueFrom(request);
    } catch (error) {
      throw new Error(descriviErroreRuoli(error), { cause: error });
    }
  }
}
