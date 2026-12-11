import { dataLeggibile, testoScostamento, testoTempi } from './cantieri.format';
import { calcolaSemaforo } from './semaforo';

const base = {
  status: 'running',
  bidCost: 1000,
  costsManual: 560,
  progress: 50,
  endDate: '2026-12-31',
};

describe('formato cantieri', () => {
  it('rende le date in forma leggibile e gestisce le assenze', () => {
    expect(dataLeggibile('2026-03-06')).toContain('2026');
    expect(dataLeggibile(null)).toBeNull();
  });

  it('mostra lo scostamento dei costi con il segno', () => {
    expect(testoScostamento(calcolaSemaforo(base, '2026-06-01'))).toBe('+12,0%');
    expect(testoScostamento(calcolaSemaforo({ ...base, costsManual: 400 }, '2026-06-01'))).toBe(
      '−20,0%',
    );
    expect(testoScostamento(calcolaSemaforo({ ...base, progress: 0 }, '2026-06-01'))).toBeNull();
  });

  it('descrive i tempi: ritardo, conclusione, scadenza', () => {
    expect(testoTempi('running', '2026-12-31', calcolaSemaforo(base, '2027-01-02'))).toBe(
      '2 giorni di ritardo',
    );
    expect(
      testoTempi(
        'closed',
        '2026-12-31',
        calcolaSemaforo({ ...base, status: 'closed' }, '2027-01-02'),
      ),
    ).toBe('Concluso');
    expect(
      testoTempi('running', null, calcolaSemaforo({ ...base, endDate: null }, '2027-01-02')),
    ).toBe('Fine non indicata');
  });
});
