import { describe, expect, it } from 'vitest';
import { RigaModulo, applicaLettura, problemaModulo, totale } from './fatture.model';

function riga(p: Partial<RigaModulo>): RigaModulo {
  return {
    id: 'r',
    equipmentId: null,
    mezzoLetto: null,
    kind: 'ordinary',
    description: '',
    taxableAmount: null,
    reportId: null,
    nextMaintenanceDue: null,
    ...p,
  };
}

describe('fatture di manutenzione (1.16e)', () => {
  it('somma gli imponibili senza errori di arrotondamento', () => {
    expect(totale([{ taxableAmount: 0.1 }, { taxableAmount: 0.2 }, { taxableAmount: null }])).toBe(
      0.3,
    );
  });

  it('la lettura riempie i campi vuoti e sostituisce solo le righe vuote', () => {
    let n = 0;
    const esito = applicaLettura(
      {
        supplierName: 'Officina scritta',
        invoiceNumber: '',
        invoiceDate: '',
        righe: [
          riga({ id: 'vuota' }),
          riga({ id: 'piena', equipmentId: 'm1', description: 'Filtri' }),
        ],
      },
      {
        supplierName: 'Officina letta',
        invoiceNumber: 'F-1',
        invoiceDate: '2026-12-10',
        lines: [
          {
            equipmentId: null,
            equipmentText: 'Gru',
            kind: 'repair',
            description: 'Fune',
            taxableAmount: 90,
          },
        ],
      },
      () => `nuova-${++n}`,
    );
    expect(esito.supplierName).toBe('Officina scritta');
    expect(esito.invoiceNumber).toBe('F-1');
    expect(esito.invoiceDate).toBe('2026-12-10');
    expect(esito.righe.map((r) => r.id)).toEqual(['piena', 'nuova-1']);
    expect(esito.righe[1].mezzoLetto).toBe('Gru');
  });

  it('dice cosa manca prima di salvare', () => {
    const base = { supplierName: 'Officina', invoiceDate: '2026-12-10' };
    expect(problemaModulo({ ...base, righe: [] })).toBe('Aggiungi almeno una riga.');
    expect(problemaModulo({ ...base, righe: [riga({ description: 'x' })] })).toBe(
      'Riga 1: scegli il mezzo.',
    );
    expect(problemaModulo({ ...base, righe: [riga({ equipmentId: 'm', description: 'x' })] })).toBe(
      null,
    );
    expect(problemaModulo({ ...base, supplierName: ' ', righe: [] })).toBe('Scrivi il fornitore.');
  });
});
