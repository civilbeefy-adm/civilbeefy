import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpRequest } from '@angular/common/http';
import {
  TestRequest,
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { API_URL } from '../api/api-url';
import { AutenticazioneService } from '../autenticazione/autenticazione.service';
import { ProfiloService } from '../profilo/profilo.service';
import { LOCAL_DB, DbLocale } from '../../db/db-locale';
import { AvvisiService } from '../../shared/avvisi';
import { SincronizzazioneService } from './sincronizzazione.service';

const TENANT = 'tenant-1';

/** IndexedDB in memoria: jsdom non ne ha una; si passa a Dexie in modo esplicito. */
const FAKE_IDB = { indexedDB: new IDBFactory(), IDBKeyRange };
/** Database di test: la base non ha entità di dominio, quindi si aggiungono due tabelle di prova. */
class DbDiProva extends DbLocale {
  constructor(name: string) {
    super(name, FAKE_IDB);
    this.version(2).stores({
      prove: 'id, tenantId, updatedAt',
      prove_secondarie: 'id, tenantId, updatedAt',
    });
  }
}
const nuovoDb = (name = `test-${crypto.randomUUID()}`) => new DbDiProva(name);

describe('SyncService', () => {
  let db: DbDiProva;
  let service: SincronizzazioneService;
  let http: HttpTestingController;
  let rinnovoRiesce: boolean;
  let rinnovi: number;

  beforeEach(() => {
    rinnovoRiesce = true;
    rinnovi = 0;
    db = nuovoDb();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_URL, useValue: '/api' },
        { provide: LOCAL_DB, useValue: db },
        { provide: ProfiloService, useValue: { load: async () => ({ tenant: { id: TENANT } }) } },
        {
          provide: AutenticazioneService,
          useValue: {
            rinnova: async () => {
              rinnovi++;
              return rinnovoRiesce;
            },
          },
        },
      ],
    });
    service = TestBed.inject(SincronizzazioneService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    http.verify();
    await db.delete();
  });

  /** Attende che il servizio emetta la richiesta (le operazioni su IndexedDB sono asincrone). */
  async function ottieni(
    match: string | ((r: HttpRequest<unknown>) => boolean),
  ): Promise<TestRequest> {
    for (let i = 0; i < 200; i++) {
      const found = http.match(match as never);
      if (found.length) return found[0];
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    throw new Error(`Richiesta non emessa: ${typeof match === 'string' ? match : 'funzione'}`);
  }

  const outbox = () => db.outbox.orderBy('createdAt').toArray();
  const righe = () => db.table('prove').toArray();
  const stato = () => db.syncState.toArray();

  it('online segue gli eventi della rete del browser (indicatore 4.7a)', () => {
    // Il ritorno della rete fa partire invio e scaricamento: qui interessa solo il signal, e un invio
    // reale continuerebbe dopo la chiusura del database di prova.
    vi.spyOn(service, 'flush').mockResolvedValue(0);
    vi.spyOn(service, 'pullChanges').mockResolvedValue(0);
    window.dispatchEvent(new Event('offline'));
    expect(service.online()).toBe(false);
    window.dispatchEvent(new Event('online'));
    expect(service.online()).toBe(navigator.onLine);
  });

  it('enqueue registra la modifica nella outbox', async () => {
    const entry = await service.enqueue('prove', 'create', { id: 'c1', name: 'Rossi' });

    expect(await outbox()).toEqual([entry]);
    expect(entry.operation).toBe('create');
    expect(entry.attempts).toBe(0);
    expect(entry.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(service.pending()).toBe(1);
  });

  it("le voci accodate nello stesso millisecondo mantengono l'ordine di accodamento", async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);
    try {
      await Promise.all([
        service.enqueue('prove', 'create', { id: 'c1', name: 'Rossi' }),
        service.enqueue('prove', 'update', { id: 'c1', name: 'Rossi 2' }),
        service.enqueue('prove', 'delete', { id: 'c1' }),
      ]);
    } finally {
      vi.restoreAllMocks();
    }

    expect((await outbox()).map((e) => e.operation)).toEqual(['create', 'update', 'delete']);
  });

  it('flush invia in ordine con PUT idempotente e svuota la outbox', async () => {
    await service.enqueue('prove', 'create', { id: 'c1', name: 'Rossi' });
    await service.enqueue('prove', 'update', { id: 'c1', name: 'Rossi S.p.A.' });

    const done = service.flush();
    const first = await ottieni('/api/prove/c1');
    expect(first.request.method).toBe('PUT');
    expect(first.request.body).toEqual({ name: 'Rossi' });
    first.flush({});
    const second = await ottieni('/api/prove/c1');
    expect(second.request.body).toEqual({ name: 'Rossi S.p.A.' });
    second.flush({});

    expect(await done).toBe(2);
    expect(await outbox()).toEqual([]);
    expect(service.pending()).toBe(0);
  });

  describe('voci annullabili (ritardoMs, voce 4.2)', () => {
    const attendi = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

    it('non partono prima del tempo, trattengono le voci dello stesso record e poi partono da sole', async () => {
      await service.enqueue('prove', 'delete', { id: 'c1' }, { ritardoMs: 150 });
      await service.enqueue('prove', 'update', { id: 'c2', name: 'Bianchi' });
      await service.enqueue('prove', 'create', { id: 'c1', name: 'Rossi' });

      const done = service.flush();
      (await ottieni('/api/prove/c2')).flush({});
      expect(await done).toBe(1);
      expect((await outbox()).map((e) => e.payload)).toEqual([
        { id: 'c1' },
        { id: 'c1', name: 'Rossi' },
      ]);

      const cancellazione = await ottieni(
        (r) => r.method === 'DELETE' && r.url === '/api/prove/c1',
      );
      cancellazione.flush(null);
      (await ottieni((r) => r.method === 'PUT' && r.url === '/api/prove/c1')).flush({});
      await attendi(20);
      expect(await outbox()).toEqual([]);
    });

    it('ritira toglie la voce prima che parta', async () => {
      const voce = await service.enqueue('prove', 'delete', { id: 'c1' }, { ritardoMs: 60 });

      expect(await service.ritira(voce.id)).toBe(true);
      expect(await outbox()).toEqual([]);
      expect(service.pending()).toBe(0);
      await attendi(100);
      http.expectNone('/api/prove/c1');
    });

    it('ritira non può più nulla dopo la scadenza o per una voce normale', async () => {
      const normale = await service.enqueue('prove', 'update', { id: 'c2', name: 'Bianchi' });
      const voce = await service.enqueue('prove', 'delete', { id: 'c1' }, { ritardoMs: 60 });
      const adesso = Date.now();
      vi.spyOn(Date, 'now').mockReturnValue(adesso + 61);
      try {
        expect(await service.ritira(voce.id)).toBe(false);
      } finally {
        vi.restoreAllMocks();
      }
      expect(await service.ritira(normale.id)).toBe(false);
      expect(await outbox()).toHaveLength(2);

      // Allo scadere parte tutto: prima la voce normale, poi la cancellazione.
      (await ottieni('/api/prove/c2')).flush({});
      (await ottieni('/api/prove/c1')).flush(null);
      await attendi(20);
    });
  });

  it('si ferma sugli errori di rete e conserva la voce', async () => {
    await service.enqueue('prove', 'create', { id: 'c1', name: 'Rossi' });
    await service.enqueue('prove', 'create', { id: 'c2', name: 'Bianchi' });

    const done = service.flush();
    (await ottieni('/api/prove/c1')).error(new ProgressEvent('error'));

    expect(await done).toBe(0);
    http.expectNone('/api/prove/c2');
    const rimaste = await outbox();
    expect(rimaste.map((e) => e.attempts)).toEqual([1, 0]);
    expect(rimaste[0].lastError).toBeUndefined();
  });

  it('segna gli errori definitivi e prosegue con le voci successive', async () => {
    await service.enqueue('prove', 'create', { id: 'c1', name: '' });
    await service.enqueue('prove', 'create', { id: 'c2', name: 'Bianchi' });

    const done = service.flush();
    (await ottieni('/api/prove/c1')).flush({}, { status: 400, statusText: 'Bad Request' });
    (await ottieni('/api/prove/c2')).flush({});

    expect(await done).toBe(1);
    const rimaste = await outbox();
    expect(rimaste).toHaveLength(1);
    expect(rimaste[0].lastError).toBe('HTTP 400');
  });

  it('401: rinnova il token e rimanda la stessa modifica', async () => {
    await service.enqueue('prove', 'create', { id: 'c1', name: 'Rossi' });

    const done = service.flush();
    (await ottieni('/api/prove/c1')).flush({}, { status: 401, statusText: 'Unauthorized' });
    (await ottieni('/api/prove/c1')).flush({});

    expect(await done).toBe(1);
    expect(rinnovi).toBe(1);
    expect(await outbox()).toEqual([]);
    expect(service.esitoInvio()).toBeNull();
  });

  it("401 con rinnovo fallito: la voce resta in coda e l'esito parla di sessione scaduta", async () => {
    rinnovoRiesce = false;
    await service.enqueue('prove', 'create', { id: 'c1', name: 'Rossi' });

    const done = service.flush();
    (await ottieni('/api/prove/c1')).flush({}, { status: 401, statusText: 'Unauthorized' });

    expect(await done).toBe(0);
    expect(await outbox()).toHaveLength(1);
    expect(service.pending()).toBe(1);
    expect(service.esitoInvio()).toContain('Sessione scaduta');
  });

  it("un errore definitivo lascia nell'esito il motivo del rifiuto", async () => {
    await service.enqueue('prove', 'create', { id: 'c1', name: '' });

    const done = service.flush();
    (await ottieni('/api/prove/c1')).flush({}, { status: 403, statusText: 'Forbidden' });

    expect(await done).toBe(0);
    expect(service.esitoInvio()).toBe('Modifica rifiutata dal server (prove): HTTP 403');
  });

  it("un invio riuscito azzera l'esito precedente", async () => {
    await service.enqueue('prove', 'create', { id: 'c1', name: 'Rossi' });
    const fallito = service.flush();
    (await ottieni('/api/prove/c1')).error(new ProgressEvent('error'));
    await fallito;
    expect(service.esitoInvio()).toContain('Server non raggiungibile');

    const riuscito = service.flush();
    (await ottieni('/api/prove/c1')).flush({});
    await riuscito;

    expect(service.esitoInvio()).toBeNull();
  });

  it("pendingByEntity restituisce l'ultima operazione in coda per ogni id", async () => {
    await service.enqueue('prove', 'create', { id: 'c1', name: 'Rossi' });
    await service.enqueue('notifications', 'update', { id: 'n1' });
    await service.enqueue('prove', 'delete', { id: 'c1' });

    const pending = await service.pendingByEntity('prove');

    // Solo l'entità chiesta, e per c1 vale la cancellazione accodata per ultima.
    expect([...pending]).toEqual([['c1', 'delete']]);
  });

  it('pullChanges applica le modifiche ricevute e salva il cursore', async () => {
    const done = service.pullChanges();
    (await ottieni((r) => r.url === '/api/sync/changes')).flush({
      cursor: 'cursore-1',
      hasMore: false,
      entities: {
        prove: [
          {
            id: 'c1',
            updatedAt: '2026-01-01T00:00:00Z',
            version: 0,
            deleted: false,
            data: { name: 'Rossi', email: null, version: 0, updatedAt: '2026-01-01T00:00:00Z' },
          },
          { id: 'c2', updatedAt: '2026-01-01T00:00:00Z', version: 1, deleted: true, data: null },
        ],
      },
    });

    expect(await done).toBe(2);
    expect(await righe()).toEqual([
      {
        id: 'c1',
        tenantId: TENANT,
        name: 'Rossi',
        email: null,
        version: 0,
        updatedAt: '2026-01-01T00:00:00Z',
      },
    ]);
    expect(await stato()).toEqual([{ key: 'pull', cursor: 'cursore-1' }]);
  });

  it('pullChanges richiama finché hasMore è vero, passando il cursore ricevuto', async () => {
    const done = service.pullChanges();
    (await ottieni((r) => r.url === '/api/sync/changes' && r.params.get('cursor') === null)).flush({
      cursor: 'cursore-1',
      hasMore: true,
      entities: {
        prove: [
          {
            id: 'c1',
            updatedAt: '',
            version: 0,
            deleted: false,
            data: { name: 'Rossi', email: null },
          },
        ],
      },
    });
    (
      await ottieni((r) => r.url === '/api/sync/changes' && r.params.get('cursor') === 'cursore-1')
    ).flush({
      cursor: 'cursore-2',
      hasMore: false,
      entities: {
        prove: [
          {
            id: 'c2',
            updatedAt: '',
            version: 0,
            deleted: false,
            data: { name: 'Bianchi', email: null },
          },
        ],
      },
    });

    expect(await done).toBe(2);
    expect((await righe()).map((c) => c.id).sort()).toEqual(['c1', 'c2']);
  });

  it('pullChanges non sovrascrive un record con una modifica locale ancora in coda', async () => {
    await service.enqueue('prove', 'update', { id: 'c1', name: 'Modificato in locale' });
    const done = service.pullChanges();
    (await ottieni((r) => r.url === '/api/sync/changes')).flush({
      cursor: 'cursore-1',
      hasMore: false,
      entities: {
        prove: [
          {
            id: 'c1',
            updatedAt: '',
            version: 0,
            deleted: false,
            data: { name: 'Dal server', email: null },
          },
        ],
      },
    });

    expect(await done).toBe(0);
    expect(await righe()).toEqual([]);
  });

  it('pullChanges ignora le entità senza una tabella locale', async () => {
    const done = service.pullChanges();
    (await ottieni((r) => r.url === '/api/sync/changes')).flush({
      cursor: 'cursore-1',
      hasMore: false,
      entities: {
        entita_senza_tabella: [{ id: 'm1', updatedAt: '', version: 0, deleted: false, data: {} }],
      },
    });

    expect(await done).toBe(0);
    expect(await stato()).toEqual([{ key: 'pull', cursor: 'cursore-1' }]);
  });

  it('ciclo offline → online: la modifica resta in coda senza rete e parte al ritorno', async () => {
    await db.table('prove').put({ id: 'c0', tenantId: TENANT, name: 'Vecchio' } as never);
    await service.enqueue('prove', 'create', { id: 'c1', name: 'Creato offline' });
    await service.enqueue('prove', 'delete', { id: 'c0' });

    // Offline: nessuna risposta dal server, tutto resta in coda.
    const offline = service.flush();
    (await ottieni('/api/prove/c1')).error(new ProgressEvent('error'));
    expect(await offline).toBe(0);
    expect(service.pending()).toBe(2);

    // Il database locale sopravvive al riavvio dell'app (nuova connessione, stessi dati).
    const riaperto = nuovoDb(db.name);
    expect(await riaperto.outbox.count()).toBe(2);
    riaperto.close();

    // Online: partono in ordine, la outbox si svuota.
    const online = service.flush();
    (await ottieni('/api/prove/c1')).flush({});
    const cancellazione = await ottieni('/api/prove/c0');
    expect(cancellazione.request.method).toBe('DELETE');
    cancellazione.flush(null, { status: 204, statusText: 'No Content' });
    expect(await online).toBe(2);
    expect(await outbox()).toEqual([]);
    expect(service.pending()).toBe(0);
  });

  it('evento online: prima invia la outbox, poi scarica le modifiche', async () => {
    await service.enqueue('prove', 'update', { id: 'c1', name: 'Locale' });

    window.dispatchEvent(new Event('online'));
    (await ottieni('/api/prove/c1')).flush({});
    // Il pull parte solo dopo l'invio e non trova più c1 in coda: il dato del server si applica.
    (await ottieni((r) => r.url === '/api/sync/changes')).flush({
      cursor: 'k',
      hasMore: false,
      entities: {
        prove: [
          {
            id: 'c1',
            updatedAt: '',
            version: 1,
            deleted: false,
            data: { name: 'Locale', email: null },
          },
        ],
      },
    });

    for (let i = 0; i < 200 && (await righe()).length === 0; i++) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect((await righe()).map((c) => c.id)).toEqual(['c1']);
  });

  it('una cancellazione remota non tocca un record creato offline e non ancora inviato', async () => {
    await db.table('prove').put({ id: 'c1', tenantId: TENANT, name: 'Nuovo' } as never);
    await service.enqueue('prove', 'create', { id: 'c1', name: 'Nuovo' });

    const done = service.pullChanges();
    (await ottieni((r) => r.url === '/api/sync/changes')).flush({
      cursor: 'k',
      hasMore: false,
      entities: { prove: [{ id: 'c1', updatedAt: '', version: 1, deleted: true, data: null }] },
    });

    expect(await done).toBe(0);
    expect(await righe()).toHaveLength(1);
  });

  describe('modifiche da rivedere (409 «già impegnato», voce 1.16m)', () => {
    const PRESO = {
      type: 'urn:civil-beefy:gia-impegnato',
      status: 409,
      detail: '«Escavatore» è già tutta su altri cantieri',
    };

    async function respinta(): Promise<void> {
      await service.enqueue('prove', 'create', { id: 'c1', name: 'Escavatore' });
      const done = service.flush();
      (await ottieni('/api/prove/c1')).flush(PRESO, { status: 409, statusText: 'Conflict' });
      await done;
    }

    it('resta in coda da rivedere, con il motivo e un avviso, e non riparte da sola', async () => {
      const avvisa = vi
        .spyOn(TestBed.inject(AvvisiService), 'avvisa')
        .mockReturnValue(undefined as never);
      await respinta();

      const [entry] = await outbox();
      expect(entry.daRivedere?.motivo).toBe(PRESO.detail);
      expect(service.conflicts()).toBe(1);
      expect(avvisa).toHaveBeenCalledWith(`${PRESO.detail}: la tua modifica è da rivedere`, 'OK');
      expect(await service.daRivedere('prove')).toHaveLength(1);

      await service.flush();
      http.expectNone('/api/prove/c1');
    });

    it('«Rinuncia» la toglie, «Riprova» la rimanda', async () => {
      vi.spyOn(TestBed.inject(AvvisiService), 'avvisa').mockReturnValue(undefined as never);
      await respinta();
      const [entry] = await outbox();

      const done = service.rivedi(entry.id, 'riprova');
      (await ottieni('/api/prove/c1')).flush({ version: 1 });
      await done;
      expect(await outbox()).toHaveLength(0);

      await respinta();
      const [seconda] = await outbox();
      await service.rivedi(seconda.id, 'rinuncia');
      expect(await outbox()).toHaveLength(0);
      expect(service.conflicts()).toBe(0);
    });
  });

  describe('conflitti di versione (If-Match, ADR 0029)', () => {
    const CONFLITTO = {
      type: 'urn:civil-beefy:conflitto-versione',
      status: 409,
      current: { id: 'r1', weather: 'Pioggia', notes: null, version: 5 },
    };

    it('invia la versione di partenza come If-Match e non la mette nel corpo', async () => {
      await service.enqueue(
        'prove-secondarie',
        'update',
        { id: 'r1', weather: 'Vento' },
        { baseVersion: 4 },
      );

      const done = service.flush();
      const req = await ottieni('/api/prove-secondarie/r1');
      expect(req.request.headers.get('If-Match')).toBe('"4"');
      expect(req.request.body).toEqual({ weather: 'Vento' });
      req.flush({ version: 5 });
      await done;
    });

    it('un 409 di conflitto tiene la voce con lo stato del server e blocca solo quel record', async () => {
      await service.enqueue(
        'prove-secondarie',
        'update',
        { id: 'r1', weather: 'Vento' },
        { baseVersion: 4 },
      );
      await service.enqueue(
        'prove-secondarie',
        'update',
        { id: 'r1', weather: 'Nebbia' },
        { baseVersion: 4 },
      );
      await service.enqueue('prove', 'create', { id: 'c1', name: 'Rossi' });

      const done = service.flush();
      (await ottieni('/api/prove-secondarie/r1')).flush(CONFLITTO, {
        status: 409,
        statusText: 'Conflict',
      });
      (await ottieni('/api/prove/c1')).flush({});

      expect(await done).toBe(1);
      const rimaste = await outbox();
      expect(rimaste).toHaveLength(2);
      expect(rimaste[0].conflict?.server['version']).toBe(5);
      expect(rimaste[1].conflict).toBeUndefined(); // seconda modifica sullo stesso record: ferma, non inviata
      expect(service.conflicts()).toBe(1);
      http.expectNone('/api/prove-secondarie/r1');
    });

    it('un 409 che non è di versione resta un errore definitivo, senza conflitto', async () => {
      await service.enqueue(
        'prove-secondarie',
        'update',
        { id: 'r1', weather: 'Vento' },
        { baseVersion: 4 },
      );

      const done = service.flush();
      (await ottieni('/api/prove-secondarie/r1')).flush(
        { type: 'about:blank', status: 409, detail: 'Record non modificabile' },
        { status: 409, statusText: 'Conflict' },
      );
      await done;

      const [entry] = await outbox();
      expect(entry.conflict).toBeUndefined();
      expect(entry.lastError).toBe('HTTP 409');
      expect(service.conflicts()).toBe(0);
    });

    it('«tieni la mia» rimanda la modifica ripartendo dalla versione del server', async () => {
      await service.enqueue(
        'prove-secondarie',
        'update',
        { id: 'r1', weather: 'Vento' },
        { baseVersion: 4 },
      );
      const first = service.flush();
      (await ottieni('/api/prove-secondarie/r1')).flush(CONFLITTO, {
        status: 409,
        statusText: 'Conflict',
      });
      await first;
      const [conflitto] = await outbox();

      await service.risolviConflitto(conflitto.id, 'locale');

      const retry = await ottieni('/api/prove-secondarie/r1');
      expect(retry.request.headers.get('If-Match')).toBe('"5"');
      retry.flush({ version: 6 });
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(await outbox()).toEqual([]);
      expect(service.conflicts()).toBe(0);
    });

    it('«usa quella del server» scarta le modifiche locali del record e ne tiene la copia del server', async () => {
      await db
        .table('prove_secondarie')
        .put({ id: 'r1', tenantId: TENANT, weather: 'Vento', version: 4 } as never);
      await service.enqueue(
        'prove-secondarie',
        'update',
        { id: 'r1', weather: 'Vento' },
        { baseVersion: 4 },
      );
      await service.enqueue(
        'prove-secondarie',
        'update',
        { id: 'r1', weather: 'Nebbia' },
        { baseVersion: 4 },
      );
      const first = service.flush();
      (await ottieni('/api/prove-secondarie/r1')).flush(CONFLITTO, {
        status: 409,
        statusText: 'Conflict',
      });
      await first;
      const [conflitto] = await outbox();

      await service.risolviConflitto(conflitto.id, 'server');

      expect(await outbox()).toEqual([]);
      expect(await db.table('prove_secondarie').get('r1')).toMatchObject({
        weather: 'Pioggia',
        version: 5,
        tenantId: TENANT,
      });
      expect(service.pending()).toBe(0);
      expect(service.conflicts()).toBe(0);
    });

    it('due modifiche offline sullo stesso record: la seconda riparte dalla versione della prima', async () => {
      await db.table('prove_secondarie').put({ id: 'r1', tenantId: TENANT, version: 4 } as never);
      await service.enqueue(
        'prove-secondarie',
        'update',
        { id: 'r1', weather: 'A' },
        { baseVersion: 4 },
      );
      await service.enqueue(
        'prove-secondarie',
        'update',
        { id: 'r1', weather: 'B' },
        { baseVersion: 4 },
      );

      const done = service.flush();
      const first = await ottieni('/api/prove-secondarie/r1');
      expect(first.request.headers.get('If-Match')).toBe('"4"');
      first.flush({ version: 5 });
      const second = await ottieni('/api/prove-secondarie/r1');
      expect(second.request.headers.get('If-Match')).toBe('"5"');
      second.flush({ version: 6 });

      expect(await done).toBe(2);
      expect(await db.table('prove_secondarie').get('r1')).toMatchObject({ version: 6 });
    });
  });
});
