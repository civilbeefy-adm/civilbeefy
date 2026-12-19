import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { DestroyRef, Injectable, Injector, inject, signal } from '@angular/core';
import { Table } from 'dexie';
import { firstValueFrom } from 'rxjs';
import { API_URL } from '../api/api-url';
import { AutenticazioneService } from '../autenticazione/autenticazione.service';
import { ProfiloService } from '../profilo/profilo.service';
import { LOCAL_DB, DbLocale, OutboxEntry, OutboxOperation } from '../../db/db-locale';
import { AvvisiService } from '../../shared/avvisi';
import { uuidv7 } from '../../shared/uuid';

/** Payload di una modifica: contiene sempre l'id (UUID generato dal client) dell'entità. */
export type OutboxPayload = { id: string } & Record<string, unknown>;

/** Una riga cambiata di un'entità, come la restituisce `GET /api/sync/changes` (SyncChangeDto). */
interface SyncChangeApiDto {
  id: string;
  updatedAt: string;
  version: number;
  deleted: boolean;
  data: Record<string, unknown> | null;
}

/** Risposta di `GET /api/sync/changes` (SyncChangesDto): il cursore è unico e opaco. */
interface SyncChangesResponse {
  cursor: string;
  hasMore: boolean;
  entities: Record<string, SyncChangeApiDto[]>;
}

/** Riga locale minima: le tabelle Dexie delle entità sincronizzate hanno sempre un `id` stringa. */
type LocalRow = Record<string, unknown> & { id: string };

/** Chiave in `syncState` del cursore di `pullChanges()` (un solo cursore: il backend copre già tutte le entità). */
const PULL_CURSOR_KEY = 'pull';

/** Intervallo del pull periodico in background. */
const PULL_INTERVAL_MS = 120_000;

/** Tabelle tecniche del database locale: non sono entità sincronizzate. */
const TABELLE_TECNICHE = new Set([
  'outbox',
  'syncState',
  'meta',
  'notifications',
  'pendingUploads',
  'fileCache',
]);

/**
 * Tabella locale di un'entità della outbox, il cui nome è quello dell'URL (`order-lines`), non di
 * `sync/changes` (`order_lines`).
 */
function outboxTable(db: DbLocale, entity: string): Table<LocalRow, string> | null {
  return localTable(db, entity.replace(/-/g, '_'));
}

/**
 * Tabella Dexie di un'entità esposta da `GET /api/sync/changes`. Convenzione: la tabella locale ha
 * lo stesso nome dell'entità del backend (es. `attachments`, `order_lines`), quindi una nuova
 * entità non richiede modifiche qui, solo la sua `version()` in `db-locale.ts`.
 */
function localTable(db: DbLocale, entity: string): Table<LocalRow, string> | null {
  if (TABELLE_TECNICHE.has(entity) || !db.tables.some((t) => t.name === entity)) {
    // Entità del backend senza tabella locale (nessuna UI che la usa): si ignora, senza bloccare le altre.
    return null;
  }
  return db.table(entity) as unknown as Table<LocalRow, string>;
}

/**
 * Sincronizzazione offline.
 *
 * - Le scritture dei componenti passano da `enqueue()` e finiscono nella outbox locale.
 * - `flush()` invia la outbox al server in ordine di creazione:
 *   `create`/`update` → `PUT {api}/{entity}/{id}` (idempotente), `delete` → `DELETE {api}/{entity}/{id}`.
 *   Errori di rete, 5xx, 401, 408 e 429 fermano l'invio (si riprova dopo); gli altri 4xx sono
 *   errori definitivi: la voce resta in coda con `lastError` e l'invio prosegue con le successive.
 *   Un 409 «già impegnato» (voce 1.16m: un altro è arrivato prima sulla stessa risorsa) lascia la voce
 *   «da rivedere»: non riparte da sola, l'utente riceve un avviso e sceglie con `rivedi()`.
 * - `pullChanges()` scarica le modifiche remote da `GET /api/sync/changes`, a partire dal cursore
 *   salvato in `syncState`, e le applica alle tabelle Dexie locali (tombstone → `bulkDelete`, resto
 *   → `bulkPut`). Un id ancora in coda nella outbox non viene toccato: vince la modifica locale non
 *   ancora inviata (stessa idea di `pendingByEntity()`, che i servizi delle entità usano nel caricamento).
 */
@Injectable({ providedIn: 'root' })
export class SincronizzazioneService {
  private readonly db = inject(LOCAL_DB);
  private readonly http = inject(HttpClient);
  private readonly apiUrl = inject(API_URL);
  private readonly profile = inject(ProfiloService);
  private readonly injector = inject(Injector);

