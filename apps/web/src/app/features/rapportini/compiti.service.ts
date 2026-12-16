import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { API_URL } from '../../core/api/api-url';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { SincronizzazioneService } from '../../core/sincronizzazione/sincronizzazione.service';
import { LOCAL_DB } from '../../db/db-locale';
import { idDa } from './rapportini.service';

/** Entità delle foto (allegati) della lista da fare. */
export const ENTITA_FOTO_COMPITI = 'todo_tasks';
export const ENTITA_FOTO_ESITI = 'todo_task_outcomes';

export type FaseCompito = 'to_site_manager' | 'assigned';
export type StatoCompito = 'open' | 'done';

export interface Destinatario {
  kind: 'worker' | 'team';
  id: string;
  label: string;
}

export interface EsitoCompito {
  id: string;
  taskId: string;
  workerId: string;
  workerName: string;
  done: boolean;
  note: string | null;
  updatedAt: string;
  version: number;
}

/** Compito come lo restituisce il server (voce 1.13c), con i nomi già risolti. */
export interface Compito {
  id: string;
  siteId: string;
  title: string;
  details: string | null;
  dueDate: string;
  latitude: number | null;
  longitude: number | null;
  assigneeWorkers: string[];
  assigneeTeams: string[];
  assignees: Destinatario[];
  equipmentIds: string[];
  equipment: { id: string; name: string }[];
  stage: FaseCompito;
  status: StatoCompito;
  doneBy: string | null;
  doneAt: string | null;
  forwardedFrom: string | null;
  forwards: number;
  createdBy: string | null;
  createdByName: string | null;
  createdAt: string;
  outcomes: EsitoCompito[];
  version: number;
}

/** Campi che si scrivono (corpo di `PUT /api/todo-tasks/{id}`). */
export type DatiCompito = Pick<
  Compito,
  | 'siteId'
  | 'title'
  | 'details'
  | 'dueDate'
  | 'latitude'
  | 'longitude'
  | 'assigneeWorkers'
  | 'assigneeTeams'
  | 'equipmentIds'
  | 'stage'
  | 'status'
  | 'forwardedFrom'
>;

export interface MioCompito {
  task: Compito;
  canReport: boolean;
}

export interface MieiCompiti {
  workerId: string | null;
  tasks: MioCompito[];
}

const COMPITI = 'todo-tasks';
const ESITI = 'todo-task-outcomes';

/** Link alla mappa del punto (si apre fuori dall'app, solo quando l'utente lo tocca). */
export function linkMappa(c: Pick<Compito, 'latitude' | 'longitude'>): string | null {
  return c.latitude == null || c.longitude == null
    ? null
    : `https://www.openstreetmap.org/?mlat=${c.latitude}&mlon=${c.longitude}#map=19/${c.latitude}/${c.longitude}`;
}

/** Id dell'esito di una persona su un compito: lo stesso su ogni dispositivo. */
export function idEsito(taskId: string, workerId: string): Promise<string> {
  return idDa(`todo_task_outcomes|${taskId}|${workerId}`);
}

/**
 * Lista da fare (voce 1.13c). Letture dal server e, offline, dall'ultima risposta salvata (`todo_task_views`) più le
 * modifiche fatte sul dispositivo (`todo_tasks`, `todo_task_outcomes`); scritture solo dalla outbox.
 */
