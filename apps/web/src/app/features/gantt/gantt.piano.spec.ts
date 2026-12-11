import {
  chiudeUnCiclo,
  conGruppiCalcolati,
  discendenti,
  padriPossibili,
  spostaRiga,
} from './gantt.piano';
import { Attivita } from './gantt.service';

function att(
  id: string,
  parentId: string | null,
  inizio: string,
  fine: string,
  progress = 0,
  extra: Partial<Attivita> = {},
): Attivita {
  return {
    id,
    siteId: 's',
    parentId,
    name: id,
    startDate: inizio,
    endDate: fine,
    progress,
    milestone: false,
    color: null,
    assignee: null,
    links: [],
    notes: null,
    version: 0,
    sortOrder: 0,
    ...extra,
  };
}

describe('gantt.piano', () => {
  const lista = [
    att('g', null, '2030-01-01', '2030-01-01'),
    att('a', 'g', '2026-01-01', '2026-01-10', 100),
    att('b', 'g', '2026-01-11', '2026-01-30', 0),
    att('m', null, '2026-02-01', '2026-02-01', 0, { milestone: true }),
  ];

  it('calcola date e avanzamento del gruppo dai figli', () => {
    const g = conGruppiCalcolati(lista).find((x) => x.id === 'g')!;
    expect(g.startDate).toBe('2026-01-01');
    expect(g.endDate).toBe('2026-01-30');
    expect(g.progress).toBe(33);
  });

  it('propaga il calcolo ai gruppi annidati', () => {
    const annidata = [
      att('r', null, '2030-01-01', '2030-01-01'),
      att('s', 'r', '2030-01-01', '2030-01-01'),
      att('x', 's', '2026-03-01', '2026-03-10', 50),
      att('y', 'r', '2026-02-01', '2026-02-05', 0),
    ];
    const r = conGruppiCalcolati(annidata).find((a) => a.id === 'r')!;
    expect(r.startDate).toBe('2026-02-01');
    expect(r.endDate).toBe('2026-03-10');
  });

  it('elenca i discendenti e propone solo padri validi', () => {
    expect([...discendenti(lista, 'g')].sort()).toEqual(['a', 'b']);
    const ids = padriPossibili(lista, 'g').map((a) => a.id);
    // Non una milestone, non sé stesso né i propri figli.
    expect(ids).toEqual([]);
    expect(padriPossibili(lista, 'a').map((a) => a.id)).toEqual(['g', 'b']);
  });

  it('riconosce i cicli di dipendenze, anche indiretti', () => {
    const l = [
      att('a', null, '2026-01-01', '2026-01-02'),
      att('b', null, '2026-01-03', '2026-01-04', 0, { links: [{ id: 'a', type: 'FS', lag: 0 }] }),
      att('c', null, '2026-01-05', '2026-01-06', 0, { links: [{ id: 'b', type: 'FS', lag: 0 }] }),
    ];
    expect(chiudeUnCiclo(l, 'a', [{ id: 'c', type: 'FS', lag: 0 }])).toBe(true);
    expect(chiudeUnCiclo(l, 'a', [{ id: 'a', type: 'FS', lag: 0 }])).toBe(true);
    expect(chiudeUnCiclo(l, 'c', [{ id: 'a', type: 'FS', lag: 0 }])).toBe(false);
  });
});

describe('gantt.piano — riordino delle righe', () => {
  const lista = [
    att('a', null, '2026-01-01', '2026-01-02', 0, { sortOrder: 10 }),
    att('b', null, '2026-01-03', '2026-01-04', 0, { sortOrder: 20 }),
    att('c', null, '2026-01-05', '2026-01-06', 0, { sortOrder: 30 }),
    att('m', null, '2026-01-07', '2026-01-07', 0, { sortOrder: 40, milestone: true }),
  ];

  it("mette una riga prima o dopo un'altra e rinumera solo ciò che cambia", () => {
    expect(spostaRiga(lista, 'c', 'a', 'before')).toEqual([
      { id: 'c', parentId: null, sortOrder: 10 },
      { id: 'a', parentId: null, sortOrder: 20 },
      { id: 'b', parentId: null, sortOrder: 30 },
    ]);
    expect(spostaRiga(lista, 'a', 'b', 'after')).toEqual([
      { id: 'b', parentId: null, sortOrder: 10 },
      { id: 'a', parentId: null, sortOrder: 20 },
    ]);
  });

  it("mette una riga dentro a un'altra e rifiuta gli spostamenti non ammessi", () => {
    expect(spostaRiga(lista, 'c', 'a', 'inside')).toEqual([
      { id: 'c', parentId: 'a', sortOrder: 10 },
    ]);
    expect(spostaRiga(lista, 'a', 'm', 'inside')).toBeNull(); // dentro a una milestone
    expect(spostaRiga(lista, 'a', 'a', 'before')).toBeNull();
    const annidata = [...lista, att('f', 'a', '2026-01-01', '2026-01-02', 0, { sortOrder: 10 })];
    expect(spostaRiga(annidata, 'a', 'f', 'inside')).toBeNull(); // dentro a un proprio figlio
  });

  it("un figlio portato accanto a un'altra radice cambia padre", () => {
    const annidata = [...lista, att('f', 'a', '2026-01-01', '2026-01-02', 0, { sortOrder: 10 })];
    const cambi = spostaRiga(annidata, 'f', 'b', 'before')!;
    expect(cambi.find((x) => x.id === 'f')).toEqual({ id: 'f', parentId: null, sortOrder: 20 });
  });
});
