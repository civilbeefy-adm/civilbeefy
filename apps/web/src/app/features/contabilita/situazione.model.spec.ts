import {
  DocumentoAttivo,
  accordoDi,
  giorniTra,
  nelFiltro,
  piuGiorni,
  prossimoNumeroDocumento,
  statoIncasso,
  totaliAttiva,
} from './attiva.model';
import {
  FigureSituazione,
  RigaSituazione,
  Situazione,
  andamentoUtile,
  calcolaSituazione,
  codiceRiga,
  codiceVoce,
  importoStima,
} from './situazione.model';

const doc = (campi: Partial<DocumentoAttivo>): DocumentoAttivo => ({
  id: 'x',
  siteId: 's1',
  kind: 'sal',
  number: '1',
  docDate: '2026-10-31',
  amount: 0,
  vatRate: null,
  description: null,
  client: null,
  salId: null,
  dueDate: null,
  collected: false,
  collectedOn: null,
  requestedAmount: null,
  settledReserves: [],
  settledAmount: null,
  version: 0,
  ...campi,
});

describe('contabilità attiva', () => {
  const oggi = '2026-12-11';

  it('distingue da incassare, scaduto e incassato, solo per i documenti incassabili', () => {
    expect(statoIncasso(doc({ dueDate: '2026-12-31' }), oggi)).toBe('da-incassare');
    expect(statoIncasso(doc({ dueDate: '2026-12-01' }), oggi)).toBe('scaduto');
    expect(statoIncasso(doc({ collectedOn: '2026-12-05' }), oggi)).toBe('incassato');
    expect(statoIncasso(doc({ kind: 'reserve' }), oggi)).toBeNull();
    expect(statoIncasso(doc({ kind: 'economy_list' }), oggi)).toBeNull();
    // Le scadute sono anche da incassare.
    expect(nelFiltro(doc({ dueDate: '2026-12-01' }), 'da-incassare', oggi)).toBe(true);
    expect(nelFiltro(doc({ kind: 'reserve' }), 'da-incassare', oggi)).toBe(false);
    expect(nelFiltro(doc({ kind: 'reserve' }), 'tutte', oggi)).toBe(true);
  });

  it('somma liste e SAL nel contabilizzato e tiene fuori le riserve chiuse', () => {
    const docs = [
      doc({ id: 's', amount: 100000, vatRate: 10, dueDate: '2026-12-01' }),
      doc({ id: 'l', kind: 'economy_list', salId: 's', amount: 5000 }),
      doc({ id: 'f', kind: 'invoice', amount: 1000, collectedOn: '2026-12-02' }),
      doc({ id: 'r1', kind: 'reserve', requestedAmount: 30000 }),
      doc({ id: 'r2', kind: 'reserve', requestedAmount: 12000 }),
      doc({ id: 'a', kind: 'settlement', amount: 18000, settledReserves: ['r1'] }),
    ];
    const t = totaliAttiva(docs, oggi);
    expect(t.contabilizzato).toBe(105000);
    expect(t.scaduto).toBe(110000);
    expect(t.daIncassare).toBe(128000);
    expect(t.incassato).toBe(1000);
    expect(t.riserveAperte).toBe(12000);
    expect(accordoDi({ id: 'r1' }, docs)?.id).toBe('a');
  });

  it('propone il numero successivo e calcola le scadenze in giorni', () => {
    const docs = [
      doc({ number: '3' }),
      doc({ number: '12/2026' }),
      doc({ kind: 'invoice', number: '40' }),
    ];
    expect(prossimoNumeroDocumento(docs, 's1', 'sal')).toBe('13');
    expect(prossimoNumeroDocumento(docs, 's2', 'sal')).toBe('1');
    expect(piuGiorni('2026-12-31', 60)).toBe('2027-03-01');
    expect(giorniTra('2026-12-31', '2027-03-01')).toBe(60);
  });
});

const riga = (campi: Partial<RigaSituazione>): RigaSituazione => ({
  id: Math.random().toString(),
  section: 'a2',
  description: 'x',
  amount: 0,
  supplier: null,
  invoiceNumber: null,
  invoiceDate: null,
  costType: null,
  competence: null,
  estimateState: null,
  quantityA: null,
  quantityB: null,
  days: null,
  dailyRate: null,
  note: null,
  ...campi,
});

