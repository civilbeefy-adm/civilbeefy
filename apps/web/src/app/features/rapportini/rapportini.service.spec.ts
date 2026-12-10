import {
  GiornoRapportino,
  Gruppo,
  Lavorazione,
  csvRapportino,
  gruppiConDitteAggiunte,
  idDa,
} from './rapportini.service';

const squadra: Gruppo = {
  kind: 'team',
  key: 'capo',
  label: 'Squadra Verdi (Rossi)',
  people: [
    {
      workerId: 'capo',
      name: 'Verdi Ugo',
      qualification: 'Muratore',
      hours: 8,
      cigHours: 0,
      confirmed: true,
    },
    {
      workerId: 'm',
      name: 'Rossi Mario',
      qualification: null,
      hours: 4,
      cigHours: 4,
      confirmed: false,
    },
  ],
  hours: 12,
  cigHours: 4,
  suggestion: 'Casseri pilastri',
};

function lavoro(kind: Lavorazione['groupKind'], key: string, description: string): Lavorazione {
  return { id: key, reportId: 'r', groupKind: kind, groupKey: key, description, version: 0 };
}

describe('rapportini', () => {
  it('aggiunge le ditte scritte a mano dopo i gruppi dei presenti, senza doppioni', () => {
    const gruppi = gruppiConDitteAggiunte(
      [squadra],
      [lavoro('team', 'capo', 'Casseri'), lavoro('company', 'Edil Nord', 'Intonaci')],
    );
    expect(gruppi.map((g) => g.label)).toEqual(['Squadra Verdi (Rossi)', 'Edil Nord']);
    expect(gruppi[1].people).toEqual([]);
  });

  it('esporta un CSV per Excel con le lavorazioni sulla prima riga del gruppo', () => {
    const giorno: GiornoRapportino = {
      site: { id: 's', code: 'C-01', name: 'Ponte' },
      date: '2026-12-07',
      report: {
        id: 'r',
        siteId: 's',
        reportDate: '2026-12-07',
        weather: 'rain',
        temperature: 7.5,
        weatherNote: null,
        notes: 'Visita DL',
        status: 'open',
        closedBy: null,
        closedAt: null,
        version: 1,
      },
      groups: [squadra],
      works: [],
      unconfirmed: 1,
      dictations: [],
    };
    const csv = csvRapportino(
      giorno,
      [squadra],
      [lavoro('team', 'capo', 'Casseri pilastri')],
    ).split('\r\n');
    expect(csv[2]).toBe('Meteo;"Pioggia";7,5 °C;""');
    expect(csv[5]).toBe('"Squadra Verdi (Rossi)";"Verdi Ugo";"Muratore";8;0;"Casseri pilastri"');
    expect(csv[6]).toBe('"Squadra Verdi (Rossi)";"Rossi Mario";"";4;4;');
    expect(csv.at(-1)).toBe('Note del giorno;"Visita DL"');
  });

  it('lo stesso cantiere e giorno danno sempre lo stesso id', async () => {
    const a = await idDa('daily_reports|s|2026-12-07');
    expect(a).toBe(await idDa('daily_reports|s|2026-12-07'));
    expect(a).not.toBe(await idDa('daily_reports|s|2026-12-08'));
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});
