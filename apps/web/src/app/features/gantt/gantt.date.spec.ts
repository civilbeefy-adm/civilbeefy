import { durataGiorni, giornoInSecondi, secondiInGiorno } from './gantt.date';

describe('gantt.date', () => {
  it('converte un giorno in secondi e di nuovo in giorno', () => {
    expect(secondiInGiorno(giornoInSecondi('2026-03-08'))).toBe('2026-03-08');
    expect(secondiInGiorno(giornoInSecondi('2026-12-31'))).toBe('2026-12-31');
  });

  it('conta i giorni con gli estremi inclusi, anche nel cambio dell\'ora legale', () => {
    expect(durataGiorni('2026-03-10', '2026-03-10')).toBe(1);
    expect(durataGiorni('2026-03-28', '2026-03-30')).toBe(3);
    expect(durataGiorni('2026-01-01', '2026-12-31')).toBe(365);
  });
});