const figure = (campi: Partial<FigureSituazione> = {}): FigureSituazione => ({
  siteId: 's1',
  asOf: '2026-11-30',
  site: { code: '23-032', name: 'Scuola', client: 'Comune', amount: 1_000_000, overheadPct: 10 },
  a1: 400_000,
  a1Rows: [],
  a4: 18_000,
  a4Rows: [],
  openReservesRequested: 12_000,
  p1: 300_000,
  p1ByCategory: {},
  p1UpToYear: {},
  p1Warnings: [],
  computedAt: '2026-12-11T08:00:00Z',
  ...campi,
});

const base = {
  companySharePct: 100,
  variations: 0,
  advance: 0,
  overheadPeriods: [],
  bidProfit: 50_000,
  rows: [] as RigaSituazione[],
};

describe('situazione del cantiere', () => {
  it('compone ricavi, costi, spese generali e utile nelle due colonne', () => {
    const c = calcolaSituazione(
      {
        ...base,
        rows: [
          riga({ section: 'a2', amount: 100_000 }),
          riga({ section: 'a4', amount: 2_000 }),
          riga({ section: 'p1e1', amount: 40_000 }),
          riga({ section: 'p1e2', quantityA: 2, days: 10, dailyRate: 500 }),
          riga({ section: 'p2', amount: 20_000 }),
        ],
      },
      figure(),
    );
    // Avanzamento: (A1 400.000 + A2 100.000) / quota 1.000.000 = 50 %.
    expect(c.lavoriEseguiti).toBe(500_000);
    expect(c.avanzamento).toBe(0.5);
    expect(c.a4).toBe(20_000);
    expect(c.contabile.totA).toBe(520_000);
    // Contabile: P1 + P2 = 320.000, SG 10 % = 32.000.
    expect(c.contabile.totP).toBe(320_000);
    expect(c.contabile.sg).toBe(32_000);
    expect(c.contabile.utile).toBe(168_000);
    expect(c.contabile.margine).toBe(200_000);
    // Rettificata: −40.000 × 50 % = −20.000; +10.000 × 50 % = +5.000.
    expect(c.rettificaE1).toBe(-20_000);
    expect(c.rettificaE2).toBe(5_000);
    expect(c.rettificata.totP).toBe(305_000);
    expect(c.rettificata.utile).toBe(520_000 - 305_000 - 30_500);
    expect(c.rettificata.utilePct).toBeCloseTo((184_500 / 520_000) * 100, 6);
  });

  it('divide le spese generali per periodo con P1 fino al 31/12 dell’anno di confine', () => {
    const c = calcolaSituazione(
      {
        ...base,
        overheadPeriods: [
          { label: 'Fino al 2025', toYear: 2025, pct: 13 },
          { label: 'Dal 2026', toYear: null, pct: 6.5 },
        ],
        rows: [riga({ section: 'p3', amount: 10_000 })],
      },
      figure({ p1UpToYear: { '2025': 100_000 } }),
    );
    // 100.000 × 13 % + (300.000 − 100.000 + 10.000) × 6,5 % = 13.000 + 13.650.
    expect(c.contabile.sg).toBe(26_650);
    expect(c.contabile.sgPct).toBeCloseTo((26_650 / 310_000) * 100, 6);
  });

  it('calcola le stime, i codici degli allegati e l’andamento dell’utile', () => {
    expect(importoStima({ quantityA: 2, quantityB: 3, days: 4, dailyRate: 10.5, amount: 0 })).toBe(
      252,
    );
    expect(
      importoStima({ quantityA: null, quantityB: null, days: null, dailyRate: null, amount: 7 }),
    ).toBe(7);
    expect(codiceRiga('23-032', 'a2', 0)).toBe('23-032_a2a');
    expect(codiceRiga('23-032', 'p4', 27)).toBe('23-032_p4ab');
    expect(codiceVoce('23-032', 'p1')).toBe('23-032_P1');
    const s = (id: string, asOf: string, status: 'draft' | 'confirmed'): Situazione => ({
      ...base,
      id,
      siteId: 's1',
      asOf,
      itemIds: {},
      status,
      confirmedBy: null,
      confirmedAt: null,
      snapshot: status === 'confirmed' ? figure() : null,
      log: [],
      version: 0,
    });
    const andamento = andamentoUtile([
      s('b', '2026-09-30', 'confirmed'),
      s('a', '2026-06-30', 'confirmed'),
      s('c', '2026-12-31', 'draft'),
    ]);
    expect(andamento.map((x) => x.id)).toEqual(['a', 'b']);
    expect(andamento[0].pct).toBeCloseTo(((418_000 - 330_000) / 418_000) * 100, 6);
  });
});