  private enqueueTail: Promise<void> = Promise.resolve();
  private flushing: Promise<number> | null = null;
  private pulling: Promise<number> | null = null;
  private pullTimer: ReturnType<typeof setInterval> | null = null;

  /** Voci in attesa di invio. */
  readonly pending = signal(0);
  /**
   * Voci che aspettano la scelta dell'utente: rifiutate perché il record è cambiato (ADR 0029) o perché un altro ha
   * già preso la stessa risorsa («da rivedere», voce 1.16m).
   */
  readonly conflicts = signal(0);
  /**
   * Perché l'ultimo invio non è andato a buon fine (testo per l'utente), oppure `null`: sessione
   * scaduta, server non raggiungibile o modifica rifiutata dal server. Senza questo «1 da
   * sincronizzare» non dice mai cosa lo blocca.
   */
  readonly esitoInvio = signal<string | null>(null);
  /**
   * Il dispositivo ha una rete (`navigator.onLine`). È un'indicazione: `true` non garantisce che il
   * server risponda, ma `false` vuol dire certamente niente invii (indicatore della cornice, voce 4.7a).
   */
  readonly online = signal(typeof navigator === 'undefined' ? true : navigator.onLine);

  constructor() {
    if (typeof window !== 'undefined') {
      // Prima si inviano le modifiche locali, poi si scaricano quelle remote: così il pull non
      // salta più i record appena inviati e vede il loro stato definitivo.
      const onOnline = () => {
        this.online.set(navigator.onLine);
        void this.flush().then(() => this.pullChanges());
      };
      const onOffline = () => this.online.set(false);
      // Nelle WebView di Android e iOS «online» non arriva sempre (o arriva prima che la rete sia
      // usabile): al ritorno in primo piano si riprova comunque.
      const onVisible = () => {
        if (document.visibilityState === 'visible') {
          onOnline();
        }
      };
      window.addEventListener('online', onOnline);
      window.addEventListener('offline', onOffline);
      document.addEventListener('visibilitychange', onVisible);
      inject(DestroyRef).onDestroy(() => {
        window.removeEventListener('online', onOnline);
        window.removeEventListener('offline', onOffline);
        document.removeEventListener('visibilitychange', onVisible);
      });
    }
  }

  /** Registra una modifica locale nella outbox e restituisce la voce creata. */
  async enqueue(
    entity: string,
    operation: OutboxOperation,
    payload: OutboxPayload,
    options: { baseVersion?: number; ritardoMs?: number } = {},
  ): Promise<OutboxEntry> {
    // Accodamenti in serie, con `createdAt` strettamente crescente: l'ordine di invio è quello di
    // `createdAt`, e due voci nello stesso millisecondo (UUID v7 non monotono) si invertirebbero.
    const run = this.enqueueTail.then(async () => {
      const last = await this.db.outbox.orderBy('createdAt').last();
      const at = Math.max(Date.now(), last ? Date.parse(last.createdAt) + 1 : 0);
      const entry: OutboxEntry = {
        id: uuidv7(),
        entity,
        operation,
        payload,
        createdAt: new Date(at).toISOString(),
        attempts: 0,
        ...(options.baseVersion === undefined ? {} : { baseVersion: options.baseVersion }),
        ...(options.ritardoMs
          ? { nonPrimaDi: new Date(Date.now() + options.ritardoMs).toISOString() }
          : {}),
      };
      await this.db.outbox.add(entry);
      return entry;
    });
    this.enqueueTail = run.then(
      () => undefined,
      () => undefined,
    );
    const entry = await run;
    await this.refreshPending();
    if (options.ritardoMs) {
      // Allo scadere si invia; se un invio è già in corso (e ha saltato la voce) si aspetta che finisca.
      setTimeout(
        () => void (this.flushing ?? Promise.resolve()).then(() => this.flush()),
        options.ritardoMs,
      );
    }
    return entry;
  }

  /**
   * Toglie dalla outbox una voce non ancora inviata (l'«Annulla» di una cancellazione accodata con
   * `ritardoMs`). Restituisce `false` se la voce è già partita: a quel punto non si può più ritirare.
   */
  async ritira(entryId: string): Promise<boolean> {
    const entry = await this.db.outbox.get(entryId);
    if (!entry?.nonPrimaDi || Date.parse(entry.nonPrimaDi) <= Date.now()) {
      return false;
    }
    await this.db.outbox.delete(entryId);
    await this.refreshPending();
    return true;
  }

