import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { API_URL } from '../../core/api/api-url';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { SincronizzazioneService } from '../../core/sincronizzazione/sincronizzazione.service';
import { LOCAL_DB } from '../../db/db-locale';
import { uuidv7 } from '../../shared/uuid';

const MOVIMENTI = 'material-movements';

/** Materiale usato in un cantiere (scarico, voce 1.14c), come lo restituisce `GET /api/material-movements`. */
export interface MaterialeUsato {
  id: string;
  siteId: string;
  materialId: string;
  quantity: number;
  wbsTaskId: string | null;
  movementDate: string;
  note: string | null;
  createdBy: string | null;
  version: number;
}

export type DatiMaterialeUsato = Omit<MaterialeUsato, 'id' | 'version' | 'createdBy'>;

/**
 * Materiale usato (voce 1.14c): l'operaio registra dal telefono quanto ha usato, anche senza rete; la giacenza del
 * cantiere (caricato con i DDT meno usato) la calcola il server. Scritture solo dalla outbox.
 */
@Injectable({ providedIn: 'root' })
export class MaterialeUsatoService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = `${inject(API_URL)}/${MOVIMENTI}`;
  private readonly db = inject(LOCAL_DB);
  private readonly sync = inject(SincronizzazioneService);
  private readonly profile = inject(ProfiloService);

  /** Gli ultimi scarichi: i propri, o tutti quelli dei cantieri visibili per chi controlla i DDT. */
  async load(): Promise<{ righe: MaterialeUsato[]; offline: boolean }> {
    const pending = await this.sync.pendingByEntity(MOVIMENTI);
    let remote: MaterialeUsato[];
    try {
      remote = await firstValueFrom(this.http.get<MaterialeUsato[]>(this.apiUrl));
    } catch {
      return { righe: await this.locali(), offline: true };
    }
    const tenantId = (await this.profile.load())?.tenant?.id ?? '';
    const toPut = remote.filter((r) => !pending.has(r.id)).map((r) => ({ ...r, tenantId }));
    await this.db.transaction('rw', this.db.material_movements, async () => {
      const keep = new Set([...pending.keys(), ...toPut.map((r) => r.id)]);
      const stale = (await this.db.material_movements.toCollection().primaryKeys()).filter(
        (k) => !keep.has(k),
      );
      await this.db.material_movements.bulkDelete(stale);
      await this.db.material_movements.bulkPut(toPut);
    });
    return { righe: await this.locali(), offline: false };
  }

  async registra(dati: DatiMaterialeUsato): Promise<MaterialeUsato> {
    const r: MaterialeUsato = {
      ...dati,
      id: uuidv7(),
      createdBy: this.profile.me()?.userId ?? null,
      version: 0,
    };
    await this.db.material_movements.put({ ...r });
    await this.sync.enqueue(MOVIMENTI, 'create', { id: r.id, ...dati });
    void this.sync.flush();
    return r;
  }

  async salva(r: MaterialeUsato, dati: DatiMaterialeUsato): Promise<void> {
    await this.db.material_movements.update(r.id, { ...dati });
    await this.sync.enqueue(MOVIMENTI, 'update', { id: r.id, ...dati }, { baseVersion: r.version });
    void this.sync.flush();
  }

  async elimina(r: MaterialeUsato): Promise<void> {
    await this.db.material_movements.delete(r.id);
    await this.sync.enqueue(MOVIMENTI, 'delete', { id: r.id });
    void this.sync.flush();
  }

  private async locali(): Promise<MaterialeUsato[]> {
    const righe = (await this.db.material_movements.toArray()) as unknown as MaterialeUsato[];
    return righe.sort(
      (a, b) => b.movementDate.localeCompare(a.movementDate) || b.id.localeCompare(a.id),
    );
  }
}
