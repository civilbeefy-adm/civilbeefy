import { HttpErrorResponse } from '@angular/common/http';
import { inject, signal } from '@angular/core';
import { CruscottoService } from './cruscotto.service';

export type StatoLettura = 'caricamento' | 'pronto' | 'vuoto-offline' | 'errore';

/**
 * Stato di un blocco che legge un endpoint della Dashboard: dato, caricamento, errore e «aggiornato alle» quando il
 * dato viene dalla copia sul dispositivo. Si crea nel costruttore del blocco (usa `inject`).
 */
export function lettura<T>(percorso: string) {
  const servizio = inject(CruscottoService);
  const dati = signal<T | null>(null);
  const stato = signal<StatoLettura>('caricamento');
  const aggiornatoAlle = signal<Date | null>(null);
  const offline = signal(false);

  async function carica(params: Record<string, string> = {}): Promise<void> {
    stato.set(dati() === null ? 'caricamento' : stato());
    try {
      const esito = await servizio.leggi<T>(percorso, params);
      if (!esito) {
        stato.set('vuoto-offline');
        return;
      }
      dati.set(esito.dati);
      aggiornatoAlle.set(esito.aggiornatoAlle);
      offline.set(esito.offline);
      stato.set('pronto');
    } catch (e) {
      stato.set(e instanceof HttpErrorResponse && e.status === 400 ? 'pronto' : 'errore');
    }
  }

  return { dati, stato, aggiornatoAlle, offline, carica };
}
