import {
  CostoSettimana,
  celleSettimana,
  csvCosto,
  etichettaSettimana,
  giorniDellaSettimana,
} from './costo-settimana.model';

describe('costo della settimana (voce 1.12h)', () => {
  const dati: CostoSettimana = {
    from: '2026-12-14',
    to: '2026-12-20',
    siteId: 's1',
    people: [
      {
        workerId: 'w1',
        kind: 'subcontract',
        firstName: 'Mario',
        lastName: 'Neri',
        qualification: 'Carpentiere',
        companyName: 'Edil "Sud"',
        hourlyCost: 25,
        days: [
          {
            date: '2026-12-15',
            hours: 7.5,
            cigHours: null,
            sheet: 'different',
            confirmed: true,
            cost: 187.5,
          },
        ],
        hours: 7.5,
        cigHours: 0,
        cost: 187.5,
      },
    ],
    totals: {
      hours: 7.5,
      cigHours: 0,
      cost: 187.5,
      same: 0,
      different: 1,
      noSheet: 0,
      withoutCost: 0,
    },
  };

  it('la settimana va da lunedì a domenica', () => {
    const giorni = giorniDellaSettimana('2026-12-17');
    expect(giorni[0]).toBe('2026-12-14');
    expect(giorni[6]).toBe('2026-12-20');
    expect(etichettaSettimana('2026-12-14')).toBe('dal 14 al 20 dicembre 2026');
    expect(etichettaSettimana('2026-12-28')).toBe('dal 28 dicembre al 3 gennaio 2027');
  });

  it('una cella per giorno, vuota dove non ci sono ore', () => {
    const celle = celleSettimana(dati.people[0], giorniDellaSettimana('2026-12-14'));
    expect(celle.length).toBe(7);
    expect(celle[1]?.hours).toBe(7.5);
    expect(celle.filter((c) => c === null).length).toBe(6);
  });

  it('il CSV ha i numeri con la virgola, il testo tra virgolette e la riga del totale', () => {
    const righe = csvCosto(dati, giorniDellaSettimana('2026-12-14')).split('\r\n');
    expect(righe.length).toBe(3);
    expect(righe[1]).toContain('"Edil ""Sud"""');
    expect(righe[1]).toContain(';7,5;');
    expect(righe[1].endsWith(';25;187,5')).toBe(true);
    expect(righe[2].startsWith('"Totale"')).toBe(true);
  });
});
