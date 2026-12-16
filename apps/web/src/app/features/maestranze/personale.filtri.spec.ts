import {
  conteggi,
  conteggiCantiere,
  filtra,
  statoImpegno,
  testoImpegno,
  testoSquadra,
} from './personale.filtri';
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

  it('conta i gruppi senza mescolare le persone non attive', () => {
    expect(conteggi(persone)).toEqual({
      tutti: 3,
      company: 2,
      subcontract: 1,
      piecework: 0,
      disponibili: 1,
      impegnati: 2,
      inattivi: 1,
    });
  });

  it('separa chi è in questo cantiere da chi è in altri cantieri', () => {
    const base = { gruppo: '' as const, ricerca: '', cantiere: 's1' };
    expect(filtra(persone, base).map((p) => p.lastName)).toEqual(['Rossi']);
    expect(filtra(persone, { ...base, dove: 'altri' }).map((p) => p.lastName)).toEqual(['Verdi']);
    expect(filtra(persone, { ...base, cantiere: '', dove: 'altri' })).toHaveLength(3);
    expect(conteggiCantiere(persone, 's1')).toEqual(
      expect.objectContaining({ questo: 1, altri: 1 }),
    );
    expect(filtra(persone, { ...base, dove: 'tutti' })).toHaveLength(3);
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
