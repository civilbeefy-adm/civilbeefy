import { calcolaSemaforo, giorniTra, soglie } from './semaforo';

const base = {
  status: 'running',
  bidCost: 1000,
  costsManual: 500,
  progress: 50,
  endDate: '2026-12-31',
};

describe('semaforo cantiere', () => {
  it('è in regola con costi in linea e nessun ritardo', () => {
    const e = calcolaSemaforo(base, '2026-06-01');
    expect(e.complessivo).toBe('ok');
    expect(e.scostamentoCosti).toBe(0);
  });

  it('segnala i costi oltre le soglie del 5% e del 10%', () => {
    expect(calcolaSemaforo({ ...base, costsManual: 530 }, '2026-06-01').costi).toBe('attenzione');
    expect(calcolaSemaforo({ ...base, costsManual: 560 }, '2026-06-01').costi).toBe('critico');
  });

  it('segnala il ritardo oltre 7 e 15 giorni e prende il peggiore dei due', () => {
    expect(calcolaSemaforo(base, '2027-01-10').tempi).toBe('attenzione');
    const e = calcolaSemaforo({ ...base, costsManual: 500 }, '2027-01-20');
    expect(e.tempi).toBe('critico');
    expect(e.complessivo).toBe('critico');
  });

  it('senza avanzamento non giudica i costi; un cantiere chiuso resta «chiuso»', () => {
    expect(
      calcolaSemaforo({ ...base, progress: 0, costsManual: 900 }, '2026-06-01').scostamentoCosti,
    ).toBeNull();
    expect(
      calcolaSemaforo({ ...base, status: 'closed', costsManual: 9000 }, '2027-06-01').complessivo,
    ).toBe('chiuso');
  });

  it('usa le soglie del cantiere quando valide e ripiega sulle predefinite', () => {
    expect(soglie({ ritardoCritico: 30 }).ritardoCritico).toBe(30);
    expect(soglie({ ritardoCritico: 'x' }).ritardoCritico).toBe(15);
    expect(giorniTra('2026-03-29', '2026-03-28')).toBe(1);
  });
});
