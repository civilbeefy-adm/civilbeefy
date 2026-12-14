import {
  MembroSquadra,
  Squadra,
  attivoIl,
  contaAttivi,
  dataItaliana,
  periodiDi,
  personeLibere,
  raggruppaPerCantiere,
  sovrapposto,
  spostaGiorno,
  statoPeriodo,
} from './squadre.model';

function membro(campi: Partial<MembroSquadra>): MembroSquadra {
  return {
    id: crypto.randomUUID(),
    squadId: 'q1',
    workerId: 'w1',
    validFrom: '2026-12-01',
    validUntil: null,
    role: 'worker',
    version: 0,
    ...campi,
  };
}

describe('periodi di squadra', () => {
  it("scrive le date all'italiana", () => {
    expect(dataItaliana('2026-12-05')).toBe('05/12/2026');
  });

  it('sposta i giorni anche a cavallo di mese e anno', () => {
    expect(spostaGiorno('2026-12-31', 1)).toBe('2027-01-01');
    expect(spostaGiorno('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('distingue periodo in corso, futuro e chiuso', () => {
    const oggi = '2026-12-14';
    expect(statoPeriodo(membro({}), oggi)).toBe('in-corso');
    expect(statoPeriodo(membro({ validFrom: '2026-12-20' }), oggi)).toBe('futuro');
    expect(statoPeriodo(membro({ validUntil: '2026-12-13' }), oggi)).toBe('chiuso');
    expect(statoPeriodo(membro({ validUntil: '2026-12-14' }), oggi)).toBe('in-corso');
  });

  it('conta chi è in squadra a una data, estremi compresi', () => {
    const m = [membro({ validUntil: '2026-12-10' }), membro({ workerId: 'w2' })];
    expect(attivoIl(m[0], '2026-12-10')).toBe(true);
    expect(attivoIl(m[0], '2026-12-11')).toBe(false);
    expect(contaAttivi(m, 'q1', '2026-12-14')).toBe(1);
  });

  it('ordina il caposquadra, poi in corso e futuri, poi lo storico', () => {
    const vecchio = membro({ validFrom: '2026-01-01', validUntil: '2026-02-01' });
    const recente = membro({ validFrom: '2026-06-01', validUntil: '2026-07-01' });
    const aperto = membro({ validFrom: '2026-12-01' });
    const capo = membro({ role: 'leader', validFrom: '2026-01-01' });
    expect(periodiDi([vecchio, recente, aperto, capo], 'q1', '2026-12-14')).toEqual([
      capo,
      aperto,
      recente,
      vecchio,
    ]);
  });

  it('trova la sovrapposizione della stessa persona, non quella di altri né il periodo escluso', () => {
    const aperto = membro({ validFrom: '2026-12-01' });
    const altro = membro({ workerId: 'w2', validFrom: '2026-12-01' });
    expect(sovrapposto([aperto, altro], 'w1', '2026-12-10', null)).toBe(aperto);
    expect(sovrapposto([aperto], 'w1', '2026-11-01', '2026-11-30')).toBeUndefined();
    expect(sovrapposto([aperto], 'w1', '2026-12-10', null, [aperto.id])).toBeUndefined();
    const chiuso = membro({ validUntil: '2026-12-09' });
    expect(sovrapposto([chiuso], 'w1', '2026-12-10', null)).toBeUndefined();
    expect(sovrapposto([chiuso], 'w1', '2026-12-09', null)).toBe(chiuso);
  });

  it('raggruppa per cantiere con le attive per prime', () => {
    const sq = (id: string, siteId: string, name: string, active: boolean): Squadra => ({
      id,
      siteId,
      name,
      leaderId: 'l',
      active,
      notes: null,
      version: 0,
    });
    const gruppi = raggruppaPerCantiere(
      [sq('1', 's2', 'Verdi', true), sq('2', 's1', 'Zeta', false), sq('3', 's1', 'Alfa', true)],
      ['s1', 's2'],
    );
    expect(gruppi.map((g) => g.siteId)).toEqual(['s1', 's2']);
    expect(gruppi[0].squadre.map((s) => s.name)).toEqual(['Alfa', 'Zeta']);
  });

  it('propone solo le persone della ditta attive e libere', () => {
    const persone = [
      { id: 'a', kind: 'company', active: true },
      { id: 'b', kind: 'company', active: true },
      { id: 'c', kind: 'company', active: true },
      { id: 'd', kind: 'company', active: true },
      { id: 'e', kind: 'subcontract', active: true },
      { id: 'f', kind: 'company', active: false },
    ];
    const oggi = '2026-12-14';
    const membri = [
      membro({ workerId: 'a' }), // in squadra oggi (anche di un'altra squadra)
      membro({ workerId: 'b', squadId: 'q2', validFrom: '2026-12-20' }), // entra tra qualche giorno
      membro({ workerId: 'c', validUntil: '2026-12-01' }), // è uscita: storico, di nuovo libera
    ];
    expect(personeLibere(persone, membri, oggi).map((p) => p.id)).toEqual(['c', 'd']);
  });
});
