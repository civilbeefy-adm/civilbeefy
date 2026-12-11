import { describe, expect, it } from 'vitest';
import { datiMancanti, datiNuovoCantiere, prossimoCodice } from './cantieri.completezza';

describe('cantieri.completezza', () => {
  it('apre un cantiere col solo nome (ripulito)', () => {
    const d = datiNuovoCantiere('  Scuola Rossi ', 'C-001');
    expect(d.name).toBe('Scuola Rossi');
    expect(d.code).toBe('C-001');
    expect(d.amount).toBe(0);
  });

  it('propone il codice sopra il più alto, anche con buchi', () => {
    expect(prossimoCodice([])).toBe('C-001');
    expect(prossimoCodice(['C-001', 'C-007', 'A-12'])).toBe('C-008');
  });

  it('elenca i dati mancanti e li toglie man mano che si compilano', () => {
    const vuoto = { client: null, address: ' ', amount: 0, deliveryDate: null, endDate: null };
    expect(datiMancanti(vuoto)).toEqual([
      'committente',
      'indirizzo',
      'importo contrattuale',
      'data di consegna',
      'fine prevista',
    ]);
    expect(
      datiMancanti({
        client: 'Comune',
        address: 'Via Roma 1',
        amount: 1000,
        deliveryDate: '2026-01-10',
        endDate: '2026-06-30',
      }),
    ).toEqual([]);
  });
});