@Injectable({ providedIn: 'root' })
export class CompitiService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = inject(API_URL);
  private readonly db = inject(LOCAL_DB);
  private readonly sync = inject(SincronizzazioneService);
  private readonly profile = inject(ProfiloService);

  /** Compiti di un cantiere per un giorno (più gli aperti dei giorni prima). */
  async lista(siteId: string, date: string): Promise<{ compiti: Compito[]; offline: boolean }> {
    const chiave = `list:${siteId}:${date}`;
    try {
      await this.sync.flush();
      const remoti = await firstValueFrom(
        this.http.get<Compito[]>(`${this.apiUrl}/todo-tasks`, { params: { siteId, date } }),
      );
      await this.ricorda(chiave, remoti);
      return { compiti: await this.conLocali(remoti, (c) => c.siteId === siteId), offline: false };
    } catch {
      const vista = await this.db.todo_task_views.get(chiave);
      const salvati = (vista?.['tasks'] as Compito[]) ?? [];
      return { compiti: await this.conLocali(salvati, (c) => c.siteId === siteId), offline: true };
    }
  }

  /** I compiti dell'utente (sopra la squadra in «Gestione squadre»). */
  async miei(date: string): Promise<{ miei: MieiCompiti; offline: boolean }> {
    const chiave = `mine:${date}`;
    try {
      await this.sync.flush();
      const m = await firstValueFrom(
        this.http.get<MieiCompiti>(`${this.apiUrl}/todo-tasks/mine`, { params: { date } }),
      );
      await this.db.todo_task_views.put({ key: chiave, mine: m });
      return { miei: await this.conEsitiLocali(m), offline: false };
    } catch {
      const vista = await this.db.todo_task_views.get(chiave);
      const m = (vista?.['mine'] as MieiCompiti) ?? { workerId: null, tasks: [] };
      return { miei: await this.conEsitiLocali(m), offline: true };
    }
  }

  /** Nuovo compito o modifica (anche «Segna come fatto», «Sposta a domani», giro dal Manager). */
  async salva(id: string, dati: DatiCompito, prima?: Compito): Promise<Compito> {
    const c: Compito = {
      assignees: [],
      equipment: [],
      doneBy: null,
      doneAt: null,
      forwards: 0,
      createdBy: null,
      createdByName: null,
      createdAt: new Date().toISOString(),
      outcomes: [],
      version: 0,
      ...prima,
      ...dati,
      id,
      title: dati.title.trim(),
      details: dati.details?.trim() || null,
    };
    await this.db.todo_tasks.put({ ...c, tenantId: await this.tenantId() });
    await this.sync.enqueue(COMPITI, 'update', { id, ...dati, title: c.title, details: c.details });
    void this.sync.flush();
    return c;
  }

  async elimina(c: Compito): Promise<void> {
    await this.db.todo_tasks.put({ ...c, deleted: true, tenantId: await this.tenantId() });
    await this.sync.enqueue(COMPITI, 'delete', { id: c.id });
    void this.sync.flush();
  }

  /** Esito di chi lavora: fatto o non fatto, con una nota. */
  async esito(
    task: Compito,
    workerId: string,
    workerName: string,
    done: boolean,
    note: string | null,
  ): Promise<EsitoCompito> {
    const id = await idEsito(task.id, workerId);
    const e: EsitoCompito = {
      id,
      taskId: task.id,
      workerId,
      workerName,
      done,
      note: note?.trim() || null,
      updatedAt: new Date().toISOString(),
      version: 0,
    };
    await this.db.todo_task_outcomes.put({ ...e, tenantId: await this.tenantId() });
    await this.sync.enqueue(ESITI, 'update', { id, taskId: task.id, done, note: e.note });
    void this.sync.flush();
    return e;
  }

  private async ricorda(chiave: string, compiti: Compito[]): Promise<void> {
    const inCoda = await this.sync.pendingByEntity(COMPITI);
    await this.db.transaction('rw', this.db.todo_tasks, this.db.todo_task_views, async () => {
      // Le copie locali già arrivate al server non servono più: vale la risposta.
      const locali = await this.db.todo_tasks.toCollection().primaryKeys();
      await this.db.todo_tasks.bulkDelete(locali.filter((id) => !inCoda.has(id)));
      await this.db.todo_task_views.put({ key: chiave, tasks: compiti });
    });
  }

  /** La risposta (o la copia salvata) con sopra le modifiche ancora in coda sul dispositivo. */
  private async conLocali(
    base: Compito[],
    delCantiere: (c: Compito) => boolean,
  ): Promise<Compito[]> {
    const locali = (await this.db.todo_tasks.toArray()) as unknown as (Compito & {
      deleted?: boolean;
    })[];
    const perId = new Map(base.map((c) => [c.id, c]));
    for (const l of locali.filter(delCantiere)) {
      if (l.deleted) {
        perId.delete(l.id);
      } else {
        perId.set(l.id, { ...perId.get(l.id), ...l });
      }
    }
    return [...perId.values()];
  }

  private async conEsitiLocali(m: MieiCompiti): Promise<MieiCompiti> {
    const inCoda = await this.sync.pendingByEntity(ESITI);
    const locali = (await this.db.todo_task_outcomes.toArray()) as unknown as EsitoCompito[];
    const attivi = locali.filter((e) => inCoda.has(e.id));
    await this.db.todo_task_outcomes.bulkDelete(
      locali.filter((e) => !inCoda.has(e.id)).map((e) => e.id),
    );
    return {
      ...m,
      tasks: m.tasks.map((t) => {
        const miei = attivi.filter((e) => e.taskId === t.task.id);
        return miei.length
          ? {
              ...t,
              task: {
                ...t.task,
                outcomes: [
                  ...t.task.outcomes.filter((o) => !miei.some((e) => e.id === o.id)),
                  ...miei,
                ],
              },
            }
          : t;
      }),
    };
  }

  private async tenantId(): Promise<string> {
    return (await this.profile.load())?.tenant?.id ?? '';
  }
}
