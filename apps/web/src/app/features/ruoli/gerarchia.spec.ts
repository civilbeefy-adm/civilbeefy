import { describe, expect, it } from 'vitest';
import {
  abbassa,
  alza,
  livelliDa,
  livelliPredefiniti,
  nuovoLivello,
  parentela,
  separa,
  spostaInLivello,
  uguali,
} from './gerarchia';

const r = (
  code: string,
  hierarchyLevel: number | null,
  label = code,
  kind: 'system' | 'standard' = 'standard',
) => ({
  code,
  label,
  hierarchyLevel,
  kind,
});

describe('gerarchia dei ruoli', () => {
  const base = [['a'], ['b', 'c'], ['d']];

  it('raggruppa per livello e ordina per nome dentro il livello', () => {
    expect(livelliDa([r('d', 2), r('c', 1, 'Zeta'), r('a', 0), r('b', 1, 'Alfa')])).toEqual([
      ['a'],
      ['b', 'c'],
      ['d'],
    ]);
  });

  it('la predefinita tiene Operaio e Subappaltatore insieme e lascia fuori il ruolo di sistema', () => {
    const codici = [
      'operaio',
      'subappaltatore',
      'proprieta',
      'amministrativo',
      'manager',
      'capocantiere',
      'caposquadra',
      'posa',
    ];
    const livelli = livelliPredefiniti([
      ...codici.map((c) => r(c, 0)),
      r('admin', null, 'Amministratore di Sistema', 'system'),
    ]);
    expect(livelli.map((l) => l.length)).toEqual([1, 1, 1, 1, 1, 3]);
    expect(livelli[0]).toEqual(['proprieta']);
    expect(livelli[5]).toEqual(['operaio', 'posa', 'subappaltatore']);
    expect(livelli.flat()).not.toContain('admin');
  });

  it('i livelli salvati non includono il ruolo di sistema', () => {
    expect(livelliDa([r('a', 0), r('admin', null, 'Amministratore di Sistema', 'system')])).toEqual(
      [['a']],
    );
  });

  it('sposta in un altro livello e fa sparire quello rimasto vuoto', () => {
    expect(spostaInLivello(base, 'd', 1)).toEqual([['a'], ['b', 'c', 'd']]);
    expect(spostaInLivello(base, 'a', 2)).toEqual([
      ['b', 'c'],
      ['d', 'a'],
    ]);
  });

  it('crea un livello nuovo in una posizione', () => {
    expect(nuovoLivello(base, 'd', 0)).toEqual([['d'], ['a'], ['b', 'c']]);
    expect(nuovoLivello(base, 'b', 3)).toEqual([['a'], ['c'], ['d'], ['b']]);
  });

  it('alza, abbassa e separa', () => {
    expect(alza(base, 'b')).toEqual([['a', 'b'], ['c'], ['d']]);
    expect(alza(base, 'a')).toBe(base);
    expect(abbassa(base, 'c')).toEqual([['a'], ['b'], ['d', 'c']]);
    expect(abbassa(base, 'd')).toBe(base);
    expect(separa(base, 'b')).toEqual([['a'], ['c'], ['b'], ['d']]);
    expect(separa(base, 'a')).toBe(base);
  });

  it('ignora i ruoli sconosciuti', () => {
    expect(spostaInLivello(base, 'x', 0)).toBe(base);
    expect(nuovoLivello(base, 'x', 0)).toBe(base);
  });

  it('dice chi sta sopra, sotto e a pari livello', () => {
    const p = parentela(base, 'b');
    expect([...p.superiori]).toEqual(['a']);
    expect([...p.inferiori]).toEqual(['d']);
    expect([...p.pari]).toEqual(['c']);
    expect(p.rispondeA).toEqual(['a']);
    expect(p.coordina).toEqual(['d']);
  });

  it('confronta due gerarchie', () => {
    expect(uguali(base, [['a'], ['b', 'c'], ['d']])).toBe(true);
    expect(uguali(base, [['a'], ['c', 'b'], ['d']])).toBe(false);
  });
});
