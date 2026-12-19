import { Calendario } from '../gantt/gantt.calendario';
import {
  Attrezzatura,
  NUOVA,
  categorie,
  costoNoleggio,
  giorniA,
  libere,
  mezziConOre,
  settimanaDi,
  oreConfermate,
  totaleOre,
  maturato,
  scadenze,
  testoScadenza,
  dividiOre,
  lavorativiDi,
  meseDi,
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

  it('calcola il costo maturato di un noleggio a giorni lavorativi (voce 1.16f)', () => {
    const giorno = attrezzatura({
      origin: 'rented',
      rentalFrom: '2026-12-01',
      rentalTo: '2026-12-31',
      rentalRate: 100,
      rentalRateUnit: 'day',
    });
    // Dall'1 al 10 dicembre 2026: 7 giorni lavorativi (5-6 weekend, 8 Immacolata).
    expect(maturato(giorno, oggi)).toBe(700);
    // Al mese: 7 giorni lavorativi su 21 di dicembre.
    expect(maturato({ ...giorno, rentalRateUnit: 'month', rentalRate: 300 }, oggi)).toBe(100);
    expect(maturato({ ...giorno, returnedOn: '2026-12-04' }, oggi)).toBe(400);
  });

  it('un mese o una settimana interi costano la tariffa piena, con 2 o 8 ore al giorno', () => {
    expect(costoNoleggio(3000, 'month', '2026-12-01', '2026-12-31')).toBeCloseTo(3000, 6);
    expect(costoNoleggio(1000, 'week', '2026-12-07', '2026-12-13')).toBeCloseTo(1000, 6);
    expect(costoNoleggio(1000, 'week', '2026-12-14', '2026-12-16')).toBeCloseTo(600, 6);
    expect(costoNoleggio(100, 'day', '2026-12-19', '2026-12-20')).toBe(0);
  });

  it('usa il calendario del cantiere e conta a giorni di calendario un mese tutto chiuso', () => {
    const conSabato: Calendario = {
      workDays: [1, 2, 3, 4, 5, 6],
      nationalHolidays: true,
      closures: [],
    };
    expect(costoNoleggio(2400, 'month', '2026-12-01', '2026-12-05', conSabato)).toBeCloseTo(500, 6);
    const agostoChiuso: Calendario = {
      workDays: [1, 2, 3, 4, 5],
      nationalHolidays: true,
      closures: [{ from: '2026-08-01', to: '2026-08-31', label: 'Ferie' }],
    };
    expect(costoNoleggio(3100, 'month', '2026-08-01', '2026-08-10', agostoChiuso)).toBeCloseTo(
      1000,
      6,
    );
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

describe('ore delle macchine (1.16c)', () => {
  const sito = 's1';

  it('propone solo i mezzi con scheda presenti sul cantiere, non dismessi', () => {
    const lista = [
      attrezzatura({ id: 'scavo', detailed: true, assignments: [carico('scavo', sito)] }),
      attrezzatura({ id: 'altrove', detailed: true, assignments: [carico('altrove', 's2')] }),
      attrezzatura({ id: 'puntelli', quantity: 40, assignments: [carico('puntelli', sito)] }),
      attrezzatura({ id: 'gru', origin: 'rented', detailed: true, siteId: sito }),
      attrezzatura({
        id: 'resa',
        origin: 'rented',
        detailed: true,
        siteId: sito,
        returnedOn: '2026-12-01',
      }),
    ];
    expect(mezziConOre(lista, sito).map((a) => a.id)).toEqual(['scavo', 'gru']);
  });

  it('la settimana va dal lunedì alla domenica, anche a cavallo del mese', () => {
    expect(settimanaDi('2026-12-31')).toEqual([
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
      '2027-01-03',
    ]);
    expect(settimanaDi('2026-12-14')[0]).toBe('2026-12-14');
    expect(settimanaDi('2026-12-20')[0]).toBe('2026-12-14');
  });

  it('somma le ore ai centesimi', () => {
    expect(totaleOre([{ hours: 7.5 }, { hours: 0.25 }, { hours: 0.1 }])).toBe(7.85);
  });
});

function carico(equipmentId: string, siteId: string) {
  return { id: `${equipmentId}-${siteId}`, equipmentId, siteId, quantity: 1, version: 0 };
}

describe('ore da confermare (1.16g)', () => {
  it('contano solo le ore confermate dal capocantiere', () => {
    expect(oreConfermate({ hours: 6, approvedHours: null })).toBeNull();
    expect(oreConfermate({ hours: 8, approvedHours: 6 })).toBe(6);
    expect(oreConfermate({ hours: 7, approvedHours: 7 })).toBe(7);
  });

  it('una copia locale salvata prima della voce 1.16g vale come confermata', () => {
    expect(oreConfermate({ hours: 5 })).toBe(5);
  });
});

describe('ore a settimana o al mese (1.16l)', () => {
  const settimana = settimanaDi('2026-12-16');

  it('30 ore a settimana sulla gru diventano 6 ore al giorno da lunedì a venerdì', () => {
    const giorni = lavorativiDi(settimana);
    expect(giorni).toEqual(['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18']);
    expect([...dividiOre(30, giorni)!.values()]).toEqual([6, 6, 6, 6, 6]);
  });

  it('i quarti che avanzano vanno ai primi giorni e la somma torna il totale', () => {
    const divise = dividiOre(31, lavorativiDi(settimana))!;
    expect([...divise.values()]).toEqual([6.25, 6.25, 6.25, 6.25, 6]);
    expect([...divise.values()].reduce((a, b) => a + b, 0)).toBe(31);
  });

  it('salta festivi e chiusure del calendario del cantiere', () => {
    // Settimana di Natale 2026: il 25 e il 26 sono festivi (il 26 è sabato).
    const natale = lavorativiDi(settimanaDi('2026-12-23'));
    expect(natale).toEqual(['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24']);
    const cal: Calendario = {
      workDays: [1, 2, 3, 4, 5, 6],
      nationalHolidays: true,
      closures: [{ from: '2026-12-14', to: '2026-12-15', label: 'Maltempo' }],
    };
    expect(lavorativiDi(settimana, cal)).toEqual([
      '2026-12-16',
      '2026-12-17',
      '2026-12-18',
      '2026-12-19',
    ]);
  });

  it('un mese ha tutti i suoi giorni, anche febbraio', () => {
    expect(meseDi('2026-12-16')).toHaveLength(31);
    expect(meseDi('2028-02-03').at(-1)).toBe('2028-02-29');
    expect(lavorativiDi(meseDi('2026-12-01'))).toHaveLength(21);
  });

  it('rifiuta più di 24 ore al giorno o un periodo senza giorni lavorativi; 0 toglie tutto', () => {
    expect(dividiOre(121, lavorativiDi(settimana))).toBeNull();
    expect(dividiOre(8, [])).toBeNull();
    expect(dividiOre(0, lavorativiDi(settimana))!.size).toBe(0);
    expect([...dividiOre(0.5, lavorativiDi(settimana))!.values()]).toEqual([0.25, 0.25]);
  });
});
