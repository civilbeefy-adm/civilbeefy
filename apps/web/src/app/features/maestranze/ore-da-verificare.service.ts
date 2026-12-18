import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { API_URL } from '../../core/api/api-url';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { SincronizzazioneService } from '../../core/sincronizzazione/sincronizzazione.service';

/** Intervallo di aggiornamento del pallino, come i contatori delle notifiche. */
const POLL_MS = 60_000;
export const PERMESSO_ORE_DA_VERIFICARE = 'maestranze-subappalto:view';

/** Giorno e cantiere della riga da verificare più vecchia: la dashboard apre lì la pagina (voce 4.8). */
export interface PrimaDaVerificare {
  giorno: string;
  cantiere: string;
}

interface Conteggio {
  count: number;
  firstDate?: string | null;
  firstSiteId?: string | null;
}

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
  readonly prima = signal<PrimaDaVerificare | null>(null);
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

  /** Dopo una conferma o una correzione: prima parte la outbox, poi si rilegge il numero. */
  async aggiornaDopoInvio(): Promise<void> {
    await this.sync.flush();
    await this.aggiorna();
  }

  async aggiorna(): Promise<void> {
    if (!this.profile.hasPermission(PERMESSO_ORE_DA_VERIFICARE)) {
      this.conteggio.set(0);
      this.prima.set(null);
      this.pronto.set(true);
      return;
    }
    try {
      const r = await firstValueFrom(
        this.http.get<Conteggio>(`${this.apiUrl}/work-hours/to-verify/count`),
      );
      this.conteggio.set(r.count);
      this.prima.set(
        r.firstDate && r.firstSiteId ? { giorno: r.firstDate, cantiere: r.firstSiteId } : null,
      );
    } catch {
      // Offline o sessione scaduta: resta l'ultimo valore.
    }
    this.pronto.set(true);
  }
}
