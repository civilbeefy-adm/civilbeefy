import { TestBed } from '@angular/core/testing';
import { HttpClient } from '@angular/common/http';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { throwError } from 'rxjs';
import { vi } from 'vitest';
import { API_URL } from '../../core/api/api-url';
import { AllegatiService } from '../../core/allegati/allegati.service';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { SincronizzazioneService } from '../../core/sincronizzazione/sincronizzazione.service';
import { DbLocale, LOCAL_DB } from '../../db/db-locale';
import { giornoIso } from '../maestranze/ore.service';
import { Gruppo, RapportiniService, idDa } from './rapportini.service';

const SITO = 'sito-1';
const OGGI = giornoIso();
const IERI = giornoIso(OGGI, -1);

const squadra: Gruppo = {
  kind: 'team',
  key: 'capo',
  label: 'Squadra Verdi',
  people: [
    {
      workerId: 'capo',
      name: 'Verdi Ugo',
      qualification: 'Muratore',
      hours: 8,
      cigHours: 1,
      confirmed: false,
    },
  ],
  hours: 8,
  cigHours: 1,
  suggestion: 'Dalle ore di ieri',
};

/** Voce 4.4: senza rete un giorno mai aperto diventa una bozza dalle schede dell'ultimo giorno scaricato. */
describe('RapportiniService, bozza senza rete', () => {
  let db: DbLocale;
  let service: RapportiniService;
  const enqueue = vi.fn(async () => undefined);

  beforeEach(() => {
    enqueue.mockClear();
    db = new DbLocale(`test-${crypto.randomUUID()}`, { indexedDB: new IDBFactory(), IDBKeyRange });
    TestBed.configureTestingModule({
      providers: [
        { provide: LOCAL_DB, useValue: db },
        { provide: API_URL, useValue: '/api' },
        // Modalità aereo: ogni lettura dal server fallisce.
        { provide: HttpClient, useValue: { get: () => throwError(() => new Error('offline')) } },
        { provide: ProfiloService, useValue: { load: async () => ({ tenant: { id: 't' } }) } },
        { provide: AllegatiService, useValue: {} },
        {
          provide: SincronizzazioneService,
          useValue: { enqueue, flush: async () => 0, pendingByEntity: async () => new Map() },
        },
      ],
    });
    service = TestBed.inject(RapportiniService);
  });

  afterEach(async () => {
    await db.delete();
  });

  async function scaricato(giorno: string, sito = SITO): Promise<void> {
    await db.daily_report_views.put({
      key: `day:${sito}:${giorno}`,
      site: { id: sito, code: 'C-01', name: 'Ponte' },
      groups: [squadra],
      unconfirmed: 1,
    });
    const reportId = await idDa(`daily_reports|${sito}|${giorno}`);
    await db.daily_report_works.bulkPut([
      {
        id: `l1-${sito}-${giorno}`,
        reportId,
        groupKind: 'team',
        groupKey: 'capo',
        description: 'Casseri pilastri',
        version: 1,
        tenantId: 't',
      },
      {
        id: `l2-${sito}-${giorno}`,
        reportId,
        groupKind: 'company',
        groupKey: 'Edil Nord',
        description: 'Intonaci',
        version: 1,
        tenantId: 't',
      },
    ]);
  }

  it("copia squadre e ditte dell'ultimo giorno senza ore e propone le lavorazioni, senza scrivere", async () => {
    await scaricato(giornoIso(OGGI, -3));
    await scaricato(IERI);
    await scaricato(IERI, 'altro-sito');

    const { giorno, offline } = await service.giorno(SITO, OGGI);

    expect(offline).toBe(true);
    expect(giorno?.bozza).toEqual({ da: IERI });
    expect(giorno?.report).toBeNull();
    expect(giorno?.works).toEqual([]);
    expect(giorno?.unconfirmed).toBe(0);
    expect(giorno?.groups.map((g) => [g.label, g.hours, g.cigHours, g.suggestion])).toEqual([
      ['Squadra Verdi', 0, 0, 'Casseri pilastri'],
      ['Edil Nord', 0, 0, 'Intonaci'],
    ]);
    expect(giorno?.groups[0].people[0]).toMatchObject({ hours: 0, cigHours: 0, confirmed: true });
    expect(enqueue).not.toHaveBeenCalled();
    expect(await db.daily_reports.count()).toBe(0);
  });

  it('senza un giorno scaricato negli ultimi 7 giorni apre una bozza vuota', async () => {
    await scaricato(giornoIso(OGGI, -8));

    const { giorno } = await service.giorno(SITO, OGGI);

    expect(giorno?.bozza).toEqual({ da: null });
    expect(giorno?.groups).toEqual([]);
  });

  it('un giorno già scaricato non è una bozza e un giorno futuro non si apre', async () => {
    await scaricato(OGGI);
    expect((await service.giorno(SITO, OGGI)).giorno?.bozza).toBeUndefined();
    expect((await service.giorno(SITO, giornoIso(OGGI, 1))).giorno).toBeNull();
  });

  it('la prima scrittura parte senza versione, le successive con la versione locale', async () => {
    const dati = { weather: null, temperature: null, weatherNote: null, notes: 'DL' } as const;
    await service.salvaRapportino(SITO, OGGI, { ...dati, status: 'open' });
    await service.salvaRapportino(SITO, OGGI, { ...dati, status: 'closed' });

    expect(enqueue.mock.calls.map((c) => (c as unknown[])[3])).toEqual([{}, { baseVersion: 0 }]);
    const { giorno } = await service.giorno(SITO, OGGI);
    expect(giorno?.bozza).toEqual({ da: null });
    expect(giorno?.report?.status).toBe('closed');
  });
});
