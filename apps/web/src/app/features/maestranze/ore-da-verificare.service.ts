import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { API_URL } from '../../core/api/api-url';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { SincronizzazioneService } from '../../core/sincronizzazione/sincronizzazione.service';

/** Intervallo di aggiornamento del pallino, come i contatori delle notifiche. */
const POLL_MS = 60_000;
const PERMESSO = 'maestranze-subappalto:view';

/**
 * Pallino sulla voce di menu «Subappalto e cottimo» (voce 1.12f, decisione di Alex del 16/12/2026): quante righe di
 * ore inviate dalle persone aspettano la verifica del capocantiere sui cantieri del suo ambito. Si aggiorna ogni
 * minuto con la pagina visibile, al ritorno della rete e dopo una conferma; senza permesso resta a zero e non chiama
 * il server.
 */
@Injectable({ providedIn: 'root' })
export class OreDaVerificareService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = inject(API_URL);
  private readonly profile = inject(ProfiloService);
  private readonly sync = inject(SincronizzazioneService);

  readonly conteggio = signal(0);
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

  /** Dopo una conferma o una correzione: prima parte la outbox, poi si rilegge il numero. */
  async aggiornaDopoInvio(): Promise<void> {
    await this.sync.flush();
    await this.aggiorna();
  }

  async aggiorna(): Promise<void> {
    if (!this.profile.hasPermission(PERMESSO)) {
      this.conteggio.set(0);
      return;
    }
    try {
      const { count } = await firstValueFrom(
        this.http.get<{ count: number }>(`${this.apiUrl}/work-hours/to-verify/count`),
      );
      this.conteggio.set(count);
    } catch {
      // Offline o sessione scaduta: resta l'ultimo valore.
    }
  }
}