  /** Invia al server le modifiche in outbox. Restituisce le voci inviate con successo. */
  flush(): Promise<number> {
    this.flushing ??= this.doFlush().finally(() => (this.flushing = null));
    return this.flushing;
  }

  /**
   * Modifiche di un'entità ancora in coda: id → operazione accodata per **ultima**.
   * Serve a chi ricarica un elenco dal server per non rimettere in locale un record la cui
   * cancellazione non è ancora stata inviata (e per non buttare un record non ancora creato).
   */
  async pendingByEntity(entity: string): Promise<Map<string, OutboxOperation>> {
    const entries = await this.db.outbox.where('entity').equals(entity).sortBy('createdAt');
    return new Map(entries.map((e) => [(e.payload as OutboxPayload).id, e.operation]));
  }

  /**
   * Scarica le modifiche remote dopo l'ultimo cursore e le applica alle tabelle locali.
   * Richiama l'endpoint finché `hasMore` è vero, salvando il cursore dopo ogni pagina: un errore
   * a metà strada lascia comunque il progresso fatto finora. Restituisce le modifiche applicate.
   */
  pullChanges(): Promise<number> {
    this.pulling ??= this.doPull().finally(() => (this.pulling = null));
    return this.pulling;
  }

  private async doPull(): Promise<number> {
    const tenantId = (await this.profile.load())?.tenant?.id ?? '';
    let cursor = (await this.db.syncState.get(PULL_CURSOR_KEY))?.cursor ?? undefined;
    let applied = 0;
    for (;;) {
      let page: SyncChangesResponse;
      try {
        page = await firstValueFrom(
          this.http.get<SyncChangesResponse>(
            `${this.apiUrl}/sync/changes`,
            cursor ? { params: { cursor } } : {},
          ),
        );
      } catch {
        break; // Offline o server irraggiungibile: si riprova al prossimo pull.
      }
      applied += await this.applyChanges(page.entities, tenantId);
      cursor = page.cursor;
      await this.db.syncState.put({ key: PULL_CURSOR_KEY, cursor });
      if (!page.hasMore) {
        break;
      }
    }
    return applied;
  }

