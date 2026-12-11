import { describe, expect, it } from 'vitest';
import { CALENDARIO_PREDEFINITO } from './gantt.calendario';
import {
  Baseline,
  confrontaConBaseline,
  etichettaScostamento,
  fotografia,
  pdfDaJpeg,
  righeWbs,
  rimosseDallaBaseline,
} from './gantt.controllo';
import { Attivita } from './gantt.service';

function att(
  id: string,
  parentId: string | null,
  inizio: string,
  fine: string,
  extra: Partial<Attivita> = {},
): Attivita {
  return {
    id,
    siteId: 's',
    parentId,
    name: id,
    startDate: inizio,
    endDate: fine,
    progress: 0,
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

describe('gantt.controllo — WBS', () => {
  const lista = [
    att('b', null, '2026-03-02', '2026-03-06', { sortOrder: 20 }),
    att('a', null, '2026-03-02', '2026-03-13', { sortOrder: 10 }),
    att('a2', 'a', '2026-03-09', '2026-03-13', { sortOrder: 20 }),
    att('a1', 'a', '2026-03-02', '2026-03-06', { sortOrder: 10 }),
    att('m', 'a', '2026-03-13', '2026-03-13', { sortOrder: 30, milestone: true }),
  ];

  it('numera in ordine di albero con codici gerarchici', () => {
    const righe = righeWbs(lista, CALENDARIO_PREDEFINITO);
    expect(righe.map((r) => `${r.codice}:${r.attivita.id}`)).toEqual([
      '1:a',
      '1.1:a1',
      '1.2:a2',
      '1.3:m',
      '2:b',
    ]);
    expect(righe.map((r) => r.livello)).toEqual([0, 1, 1, 1, 0]);
    expect(righe[0].eGruppo).toBe(true);
    expect(righe[4].eGruppo).toBe(false);
  });

  it('conta i giorni lavorativi e zero per una milestone', () => {
    const righe = righeWbs(lista, CALENDARIO_PREDEFINITO);
    expect(righe.find((r) => r.attivita.id === 'a1')!.giorniLavorativi).toBe(5);
    expect(righe.find((r) => r.attivita.id === 'm')!.giorniLavorativi).toBe(0);
  });
});

describe('gantt.controllo — baseline', () => {
  const lista = [
    att('a', null, '2026-03-02', '2026-03-06'),
    att('b', null, '2026-03-09', '2026-03-13'),
    att('n', null, '2026-03-16', '2026-03-17'),
  ];
  const baseline: Baseline = {
    id: 'x',
    siteId: 's',
    name: 'Offerta',
    createdAt: '',
    version: 0,
    tasks: [
      { id: 'a', name: 'a', startDate: '2026-03-02', endDate: '2026-03-06' },
      { id: 'b', name: 'b', startDate: '2026-03-02', endDate: '2026-03-11' },
      { id: 'gone', name: 'gone', startDate: '2026-03-02', endDate: '2026-03-03' },
    ],
  };

  it('classifica ritardo, anticipo, in linea e nuove', () => {
    const c = confrontaConBaseline(lista, baseline);
    expect(c.get('a')).toEqual({ inizio: 0, fine: 0, stato: 'in-linea' });
    expect(c.get('b')).toEqual({ inizio: 7, fine: 2, stato: 'in-ritardo' });
    expect(c.get('n')!.stato).toBe('nuova');
    const anticipo = confrontaConBaseline([att('a', null, '2026-03-02', '2026-03-04')], baseline);
    expect(anticipo.get('a')).toEqual({ inizio: 0, fine: -2, stato: 'in-anticipo' });
  });

  it('segnala le attività sparite e fotografa il piano', () => {
    expect(rimosseDallaBaseline(lista, baseline).map((r) => r.id)).toEqual(['gone']);
    expect(fotografia(lista)[0]).toEqual({
      id: 'a',
      name: 'a',
      startDate: '2026-03-02',
      endDate: '2026-03-06',
    });
  });

  it('formatta gli scostamenti', () => {
    expect(etichettaScostamento(0)).toBe('in linea');
    expect(etichettaScostamento(3)).toBe('+3 g');
    expect(etichettaScostamento(-2)).toBe('−2 g');
  });
});

describe('gantt.controllo — PDF', () => {
  it("produce un PDF a una pagina con l'immagine e una tabella xref coerente", () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    const pdf = pdfDaJpeg(jpeg, 800, 400);
    const testo = new TextDecoder('latin1').decode(pdf);
    expect(testo.startsWith('%PDF-1.4')).toBe(true);
    expect(testo).toContain('/MediaBox [0 0 600 300]');
    expect(testo).toContain('/Filter /DCTDecode /Length 4');
    expect(testo.trimEnd().endsWith('%%EOF')).toBe(true);
    const inizioXref = Number(/startxref\n(\d+)/.exec(testo)![1]);
    expect(testo.slice(inizioXref, inizioXref + 4)).toBe('xref');
    const offset3 = Number(/xref\n0 6\n.*\n.*\n.*\n(\d{10})/.exec(testo)![1]);
    expect(testo.slice(offset3, offset3 + 7)).toBe('3 0 obj');
  });
});
