import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { API_URL } from '../../core/api/api-url';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { SincronizzazioneService } from '../../core/sincronizzazione/sincronizzazione.service';

/** Intervallo di aggiornamento, come il numero delle ore da verificare di Maestranze. */
const POLL_MS = 60_000;
export const APPROVA_ORE = 'equipment-hours:approve';
export const GESTISCE_SEGNALAZIONI = 'attrezzature-segnalazioni:edit';

/**
 * Numeri in cerchio rosso sulle voci di menu delle Attrezzature (voce 1.16g, decisione 24 di Alex): ore dei mezzi in
 * attesa di conferma («Ore attrezzature», per chi le conferma) e segnalazioni nuove, non ancora prese in carico
 * («Segnalazioni», per chi le gestisce). Solo due numeri dal server, sui cantieri del proprio ambito; senza permesso restano a zero e
 * non chiamano il server.
 */
@Injectable({ providedIn: 'root' })
export class DaGestireAttrezzatureService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = inject(API_URL);
  private readonly profile = inject(ProfiloService);
  private readonly sync = inject(SincronizzazioneService);

  readonly oreDaConfermare = signal(0);
  readonly segnalazioniAperte = signal(0);
  /** Vero dopo la prima lettura (riuscita o no): prima la dashboard mostra il caricamento, non «niente in sospeso». */
  readonly pronto = signal(false);
  private avviato = false;

  /** Avvia l'aggiornamento periodico (idempotente). */
  avvia(): void {
    if (this.avviato) {
      return;
    }
    this.avviato = true;
    void this.profile.load().then(() => this.aggiorna());
    setInterval(() => {
      if (document.visibilityState === 'visible') {
        void this.aggiorna();
      }
    }, POLL_MS);
    window.addEventListener('online', () => void this.aggiorna());
  }

  /** Dopo una conferma o una presa in carico: prima parte la outbox, poi si rileggono i numeri. */
  async aggiornaDopoInvio(): Promise<void> {
    await this.sync.flush().catch(() => 0);
    await this.aggiorna();
  }

  async aggiorna(): Promise<void> {
    await Promise.all([
      this.leggi(APPROVA_ORE, 'equipment-hours/to-approve/count', this.oreDaConfermare),
      this.leggi(GESTISCE_SEGNALAZIONI, 'equipment-reports/open/count', this.segnalazioniAperte),
    ]);
    this.pronto.set(true);
  }

  private async leggi(
    permesso: string,
    percorso: string,
    destinazione: ReturnType<typeof signal<number>>,
  ): Promise<void> {
    if (!this.profile.hasPermission(permesso)) {
      destinazione.set(0);
      return;
    }
    try {
      const { count } = await firstValueFrom(
        this.http.get<{ count: number }>(`${this.apiUrl}/${percorso}`),
      );
      destinazione.set(count);
    } catch {
      // Offline o sessione scaduta: resta l'ultimo valore.
    }
  }
}