  /** Avvia il pull periodico in background (idempotente). */
  startPullPolling(): void {
    if (this.pullTimer) {
      return;
    }
    void this.flush().then(() => this.pullChanges());
    // Anche l'invio si ritenta a ogni giro: una modifica ferma per un errore momentaneo (rete
    // instabile, token da rinnovare) non resta «da sincronizzare» finché non si ricarica una pagina.
    this.pullTimer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        void this.flush().then(() => this.pullChanges());
      }
    }, PULL_INTERVAL_MS);
  }

  private async applyChanges(
    entities: Record<string, SyncChangeApiDto[]>,
    tenantId: string,
  ): Promise<number> {
    let applied = 0;
    for (const [entity, changes] of Object.entries(entities)) {
      if (changes.length === 0) {
        continue;
      }
      const table = localTable(this.db, entity);
      if (!table) {
        console.warn(
          `pullChanges: nessuna tabella locale per l'entità "${entity}", modifiche ignorate.`,
        );
        continue;
      }
      // Lettura della outbox e scrittura nella stessa transazione: una modifica accodata nel
      // frattempo non può essere sovrascritta da un record remoto.
      applied += await this.db.transaction('rw', table, this.db.outbox, async () => {
        const pending = await this.pendingByEntity(entity);
        const toUpsert: LocalRow[] = [];
        const toDelete: string[] = [];
        for (const change of changes) {
          if (pending.has(change.id)) {
            continue; // Una modifica locale non ancora inviata ha la precedenza.
          }
          if (change.deleted) {
            toDelete.push(change.id);
          } else {
            toUpsert.push({ ...(change.data as Record<string, unknown>), id: change.id, tenantId });
          }
        }
        if (toUpsert.length) await table.bulkPut(toUpsert);
        if (toDelete.length) await table.bulkDelete(toDelete);
        return toUpsert.length + toDelete.length;
      });
    }
    return applied;
  }

  async refreshPending(): Promise<void> {
    this.pending.set(await this.db.outbox.count());
    this.conflicts.set(await this.db.outbox.filter(inAttesaDiScelta).count());
  }

  /** Modifiche in conflitto di versione o da rivedere, in ordine di creazione. */
  conflitti(): Promise<OutboxEntry[]> {
    return this.db.outbox.orderBy('createdAt').filter(inAttesaDiScelta).toArray();
  }

  /** Modifiche di un'entità rifiutate perché un altro è arrivato prima (voce 1.16m). */
  async daRivedere(entity: string): Promise<OutboxEntry[]> {
    return (await this.db.outbox.where('entity').equals(entity).sortBy('createdAt')).filter(
      (e) => !!e.daRivedere,
    );
  }

  /**
   * Decide una modifica «da rivedere» (voce 1.16m): `riprova` la rimanda (la risorsa potrebbe essersi liberata),
   * `rinuncia` la toglie dalla coda insieme alle modifiche successive dello stesso record; la copia locale torna
   * quella del server al prossimo caricamento.
   */
  async rivedi(entryId: string, scelta: 'riprova' | 'rinuncia'): Promise<void> {
    const entry = await this.db.outbox.get(entryId);
    if (!entry?.daRivedere) {
      return;
    }
    if (scelta === 'riprova') {
      await this.db.outbox.update(entryId, { daRivedere: undefined, lastError: undefined });
    } else {
      const id = (entry.payload as OutboxPayload).id;
      const sameRecord = (
        await this.db.outbox.where('entity').equals(entry.entity).toArray()
      ).filter((e) => (e.payload as OutboxPayload).id === id);
      await this.db.outbox.bulkDelete(sameRecord.map((e) => e.id));
    }
    await this.refreshPending();
    if (scelta === 'riprova') {
      await this.flush();
    }
  }

  /**
   * Risolve un conflitto (ADR 0029): `locale` rimanda la modifica ripartendo dalla versione del
   * server, `server` scarta le modifiche locali di quel record e ne tiene la copia del server.
   */
  async risolviConflitto(entryId: string, scelta: 'locale' | 'server'): Promise<void> {
    const entry = await this.db.outbox.get(entryId);
    if (!entry?.conflict) {
      return;
    }
    const server = entry.conflict.server;
    if (scelta === 'locale') {
      await this.db.outbox.update(entryId, {
        baseVersion: Number(server['version']),
        conflict: undefined,
        lastError: undefined,
      });
    } else {
      const id = (entry.payload as OutboxPayload).id;
      const table = outboxTable(this.db, entry.entity);
      const tenantId = (await this.profile.load())?.tenant?.id ?? '';
      const sameRecord = (
        await this.db.outbox.where('entity').equals(entry.entity).toArray()
      ).filter((e) => (e.payload as OutboxPayload).id === id);
      await this.db.outbox.bulkDelete(sameRecord.map((e) => e.id));
      await table?.put({ ...server, id, tenantId });
    }
    await this.refreshPending();
    if (scelta === 'locale') {
      void this.flush();
    }
  }

  private async doFlush(): Promise<number> {
    let sent = 0;
    let rinnovoTentato = false;
    let esito: string | null = null;
    const entries = await this.db.outbox.orderBy('createdAt').toArray();
    // Un record in conflitto blocca le sue modifiche successive: l'utente deve prima scegliere.
    const key = (e: OutboxEntry) => `${e.entity}/${(e.payload as OutboxPayload).id}`;
    const inConflict = new Set(entries.filter(inAttesaDiScelta).map(key));
    const respinte: string[] = [];
    // Una voce ancora annullabile (`nonPrimaDi` futuro) trattiene anche le successive dello stesso record.
    const adesso = Date.now();
    const inAttesa = new Set(
      entries.filter((e) => e.nonPrimaDi && Date.parse(e.nonPrimaDi) > adesso).map(key),
    );
    for (const queued of entries) {
      if (inConflict.has(key(queued)) || inAttesa.has(key(queued))) {
        continue;
      }
      // Riletta: un invio precedente può aver aggiornato la versione di partenza (alignVersions).
      const entry = await this.db.outbox.get(queued.id);
      if (!entry) {
        continue;
      }
      try {
        let response: unknown;
        try {
          response = await this.send(entry);
        } catch (error) {
          // 401: token mancante o scaduto. Si prova a rinnovarlo una volta per invio e si ripete
          // la richiesta; se il rinnovo non riesce l'errore segue la strada di sempre.
          if (!rinnovoTentato && error instanceof HttpErrorResponse && error.status === 401) {
            rinnovoTentato = true;
            if (await this.injector.get(AutenticazioneService).rinnova()) {
              response = await this.send(entry);
            } else {
              throw error;
            }
          } else {
            throw error;
          }
        }
        await this.db.outbox.delete(entry.id);
        await this.alignVersions(entry, response);
        sent++;
      } catch (error) {
        const server = conflictServerState(error);
        if (server) {
          inConflict.add(key(entry));
          await this.db.outbox.update(entry.id, {
            attempts: entry.attempts + 1,
            lastError: 'Il record è stato modificato da un altro utente',
            conflict: { server },
          });
          continue;
        }
        const motivo = giaImpegnato(error);
        if (motivo) {
          inConflict.add(key(entry));
          respinte.push(motivo);
          await this.db.outbox.update(entry.id, {
            attempts: entry.attempts + 1,
            lastError: motivo,
            daRivedere: { motivo },
          });
          continue;
        }
        const retryLater = isTransient(error);
        await this.db.outbox.update(entry.id, {
          attempts: entry.attempts + 1,
          lastError: retryLater ? entry.lastError : describe(error),
        });
        if (retryLater) {
          esito = esitoTransitorio(error);
          break;
        }
        esito ??= `Modifica rifiutata dal server (${entry.entity}): ${describe(error)}`;
      }
    }
    this.esitoInvio.set(esito);
    await this.refreshPending();
    if (respinte.length) {
      // L'avviso arriva a chi ha fatto la modifica, sul suo dispositivo (scelta di Alex del 19/12/2026).
      this.injector
        .get(AvvisiService)
        .avvisa(
          respinte.length === 1
            ? `${respinte[0]}: la tua modifica è da rivedere`
            : `${respinte.length} modifiche da rivedere: un altro è arrivato prima`,
          'OK',
        );
    }
    return sent;
  }

  /**
   * Dopo una scrittura riuscita il server ha una versione nuova: la copia locale e le modifiche
   * ancora in coda sullo stesso record devono ripartire da quella, altrimenti la seconda modifica
   * fatta offline sullo stesso record risulterebbe in conflitto con la prima.
   */
  private async alignVersions(entry: OutboxEntry, response: unknown): Promise<void> {
    const version = (response as { version?: unknown } | null)?.version;
    if (entry.operation === 'delete' || typeof version !== 'number') {
      return;
    }
    const id = (entry.payload as OutboxPayload).id;
    const later = (await this.db.outbox.where('entity').equals(entry.entity).toArray()).filter(
      (e) => e.operation === 'update' && (e.payload as OutboxPayload).id === id,
    );
    for (const e of later) {
      await this.db.outbox.update(e.id, { baseVersion: version });
    }
    await outboxTable(this.db, entry.entity)?.update(id, { version });
  }

  private send(entry: OutboxEntry): Promise<unknown> {
    const { id, ...body } = entry.payload as OutboxPayload;
    const url = `${this.apiUrl}/${entry.entity}/${encodeURIComponent(id)}`;
    if (entry.operation === 'delete') {
      return firstValueFrom(this.http.delete(url));
    }
    const headers: Record<string, string> =
      entry.baseVersion === undefined ? {} : { 'If-Match': `"${entry.baseVersion}"` };
    return firstValueFrom(this.http.put(url, body, { headers }));
  }
}

