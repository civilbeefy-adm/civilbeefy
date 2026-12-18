import { RigaOre } from './ore.service';
import {
  daConfermare,
  datiCapocantiere,
  inviateInBreve,
  partenzaCapocantiere,
  statoOre,
  testoStato,
} from './ore-squadre.model';

function riga(campi: Partial<RigaOre> = {}): RigaOre {
  return {
    id: 'r1',
    workerId: 'p1',
    siteId: 's1',
    workDate: '2026-12-16',
    workerHours: null,
    workerActivity: null,
    workerCigHours: null,
    workerCigReason: null,
    workerWeather: null,
    workerSentAt: null,
    managerHours: null,
    managerActivity: null,
    cigHours: null,
    cigReason: null,
    absenceReason: null,
    confirmedBy: null,
    confirmedAt: null,
    enteredBy: null,
    effectiveHours: null,
    differs: false,
    effectiveCigHours: null,
    effectiveCigReason: null,
    cigDiffers: false,
    version: 0,
    ...campi,
  };
}

const INVIATA = '2026-12-16T16:00:00Z';

describe('ore nelle squadre', () => {
  it('dà lo stato della riga, con le diverse solo dopo un invio', () => {
    expect(statoOre(undefined)).toBe('da-segnare');
    expect(statoOre(riga({ workerHours: 8 }))).toBe('non-inviate');
    expect(statoOre(riga({ workerHours: 8, workerSentAt: INVIATA }))).toBe('inviate');
    expect(statoOre(riga({ workerHours: 8, workerSentAt: INVIATA, managerHours: 7 }))).toBe(
      'diverse',
    );
    expect(
      statoOre(
        riga({
          workerHours: 6,
          workerCigHours: 2,
          workerCigReason: 'rain',
          workerSentAt: INVIATA,
          cigHours: 2,
          cigReason: 'wind',
        }),
      ),
    ).toBe('diverse');
    expect(statoOre(riga({ managerHours: 8 }))).toBe('non-inviate');
    expect(statoOre(riga({ workerHours: 8, confirmedAt: INVIATA }))).toBe('confermate');
  });

  it('conferma solo le righe con ore e non ancora confermate', () => {
    const righe = [
      riga({ id: 'a', workerHours: 8, workerSentAt: INVIATA }),
      riga({ id: 'b', managerHours: 4 }),
      riga({ id: 'c', workerHours: 8, confirmedAt: INVIATA }),
      riga({ id: 'd' }),
      undefined,
    ];
    expect(daConfermare(righe).map((r) => r.id)).toEqual(['a', 'b']);
  });

  it('riassume ciò che ha inviato l’operaio', () => {
    expect(inviateInBreve(undefined)).toBeNull();
    expect(inviateInBreve(riga({ workerHours: 8 }))).toBeNull();
    expect(inviateInBreve(riga({ workerHours: 7.5, workerSentAt: INVIATA }))).toBe('7,5 h');
    expect(
      inviateInBreve(
        riga({ workerHours: 6, workerCigHours: 2, workerCigReason: 'rain', workerSentAt: INVIATA }),
      ),
    ).toBe('6 h · CIG 2 h pioggia');
  });

  it('il capocantiere parte dalle sue ore, altrimenti da quelle inviate', () => {
    expect(partenzaCapocantiere(undefined)).toEqual({ ore: null, cig: null, motivo: null });
    expect(
      partenzaCapocantiere(riga({ workerHours: 8, workerCigHours: 1, workerCigReason: 'heat' })),
    ).toEqual({ ore: 8, cig: 1, motivo: 'heat' });
    expect(partenzaCapocantiere(riga({ workerHours: 8, managerHours: 6 })).ore).toBe(6);
  });

  it('il capocantiere cambia un valore e tiene gli altri della riga', () => {
    const prima = riga({ managerHours: 7, cigHours: 1, cigReason: 'rain', confirmedAt: INVIATA });
    expect(datiCapocantiere(prima, { managerHours: 6 })).toEqual({
      managerHours: 6,
      managerActivity: null,
      cigHours: 1,
      cigReason: 'rain',
      confirmed: true,
    });
    expect(datiCapocantiere(prima, { cigHours: null, cigReason: null }).cigHours).toBeNull();
    expect(datiCapocantiere(undefined, { confirmed: true })).toEqual({
      managerHours: null,
      managerActivity: null,
      cigHours: null,
      cigReason: null,
      confirmed: true,
    });
  });

  it("mette le ore inviate nell'etichetta dello stato", () => {
    expect(testoStato('inviate', '8 h')).toBe('Inviate 8 h, da confermare');
    expect(testoStato('diverse', '8 h')).toBe('Inviate 8 h, modificate');
    expect(testoStato('confermate', '8 h')).toBe('Confermate');
    expect(testoStato('da-segnare', null)).toBe('Non inviate');
  });
});
