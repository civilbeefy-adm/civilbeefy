import { TestBed } from '@angular/core/testing';
import { HttpClient } from '@angular/common/http';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { vi } from 'vitest';
import { API_URL } from '../../core/api/api-url';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { SincronizzazioneService } from '../../core/sincronizzazione/sincronizzazione.service';
import { DbLocale, LOCAL_DB } from '../../db/db-locale';
import { OreService, RigaOre, idRiga } from './ore.service';

const SITO = 's1';
const GIORNO = '2026-12-18';

/** Voce 4.5: «Tutti presenti, 8 h» scrive le ore in ritardo e «Annulla» le ritira senza scritture al server. */
describe('OreService.segnaPresenti', () => {
  let db: DbLocale;
  let service: OreService;
  let partite: Set<string>;
  const enqueue = vi.fn(async (_e: string, _o: string, payload: { id: string }, opz: object) => ({
    id: `voce-${payload.id}`,
    opz,
  }));
  const ritira = vi.fn(async (id: string) => !partite.has(id));
  const flush = vi.fn(async () => 0);

  beforeEach(() => {
    partite = new Set();
    enqueue.mockClear();
    ritira.mockClear();
    flush.mockClear();
    db = new DbLocale(`test-${crypto.randomUUID()}`, { indexedDB: new IDBFactory(), IDBKeyRange });
    TestBed.configureTestingModule({
      providers: [
        { provide: LOCAL_DB, useValue: db },
        { provide: API_URL, useValue: '/api' },
        { provide: HttpClient, useValue: {} },
        { provide: ProfiloService, useValue: { load: async () => ({ tenant: { id: 't' } }) } },
        { provide: SincronizzazioneService, useValue: { enqueue, ritira, flush } },
      ],
    });
    service = TestBed.inject(OreService);
  });

  afterEach(async () => {
    await db.delete();
  });

  async function rigaEsistente(workerId: string, workerHours: number): Promise<RigaOre> {
    const riga = {
      id: await idRiga(workerId, SITO, GIORNO),
      workerId,
      siteId: SITO,
      workDate: GIORNO,
      workerHours,
      managerHours: null,
      managerActivity: 'Casseri',
      confirmedAt: null,
      version: 3,
      tenantId: 't',
    } as unknown as RigaOre;
    await db.work_hours.put({ ...riga } as never);
    return riga;
  }

  it('segna le ore del capocantiere con ritardo, senza inviare subito', async () => {
    await rigaEsistente('p1', 6);
    const { righe } = await service.segnaPresenti(['p1', 'p2'], SITO, GIORNO, 8, 12_000);

    expect(righe.map((r) => r.effectiveHours)).toEqual([8, 8]);
    expect(enqueue).toHaveBeenCalledTimes(2);
    const [, op, corpo, opz] = enqueue.mock.calls[0];
    expect(op).toBe('update');
    expect(corpo).toMatchObject({ role: 'manager', managerHours: 8, managerActivity: 'Casseri' });
    expect(opz).toEqual({ ritardoMs: 12_000 });
    expect(flush).not.toHaveBeenCalled();
    expect((await db.work_hours.toArray()).length).toBe(2);
  });

  it('«Annulla» ritira le voci e rimette le copie locali di prima', async () => {
    await rigaEsistente('p1', 6);
    const { annulla } = await service.segnaPresenti(['p1', 'p2'], SITO, GIORNO, 8, 12_000);

    expect(await annulla()).toBe(true);
    expect(ritira).toHaveBeenCalledTimes(2);
    const locali = await db.work_hours.toArray();
    expect(locali.length).toBe(1);
    expect(locali[0]).toMatchObject({ workerId: 'p1', workerHours: 6, managerHours: null });
  });

  it("se una scrittura è già partita lo dice e lascia quella com'è", async () => {
    const { annulla } = await service.segnaPresenti(['p1', 'p2'], SITO, GIORNO, 8, 12_000);
    partite.add(`voce-${await idRiga('p1', SITO, GIORNO)}`);

    expect(await annulla()).toBe(false);
    const locali = await db.work_hours.toArray();
    expect(locali.map((r) => r.workerId)).toEqual(['p1']);
  });

  // Voce 4.5b: il motivo dell'assenza vale solo con 0 ore e non si perde se un'altra pagina riscrive le ore.
  it("segna il motivo dell'assenza con 0 ore e lo manda con la scrittura del capocantiere", async () => {
    const riga = await service.salvaCapocantiere('p1', SITO, GIORNO, {
      managerHours: 0,
      managerActivity: null,
      cigHours: null,
      cigReason: null,
      confirmed: true,
      absenceReason: 'sick',
    });
    expect(riga.absenceReason).toBe('sick');
    expect(enqueue.mock.calls[0][2]).toMatchObject({ role: 'manager', absenceReason: 'sick' });
  });

  it('senza indicazioni tiene il motivo già salvato, con ore maggiori di zero lo toglie', async () => {
    await service.salvaCapocantiere('p1', SITO, GIORNO, {
      managerHours: 0,
      managerActivity: null,
      cigHours: null,
      cigReason: null,
      confirmed: true,
      absenceReason: 'holiday',
    });
    const ancora = await service.salvaCapocantiere('p1', SITO, GIORNO, {
      managerHours: 0,
      managerActivity: null,
      cigHours: null,
      cigReason: null,
      confirmed: true,
    });
    expect(ancora.absenceReason).toBe('holiday');
    const presente = await service.salvaCapocantiere('p1', SITO, GIORNO, {
      managerHours: 8,
      managerActivity: null,
      cigHours: null,
      cigReason: null,
      confirmed: true,
      absenceReason: 'holiday',
    });
    expect(presente.absenceReason).toBeNull();
    expect(enqueue.mock.calls[2][2]).toMatchObject({ absenceReason: null });
  });
});
