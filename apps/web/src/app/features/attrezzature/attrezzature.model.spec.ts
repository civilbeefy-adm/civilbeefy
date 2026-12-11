import {
  Attrezzatura,
  NUOVA,
  categorie,
  giorniA,
  libere,
  maturato,
  scadenze,
  testoScadenza,
} from './attrezzature.model';

const oggi = new Date(2026, 11, 10, 9);

function attrezzatura(extra: Partial<Attrezzatura> = {}): Attrezzatura {
  return {
    ...NUOVA,
    id: 'a',
    version: 0,
    assignments: [],
    costsVisible: true,
    ...extra,
  } as Attrezzatura;
}

describe('attrezzature.model', () => {
  it('conta i giorni fino a una data', () => {
    expect(giorniA('2026-12-10', oggi)).toBe(0);
    expect(giorniA('2026-12-15', oggi)).toBe(5);
    expect(giorniA('2026-12-07', oggi)).toBe(-3);
  });

  it('mostra solo le scadenze vicine o passate, la più urgente prima', () => {
    const a = attrezzatura({
      inspectionDue: '2026-12-07',
      insuranceDue: '2027-06-01',
      maintenanceDue: '2026-12-20',
    });
    const s = scadenze(a, oggi);
    expect(s.map((x) => x.cosa)).toEqual(['Revisione', 'Manutenzione']);
    expect(testoScadenza(s[0])).toBe('Revisione scaduta da 3 giorni');
    expect(testoScadenza(s[1])).toBe('Manutenzione tra 10 giorni');
    expect(scadenze({ ...a, soldOn: '2026-12-01' }, oggi)).toEqual([]);
  });

  it('calcola le unità libere del parco', () => {
    const a = attrezzatura({
      quantity: 40,
      assignments: [
        { id: '1', equipmentId: 'a', siteId: 's1', quantity: 25, version: 0 },
        { id: '2', equipmentId: 'a', siteId: 's2', quantity: 10, version: 0 },
      ],
    });
    expect(libere(a)).toBe(5);
  });

  it('calcola il costo maturato di un noleggio al giorno e al mese', () => {
    const giorno = attrezzatura({
      origin: 'rented',
      rentalFrom: '2026-12-01',
      rentalTo: '2026-12-31',
      rentalRate: 100,
      rentalRateUnit: 'day',
    });
    expect(maturato(giorno, oggi)).toBe(1000);
    expect(maturato({ ...giorno, rentalRateUnit: 'month', rentalRate: 300 }, oggi)).toBe(100);
    expect(maturato({ ...giorno, returnedOn: '2026-12-04' }, oggi)).toBe(400);
  });

  it('propone le categorie senza doppioni', () => {
    expect(
      categorie([
        attrezzatura({ category: 'Casseri' }),
        attrezzatura({ category: 'casseri ' }),
        attrezzatura({ category: 'Movimento terra' }),
      ]),
    ).toEqual(['Casseri', 'Movimento terra']);
  });
});
