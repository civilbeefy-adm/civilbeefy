import { filtra, nelGruppo, statoImpegno, testoImpegno, testoSquadra } from './personale.filtri';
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
    siteFrom: null,
    siteUntil: null,
    teamLeader: false,
    teamLeaderId: null,
    squadId: null,
    squadName: null,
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

  it('mette le persone non attive solo nel loro gruppo', () => {
    const quante = (g: Parameters<typeof nelGruppo>[1]) =>
      persone.filter((p) => nelGruppo(p, g)).length;
    expect(
      (
        ['', 'company', 'subcontract', 'piecework', 'disponibili', 'impegnati', 'inattivi'] as const
      ).map(quante),
    ).toEqual([3, 2, 1, 0, 1, 2, 1]);
  });

  it('mostra tutto il personale, impegnato su qualunque cantiere o disponibile', () => {
    const base = { gruppo: '' as const, ricerca: '' };
    expect(filtra(persone, base)).toHaveLength(3);
    expect(filtra(persone, { ...base, gruppo: 'disponibili' }).map((p) => p.lastName)).toEqual([
      'Bianchi',
    ]);
  });

  it('cerca per nome, qualifica e ditta', () => {
    const base = { gruppo: '' as const };
    expect(filtra(persone, { ...base, ricerca: 'carpent' }).map((p) => p.lastName)).toEqual([
      'Rossi',
    ]);
    expect(filtra(persone, { ...base, ricerca: 'edil' }).map((p) => p.lastName)).toEqual(['Verdi']);
    expect(filtra(persone, { ...base, ricerca: 'mario bianchi' }).map((p) => p.lastName)).toEqual([
      'Bianchi',
    ]);
  });

  it('filtra le persone disponibili e quelle impegnate', () => {
    expect(filtra(persone, { gruppo: 'disponibili', ricerca: '' }).map((p) => p.lastName)).toEqual([
      'Bianchi',
    ]);
    expect(filtra(persone, { gruppo: 'impegnati', ricerca: '' }).map((p) => p.lastName)).toEqual([
      'Rossi',
      'Verdi',
    ]);
  });
});

describe('impegno sul cantiere', () => {
  const base = persona({ siteId: 's1', siteFrom: '2026-12-01', siteUntil: '2027-03-31' });

  it('distingue libero, in corso, senza fine e scaduto', () => {
    expect(statoImpegno(persona({}), '2026-12-13')).toBe('libero');
    expect(statoImpegno(base, '2026-12-13')).toBe('in-corso');
    expect(statoImpegno({ ...base, siteUntil: null }, '2026-12-13')).toBe('senza-fine');
    expect(statoImpegno(base, '2027-04-01')).toBe('scaduto');
    expect(statoImpegno({ ...base, active: false }, '2026-12-13')).toBe('libero');
  });

  it('scrive il testo con le date in italiano', () => {
    expect(testoImpegno(base, '2026-12-13')).toBe('dal 01/12/2026 · fino al 31/03/2027');
    expect(testoImpegno(base, '2027-04-01')).toContain('scaduto il 31/03/2027');
    expect(testoImpegno({ ...base, siteUntil: null }, '2026-12-13')).toContain('data da definire');
  });
});

describe('squadra della persona', () => {
  it('dice la squadra, anche se è il caposquadra', () => {
    expect(
      testoSquadra({
        kind: 'company',
        squadId: 'q1',
        squadName: 'Squadra Verdi',
        teamLeader: false,
      }),
    ).toBe('Squadra Verdi');
    expect(
      testoSquadra({
        kind: 'company',
        squadId: 'q1',
        squadName: 'Squadra Verdi',
        teamLeader: true,
      }),
    ).toBe('Squadra Verdi · è il caposquadra');
  });

  it('distingue chi della ditta è senza squadra da subappalto e cottimo, che restano fuori', () => {
    expect(
      testoSquadra({ kind: 'company', squadId: null, squadName: null, teamLeader: false }),
    ).toBe('Senza squadra');
    expect(
      testoSquadra({ kind: 'subcontract', squadId: null, squadName: null, teamLeader: false }),
    ).toBe('Fuori squadra (subappalto e cottimo)');
  });

  it("non rivela il nome della squadra di un cantiere fuori dall'ambito, ma dice che è in squadra", () => {
    expect(
      testoSquadra({ kind: 'company', squadId: 'q9', squadName: null, teamLeader: true }),
    ).toBe('Squadra di un altro cantiere');
  });
});
