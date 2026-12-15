import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Table } from 'dexie';
import { firstValueFrom } from 'rxjs';
import { API_URL } from '../../core/api/api-url';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { SincronizzazioneService } from '../../core/sincronizzazione/sincronizzazione.service';
import { LOCAL_DB } from '../../db/db-locale';
import { uuidv7 } from '../../shared/uuid';
import { Cisterna, MovimentoGasolio, giacenza } from './gasolio.model';

const CISTERNE = 'fuel-tanks';
const MOVIMENTI = 'fuel-movements';

export type DatiCisterna = Pick<Cisterna, 'siteId' | 'name' | 'capacityLiters' | 'notes'>;
export type DatiMovimento = Omit<MovimentoGasolio, 'id' | 'siteId' | 'version' | 'updatedBy'>;

/**
 * Registro gasolio (voce 1.16d). Letture dal server e, offline, dalla copia locale; scritture solo dalla outbox
 * (`PUT`/`DELETE` idempotenti su `/api/fuel-tanks` e `/api/fuel-movements`). Giacenza e capacità le ricontrolla il
 * server: un movimento offline che le supera viene rifiutato e resta nella coda come «modifica rifiutata dal server».
 */
@Injectable({ providedIn: 'root' })
export class GasolioService {
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_URL);
  private readonly db = inject(LOCAL_DB);
  private readonly sync = inject(SincronizzazioneService);
  private readonly profile = inject(ProfiloService);

  async load(
    siteId: string,
  ): Promise<{ cisterne: Cisterna[]; movimenti: MovimentoGasolio[]; offline: boolean }> {
    const params = new HttpParams().set('siteId', siteId);
    let remote: [Cisterna[], MovimentoGasolio[]];
    try {
      remote = await Promise.all([
        firstValueFrom(this.http.get<Cisterna[]>(`${this.api}/${CISTERNE}`, { params })),
        firstValueFrom(this.http.get<MovimentoGasolio[]>(`${this.api}/${MOVIMENTI}`, { params })),
      ]);
    } catch {
      return { ...(await this.locali(siteId)), offline: true };
    }
    const tenantId = (await this.profile.load())?.tenant?.id ?? '';
    const [inCodaC, inCodaM] = await Promise.all([
      this.sync.pendingByEntity(CISTERNE),
      this.sync.pendingByEntity(MOVIMENTI),
    ]);
    await this.db.transaction('rw', this.db.fuel_tanks, this.db.fuel_movements, async () => {
      await this.allinea(this.db.fuel_tanks, siteId, remote[0], inCodaC, tenantId);
      await this.allinea(this.db.fuel_movements, siteId, remote[1], inCodaM, tenantId);
    });
    return { ...(await this.locali(siteId)), offline: false };
  }

  async salvaCisterna(dati: DatiCisterna, prima?: Cisterna): Promise<void> {
    const id = prima?.id ?? uuidv7();
    await this.db.fuel_tanks.put({ ...prima, ...dati, id, version: prima?.version ?? 0 });
    await this.sync.enqueue(CISTERNE, prima ? 'update' : 'create', { id, ...dati });
    void this.sync.flush();
  }

  async cancellaCisterna(c: Cisterna): Promise<void> {
    await this.db.fuel_tanks.delete(c.id);
    await this.sync.enqueue(CISTERNE, 'delete', { id: c.id });
    void this.sync.flush();
  }

  async salvaMovimento(
    dati: DatiMovimento,
    siteId: string,
    prima?: MovimentoGasolio,
  ): Promise<void> {
    const id = prima?.id ?? uuidv7();
    await this.db.fuel_movements.put({
      ...prima,
      ...dati,
      id,
      siteId,
      version: prima?.version ?? 0,
    });
    await this.sync.enqueue(MOVIMENTI, prima ? 'update' : 'create', { id, ...dati });
    void this.sync.flush();
  }

  async cancellaMovimento(m: MovimentoGasolio): Promise<void> {
    await this.db.fuel_movements.delete(m.id);
    await this.sync.enqueue(MOVIMENTI, 'delete', { id: m.id });
    void this.sync.flush();
  }

  /** Sostituisce la copia locale del cantiere con quella del server, tenendo i record ancora in coda. */
  private async allinea<T extends { id: string; siteId: string }>(
    tabella: Table<T, string>,
    siteId: string,
    righe: readonly { id: string }[],
    inCoda: ReadonlyMap<string, unknown>,
    tenantId: string,
  ): Promise<void> {
    const nuove = righe
      .filter((r) => !inCoda.has(r.id))
      .map((r) => ({ ...r, tenantId }) as unknown as T);
    const tenere = new Set([...inCoda.keys(), ...nuove.map((r) => r.id)]);
    const vecchie = (await tabella.where('siteId').equals(siteId).primaryKeys()).filter(
      (k) => !tenere.has(k),
    );
    await tabella.bulkDelete(vecchie);
    await tabella.bulkPut(nuove);
  }

  /** Copia locale del cantiere; la giacenza si ricalcola dai movimenti, così include quelli ancora in coda. */
  private async locali(
    siteId: string,
  ): Promise<{ cisterne: Cisterna[]; movimenti: MovimentoGasolio[] }> {
    const [c, m] = await Promise.all([
      this.db.fuel_tanks.where('siteId').equals(siteId).toArray(),
      this.db.fuel_movements.where('siteId').equals(siteId).toArray(),
    ]);
    const movimenti = (m as unknown as MovimentoGasolio[]).sort((a, b) =>
      b.movementDate.localeCompare(a.movementDate),
    );
    const cisterne = (c as unknown as Cisterna[])
      .map((x) => ({ ...x, stockLiters: giacenza(x.id, movimenti) }))
      .sort((a, b) => a.name.localeCompare(b.name, 'it'));
    return { cisterne, movimenti };
  }
}
