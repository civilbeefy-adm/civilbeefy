import { conteggi, filtra } from './personale.filtri';
import { Persona } from './personale.service';

function persona(campi: Partial<Persona>): Persona {
  return {
    id: crypto.randomUUID(),
    kind: 'company',
    firstName: 'Mario',
    lastName: 'Rossi',
    qualification: null,
    companyName: null,
    hourlyCost: 25,
    phone: null,
    email: null,
    active: true,
    siteId: null,
    teamLeader: false,
    teamLeaderId: null,
    userId: null,
    notes: null,
    version: 0,
    ...campi,
  };
}

describe("filtri dell'elenco personale", () => {
  const persone = [
    persona({ lastName: 'Rossi', siteId: 's1', qualification: 'Carpentiere' }),
    persona({ lastName: 'Bianchi' }),
    persona({ lastName: 'Verdi', kind: 'subcontract', companyName: 'Edil Sud', siteId: 's2' }),
    persona({ lastName: 'Neri', active: false }),
  ];

  it('conta i gruppi senza mescolare le persone non attive', () => {
    expect(conteggi(persone)).toEqual({
      tutti: 3,
      company: 2,
      subcontract: 1,
      piecework: 0,
      disponibili: 1,
      inattivi: 1,
    });
  });

  it('cerca per nome, qualifica e ditta', () => {
    const base = { gruppo: '' as const, cantiere: '' };
    expect(filtra(persone, { ...base, ricerca: 'carpent' }).map((p) => p.lastName)).toEqual([
      'Rossi',
    ]);
    expect(filtra(persone, { ...base, ricerca: 'edil' }).map((p) => p.lastName)).toEqual(['Verdi']);
    expect(filtra(persone, { ...base, ricerca: 'mario bianchi' }).map((p) => p.lastName)).toEqual([
      'Bianchi',
    ]);
  });

  it('filtra per cantiere e per persone disponibili', () => {
    expect(
      filtra(persone, { gruppo: '', ricerca: '', cantiere: 's2' }).map((p) => p.lastName),
    ).toEqual(['Verdi']);
    expect(
      filtra(persone, { gruppo: 'disponibili', ricerca: '', cantiere: '' }).map((p) => p.lastName),
    ).toEqual(['Bianchi']);
  });
});
