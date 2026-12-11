import {
  SalSubappalto,
  daRipartire,
  importoDaTesto,
  importoProposto,
  mese,
  prossimoNumero,
  righeDaModello,
  scaduto,
  statoSal,
} from './contabilita.model';

const sal = (campi: Partial<SalSubappalto>): SalSubappalto => ({
  id: 'x',
  siteId: 's1',
  companyName: 'Edil Rossi srl',
  number: 1,
  salDate: '2026-10-31',
  progressiveAmount: null,
  amount: 0,
  retention: 0,
  description: null,
  supplyAndInstall: false,
  status: 'draft',
  confirmedBy: null,
  confirmedAt: null,
  paidOn: null,
  dueDate: null,
  splits: [],
  deliveryNotes: [],
  log: [],
  version: 0,
  ...campi,
});

describe('importoDaTesto', () => {
  it('legge numeri e operazioni con la virgola italiana', () => {
    expect(importoDaTesto('12500+3200')).toBe(15700);
    expect(importoDaTesto('1.250,50 - 300')).toBe(950.5);
    expect(importoDaTesto('12.500')).toBe(12500);
    expect(importoDaTesto('12.5')).toBe(12.5);
    expect(importoDaTesto('3*450')).toBe(1350);
    expect(importoDaTesto('(100+50)/2')).toBe(75);
    expect(importoDaTesto('-200')).toBe(-200);
    expect(importoDaTesto('€ 1.000,00')).toBe(1000);
  });

  it('rifiuta testo che non è un importo', () => {
    expect(importoDaTesto('')).toBeNull();
    expect(importoDaTesto('abc')).toBeNull();
    expect(importoDaTesto('10/0')).toBeNull();
    expect(importoDaTesto('10+')).toBeNull();
    expect(importoDaTesto('alert(1)')).toBeNull();
  });
});

describe('SAL dei subappaltatori', () => {
  const tutti = [
    sal({ id: 'a', number: 1, progressiveAmount: 10000 }),
    sal({ id: 'b', number: 2, progressiveAmount: 25000 }),
    sal({ id: 'c', number: 1, companyName: 'Altra ditta', progressiveAmount: 99999 }),
  ];

  it('propone il numero successivo della stessa ditta, maiuscole e spazi ignorati', () => {
    expect(prossimoNumero(tutti, 's1', ' edil rossi SRL ')).toBe(3);
    expect(prossimoNumero(tutti, 's1', 'Nuova ditta')).toBe(1);
    expect(prossimoNumero(tutti, 's2', 'Edil Rossi srl')).toBe(1);
  });

  it("propone l'importo come progressivo meno il SAL precedente", () => {
    const nuovo = { id: 'n', siteId: 's1', companyName: 'Edil Rossi srl', number: 3 };
    expect(importoProposto(tutti, nuovo, 40000)).toBe(15000);
    expect(importoProposto(tutti, { ...nuovo, number: 2, id: 'b' }, 25000)).toBe(15000);
    expect(importoProposto(tutti, { ...nuovo, companyName: 'Nuova' }, 5000)).toBe(5000);
  });

  it('calcola la differenza ancora da ripartire', () => {
    expect(daRipartire(1000, [{ amount: 600 }, { amount: null }])).toBe(400);
    expect(daRipartire(1000, [{ amount: 1200 }])).toBe(-200);
  });

  it('riconosce stato e scadenza', () => {
    expect(statoSal(sal({}))).toBe('da-confermare');
    const confermato = sal({ status: 'confirmed', dueDate: '2026-12-01' });
    expect(statoSal(confermato)).toBe('da-pagare');
    expect(scaduto(confermato, '2026-12-11')).toBe(true);
    expect(scaduto({ ...confermato, paidOn: '2026-12-05' }, '2026-12-11')).toBe(false);
  });
});

describe('periodo e modello Excel', () => {
  it("sposta il mese anche a cavallo dell'anno", () => {
    expect(mese('2026-12-11')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(mese('2026-12-11', 1)).toEqual({ from: '2027-01-01', to: '2027-01-31' });
    expect(mese('2026-03-15', -1)).toEqual({ from: '2026-02-01', to: '2026-02-28' });
  });

  it('legge le righe del modello e scarta quelle incomplete con il motivo', () => {
    const righe = righeDaModello([
      ['Data', 'Categoria', 'Descrizione', 'Importo'],
      ['15/11/2026', 'Altri costi diretti', 'Smaltimento', '1.250,50'],
      ['2026-11-30', 'materiali', 'Ferro', '480'],
      ['', 'Altri', 'Senza data', '10'],
      ['01/11/2026', 'Boh', 'Categoria strana', '10'],
      ['', '', '', ''],
    ]);
    expect(righe).toHaveLength(4);
    expect(righe[0].dati).toEqual({
      costDate: '2026-11-15',
      category: 'other',
      description: 'Smaltimento',
      amount: 1250.5,
    });
    expect(righe[1].dati?.category).toBe('materials');
    expect(righe[2].errore).toBe('data mancante o non valida');
    expect(righe[3].errore).toBe('categoria sconosciuta');
  });
});