function inAttesaDiScelta(e: OutboxEntry): boolean {
  return !!e.conflict || !!e.daRivedere;
}

/** Motivo di un 409 «già impegnato» (voce 1.16m), oppure `null` per ogni altro errore. */
function giaImpegnato(error: unknown): string | null {
  if (!(error instanceof HttpErrorResponse) || error.status !== 409) {
    return null;
  }
  const problem = error.error as { type?: string; detail?: string } | null;
  return problem?.type === 'urn:civil-beefy:gia-impegnato'
    ? problem.detail || 'Un altro è arrivato prima'
    : null;
}

/** Stato del server contenuto in un 409 «conflitto di versione», oppure `null` per ogni altro errore. */
function conflictServerState(error: unknown): Record<string, unknown> | null {
  if (!(error instanceof HttpErrorResponse) || error.status !== 409) {
    return null;
  }
  const problem = error.error as { type?: string; current?: Record<string, unknown> } | null;
  return problem?.type === 'urn:civil-beefy:conflitto-versione' && problem.current
    ? problem.current
    : null;
}

function isTransient(error: unknown): boolean {
  if (!(error instanceof HttpErrorResponse)) {
    return true;
  }
  return error.status === 0 || error.status >= 500 || [401, 408, 429].includes(error.status);
}

function esitoTransitorio(error: unknown): string {
  return error instanceof HttpErrorResponse && error.status === 401
    ? 'Sessione scaduta: esci e accedi di nuovo per inviare le modifiche'
    : 'Server non raggiungibile: le modifiche restano in coda e si riprova da soli';
}

function describe(error: unknown): string {
  return error instanceof HttpErrorResponse ? `HTTP ${error.status}` : String(error);
}
