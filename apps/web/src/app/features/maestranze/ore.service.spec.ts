import {
  RigaOre,
  VistaOre,
  cigDiversa,
  cigEffettiva,
  csvOre,
  daVerificare,
  giornoIso,
  idRiga,
  lunedi,
  oreDiverse,
  oreEffettive,
} from './ore.service';

describe('ore del giorno', () => {
  it("le ore effettive sono quelle del capocantiere, altrimenti quelle dell'operaio", () => {
    expect(oreEffettive({ workerHours: 8, managerHours: 7.5 })).toBe(7.5);
    expect(oreEffettive({ workerHours: 8, managerHours: null })).toBe(8);
    expect(oreEffettive({ workerHours: null, managerHours: null })).toBeNull();
  });

  it('il giallo compare solo se entrambe le ore ci sono e sono diverse', () => {
    expect(oreDiverse({ workerHours: 8, managerHours: 7.5 })).toBe(true);
    expect(oreDiverse({ workerHours: 8, managerHours: 8 })).toBe(false);
    expect(oreDiverse({ workerHours: 8, managerHours: null })).toBe(false);
  });

  it('sono da verificare le ore inviate dalla persona, finché il capocantiere non le corregge o conferma', () => {
    const inviate = {
      workerSentAt: '2026-12-16T17:00:00Z',
      workerHours: 8,
      managerHours: null,
      confirmedAt: null,
    };
    expect(daVerificare(inviate)).toBe(true);
    expect(daVerificare({ ...inviate, workerSentAt: null })).toBe(false);
    expect(daVerificare({ ...inviate, managerHours: 7 })).toBe(false);
    expect(daVerificare({ ...inviate, confirmedAt: '2026-12-16T18:00:00Z' })).toBe(false);
  });

  it("l'id della riga dipende solo da persona, cantiere e giorno", async () => {
    const a = await idRiga('p1', 's1', '2026-12-08');
    expect(a).toEqual(await idRiga('p1', 's1', '2026-12-08'));
    expect(a).not.toEqual(await idRiga('p1', 's1', '2026-12-09'));
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('calcola i giorni e il lunedì della settimana', () => {
    expect(giornoIso('2026-12-31', 1)).toBe('2027-01-01');
    expect(lunedi('2026-12-13')).toBe('2026-12-07');
    expect(lunedi('2026-12-07')).toBe('2026-12-07');
  });

  it('esporta un CSV per Excel con virgola decimale', () => {
    const vista: VistaOre = {
      me: null,
      people: [
        {
          id: 'p1',
          kind: 'company',
          firstName: 'Mario',
          lastName: 'Rossi',
          qualification: 'Muratore',
          companyName: null,
          active: true,
          siteId: 's1',
          teamLeader: false,
          teamLeaderId: null,
          squadId: null,
          squadName: null,
        },
      ],
      sites: [{ id: 's1', code: 'C1', name: 'Ponte' }],
      rows: [],
    };
    const riga = {
      id: 'r1',
      workerId: 'p1',
      siteId: 's1',
      workDate: '2026-12-08',
      workerHours: 8,
      managerHours: 7.5,
      cigHours: 0.5,
      cigReason: 'rain',
      workerActivity: 'Getto "solaio"',
      managerActivity: null,
      confirmedAt: 'x',
    } as RigaOre;
    const [intestazione, linea] = csvOre(vista, [riga]).split('\r\n');
    expect(intestazione.split(';')).toContain('Ore effettive');
    expect(linea).toBe(
      '2026-12-08;"Ponte";"Rossi Mario";"Muratore";Ditta;"";8;7,5;7,5;0,5;"Pioggia";"Getto ""solaio""";Sì',
    );
  });

  it('fa contare la cassa integrazione del capocantiere, altrimenti la proposta, e la segna in giallo se diversa', () => {
    const proposta = { workerCigHours: 4, workerCigReason: 'rain' as const };
    expect(cigEffettiva({ ...proposta, cigHours: null, cigReason: null })).toEqual({
      ore: 4,
      motivo: 'rain',
    });
    expect(cigDiversa({ ...proposta, cigHours: null, cigReason: null })).toBe(false);
    expect(cigDiversa({ ...proposta, cigHours: 4, cigReason: 'rain' })).toBe(false);
    expect(cigDiversa({ ...proposta, cigHours: 4, cigReason: 'wind' })).toBe(true);
    expect(cigEffettiva({ ...proposta, cigHours: 0, cigReason: null }).ore).toBe(0);
  });
});
