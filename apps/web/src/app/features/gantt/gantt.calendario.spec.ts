import {
  CALENDARIO_PREDEFINITO,
  Calendario,
  aggiungiLavorativi,
  dalLavorativo,
  eLavorativo,
  festiviNazionali,
  lavorativiTra,
} from './gantt.calendario';

describe('gantt.calendario', () => {
  it('calcola le festività italiane, compresa la Pasquetta', () => {
    const f2026 = festiviNazionali(2026);
    expect(f2026.has('2026-04-06')).toBe(true); // Pasqua 5 aprile 2026
    expect(f2026.has('2026-12-25')).toBe(true);
    expect(f2026.has('2026-06-02')).toBe(true);
    expect(festiviNazionali(2027).has('2027-03-29')).toBe(true); // Pasqua 28 marzo 2027
    expect(f2026.size).toBe(11);
  });

  it('esclude weekend, festività e chiusure', () => {
    const cal: Calendario = {
      ...CALENDARIO_PREDEFINITO,
      closures: [{ from: '2026-08-10', to: '2026-08-14', label: 'Ferie' }],
    };
    expect(eLavorativo(cal, '2026-12-07')).toBe(true); // lunedì
    expect(eLavorativo(cal, '2026-12-05')).toBe(false); // sabato
    expect(eLavorativo(cal, '2026-12-08')).toBe(false); // Immacolata
    expect(eLavorativo(cal, '2026-08-12')).toBe(false); // ferie
    expect(eLavorativo({ ...cal, nationalHolidays: false }, '2026-12-08')).toBe(true);
    expect(eLavorativo({ ...cal, workDays: [1, 2, 3, 4, 5, 6] }, '2026-12-05')).toBe(true);
  });

  it('conta e sposta i giorni lavorativi', () => {
    const cal = CALENDARIO_PREDEFINITO;
    expect(lavorativiTra(cal, '2026-12-14', '2026-12-18')).toBe(5);
    expect(lavorativiTra(cal, '2026-12-14', '2026-12-20')).toBe(5); // con il weekend
    expect(lavorativiTra(cal, '2026-12-07', '2026-12-11')).toBe(4); // l'8 dicembre è festa
    expect(lavorativiTra(cal, '2026-12-05', '2026-12-06')).toBe(0);
    expect(dalLavorativo(cal, '2026-12-05')).toBe('2026-12-07');
    expect(dalLavorativo(cal, '2026-12-06', -1)).toBe('2026-12-04');
    expect(aggiungiLavorativi(cal, '2026-12-04', 1)).toBe('2026-12-07'); // venerdì → lunedì
    expect(aggiungiLavorativi(cal, '2026-12-07', -1)).toBe('2026-12-04');
    // Il ponte dell'Immacolata (martedì 8) si salta.
    expect(aggiungiLavorativi(cal, '2026-12-07', 1)).toBe('2026-12-09');
  });

  it('non si blocca con un calendario senza giorni lavorativi', () => {
    expect(dalLavorativo({ ...CALENDARIO_PREDEFINITO, workDays: [] }, '2026-12-05')).toBe(
      '2026-12-05',
    );
  });
});
