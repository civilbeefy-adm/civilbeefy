import { NOMINE, nominaDi } from './cantieri.service';

describe('nominaDi', () => {
  it('legge il vecchio formato (stringa) come nome libero', () => {
    expect(nominaDi('Mario Bianchi')).toEqual({ name: 'Mario Bianchi' });
  });

  it("conserva l'utente scelto", () => {
    expect(nominaDi({ name: 'Luca Rossi', user_id: 'u-1' })).toEqual({
      name: 'Luca Rossi',
      user_id: 'u-1',
    });
  });

  it('una nomina assente è vuota', () => {
    expect(nominaDi(undefined)).toEqual({ name: '' });
    expect(nominaDi(null)).toEqual({ name: '' });
  });
});

describe('NOMINE', () => {
  it("tiene solo le tre figure dell'impresa, nell'ordine della scheda", () => {
    expect(NOMINE.map((n) => n.chiave)).toEqual(['responsabile_commessa', 'dt', 'capocantiere']);
    expect(NOMINE.map((n) => n.etichetta)).toEqual([
      'Responsabile di commessa',
      'Direttore di cantiere',
      'Capocantiere',
    ]);
  });
});
