import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { uuidv7 } from '../../../shared/uuid';
import { API_URL } from '../../../core/api/api-url';
import { SincronizzazioneService } from '../../../core/sincronizzazione/sincronizzazione.service';
import { LOCAL_DB, LayoutDashboard, PreferenzeDashboardLocale } from '../../../db/db-locale';

/** Entità della outbox: `PUT`/`DELETE {api}/dashboard/preferences/{id}` (voce 1.8b). */
export const ENTITA_PREFERENZE = 'dashboard/preferences';

/**
 * Disposizione dei blocchi della Dashboard, per utente e sul server (uguale su PC, telefono e app). Si legge dal
 * server, con la copia in `dashboard_preferences`; si scrive solo dalla outbox. Vince l'ultima modifica.
 */
@Injectable({ providedIn: 'root' })
export class PreferenzeDashboardService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = `${inject(API_URL)}/dashboard/preferences`;
  private readonly db = inject(LOCAL_DB);
  private readonly sync = inject(SincronizzazioneService);

  /** `null`: disposizione predefinita. */
  readonly layout = signal<LayoutDashboard | null>(null);

  async load(): Promise<void> {
    const inCoda = (await this.sync.pendingByEntity(ENTITA_PREFERENZE)).size > 0;
    if (!inCoda) {
      try {
        const remota = await firstValueFrom(
          this.http.get<PreferenzeDashboardLocale | null>(this.apiUrl),
        );
        await this.db.transaction('rw', this.db.dashboard_preferences, async () => {
          await this.db.dashboard_preferences.clear();
          if (remota) {
            await this.db.dashboard_preferences.put({
              id: remota.id,
              layout: remota.layout,
              version: remota.version,
            });
          }
        });
      } catch {
        // Senza rete vale la copia locale.
      }
    }
    this.layout.set((await this.db.dashboard_preferences.toCollection().first())?.layout ?? null);
  }

  async salva(layout: LayoutDashboard): Promise<void> {
    const id = (await this.db.dashboard_preferences.toCollection().first())?.id ?? uuidv7();
    await this.db.dashboard_preferences.put({ id, layout });
    this.layout.set(layout);
    await this.sync.enqueue(ENTITA_PREFERENZE, 'update', { id, layout });
    void this.sync.flush();
  }

  /** «Ripristina»: torna alla disposizione predefinita, cancellando le preferenze anche sul server. */
  async ripristina(): Promise<void> {
    const attuale = await this.db.dashboard_preferences.toCollection().first();
    await this.db.dashboard_preferences.clear();
    this.layout.set(null);
    if (attuale) {
      await this.sync.enqueue(ENTITA_PREFERENZE, 'delete', { id: attuale.id });
      void this.sync.flush();
    }
  }
}
