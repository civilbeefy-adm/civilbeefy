import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { API_URL } from '../../core/api/api-url';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { SincronizzazioneService } from '../../core/sincronizzazione/sincronizzazione.service';
import { LOCAL_DB } from '../../db/db-locale';
import { uuidv7 } from '../../shared/uuid';
import { Baseline, RigaBaseline } from './gantt.controllo';

/**
 * Baseline di un cantiere (voce 1.10d): fotografie del piano. Letture dal server o dalla copia locale; scritture
 * solo dalla outbox (`PUT`/`DELETE /api/site-baselines/{id}`).
 */
@Injectable({ providedIn: 'root' })
export class BaselineService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = `${inject(API_URL)}/site-baselines`;
  private readonly db = inject(LOCAL_DB);
  private readonly sync = inject(SincronizzazioneService);
  private readonly profile = inject(ProfiloService);

  async load(siteId: string): Promise<Baseline[]> {
    const pending = await this.sync.pendingByEntity('site-baselines');
    try {
      const remote = await firstValueFrom(
        this.http.get<Baseline[]>(this.apiUrl, { params: { siteId } }),
      );
      const tenantId = (await this.profile.load())?.tenant?.id ?? '';
      const toPut = remote.filter((b) => !pending.has(b.id)).map((b) => ({ ...b, tenantId }));
      await this.db.transaction('rw', this.db.site_baselines, async () => {
        const keep = new Set([...pending.keys(), ...toPut.map((b) => b.id)]);
        const locali = await this.db.site_baselines.where('siteId').equals(siteId).primaryKeys();
        await this.db.site_baselines.bulkDelete(locali.filter((k) => !keep.has(k)));
        await this.db.site_baselines.bulkPut(toPut);
      });
    } catch {
      // Offline: si usa la copia locale.
    }
    const righe = (await this.db.site_baselines
      .where('siteId')
      .equals(siteId)
      .toArray()) as unknown as Baseline[];
    return righe.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  /** Salva la fotografia attuale del piano con un nome. */
  async create(siteId: string, name: string, tasks: RigaBaseline[]): Promise<Baseline> {
    const baseline: Baseline = {
      id: uuidv7(),
      siteId,
      name: name.trim(),
      tasks,
      createdAt: new Date().toISOString(),
      version: 0,
    };
    await this.db.site_baselines.put({ ...baseline });
    await this.sync.enqueue('site-baselines', 'create', {
      id: baseline.id,
      siteId,
      name: baseline.name,
      tasks,
    });
    void this.sync.flush();
    return baseline;
  }

  async remove(b: Baseline): Promise<void> {
    await this.db.site_baselines.delete(b.id);
    await this.sync.enqueue('site-baselines', 'delete', { id: b.id });
    void this.sync.flush();
  }
}
