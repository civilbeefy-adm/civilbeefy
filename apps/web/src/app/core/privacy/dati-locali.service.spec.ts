import { TestBed } from '@angular/core/testing';
import { LOCAL_DB, DbLocale } from '../../db/db-locale';
import { DatiLocaliService, ownerFromAccessToken } from './dati-locali.service';

/** Tabella in memoria con le operazioni usate dal servizio (jsdom non ha IndexedDB). */
type Row = { key?: string; id?: string; value?: string };

function fakeTable<T extends Row = Row>() {
  const rows = new Map<string, T>();
  return {
    rows,
    get: async (key: string) => rows.get(key),
    put: async (row: T) => {
      rows.set((row.key ?? row.id)!, row);
    },
    count: async () => rows.size,
    clear: async () => rows.clear(),
  };
}

function fakeDb() {
  const tables = {
    outbox: fakeTable(),
    prove: fakeTable(),
    attachments: fakeTable(),
    pendingUploads: fakeTable(),
    fileCache: fakeTable(),
    notifications: fakeTable(),
    syncState: fakeTable(),
    meta: fakeTable(),
  };
  return {
    ...tables,
    tables: Object.values(tables),
    transaction: async (_mode: string, _tables: unknown, work: () => Promise<void>) => work(),
  };
}

function token(claims: object): string {
  const encode = (value: object) =>
    btoa(JSON.stringify(value)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  return `${encode({ alg: 'RS256' })}.${encode(claims)}.firma`;
}

describe('LocalDataService', () => {
  let db: ReturnType<typeof fakeDb>;
  let service: DatiLocaliService;

  beforeEach(() => {
    db = fakeDb();
    TestBed.configureTestingModule({
      providers: [{ provide: LOCAL_DB, useValue: db as unknown as DbLocale }],
    });
    service = TestBed.inject(DatiLocaliService);
  });

  it('lo stesso utente ritrova i suoi dati', async () => {
    await db.meta.put({ key: 'owner', value: 't1:mario' });
    await db.prove.put({ id: 'c1' });

    expect(await service.claim('t1:mario')).toBe(false);
    expect(db.prove.rows.size).toBe(1);
  });

  it('un altro utente sullo stesso browser non vede i dati del precedente', async () => {
    await db.meta.put({ key: 'owner', value: 't1:mario' });
    await db.prove.put({ id: 'c1' });
    await db.notifications.put({ id: 'n1' });
    await db.outbox.put({ id: 'o1' });

    expect(await service.claim('t2:anna')).toBe(true);
    expect(db.prove.rows.size).toBe(0);
    expect(db.notifications.rows.size).toBe(0);
    expect(db.outbox.rows.size).toBe(0);
    expect(db.meta.rows.get('owner')).toEqual({ key: 'owner', value: 't2:anna' });
  });

  it("i dati senza proprietario (versioni precedenti) passano all'utente corrente", async () => {
    await db.outbox.put({ id: 'o1' });

    expect(await service.claim('t1:mario')).toBe(false);
    expect(db.outbox.rows.size).toBe(1);
    expect(db.meta.rows.get('owner')?.value).toBe('t1:mario');
  });

  it('clear cancella tutto, proprietario compreso, anche le tabelle aggiunte dopo', async () => {
    await db.meta.put({ key: 'owner', value: 't1:mario' });
    await db.prove.put({ id: 'c1' });
    await db.syncState.put({ key: 'prove' });
    await db.attachments.put({ id: 'a1' });
    await db.pendingUploads.put({ id: 'a2' });
    await db.fileCache.put({ id: 'a1' });

    await service.clear();

    expect(db.prove.rows.size + db.syncState.rows.size + db.meta.rows.size).toBe(0);
    expect(db.attachments.rows.size + db.pendingUploads.rows.size + db.fileCache.rows.size).toBe(0);
  });
});

describe('ownerFromAccessToken', () => {
  it('combina tenant e utente', () => {
    expect(ownerFromAccessToken(token({ sub: 'abc', tenant_id: 't1' }))).toBe('t1:abc');
  });

  it('utente senza azienda', () => {
    expect(ownerFromAccessToken(token({ sub: 'abc' }))).toBe(':abc');
  });

  it('token non valido', () => {
    expect(ownerFromAccessToken('non-un-jwt')).toBeNull();
    expect(ownerFromAccessToken(token({ tenant_id: 't1' }))).toBeNull();
  });
});
