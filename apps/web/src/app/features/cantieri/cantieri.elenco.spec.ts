import { describe, expect, it } from 'vitest';
import {
  COLONNE_CANTIERI,
  FILTRI_CANTIERI,
  RigaElencoCantiere,
  cercaCantiere,
  righeCantieri,
} from './cantieri.elenco';
import { Cantiere } from './cantieri.service';

const cantiere = (id: string, extra: Partial<Cantiere> = {}): Cantiere =>
  ({
    id,
    code: '',
    name: id,
    client: null,
    status: 'running',
    progress: 0,
    amount: 0,
    endDate: null,
    ...extra,
  }) as unknown as Cantiere;

const riga = (id: string, extra: Partial<Cantiere> = {}): RigaElencoCantiere =>
  righeCantieri([cantiere(id, extra)], '2026-12-19')[0];

describe('elenco cantieri', () => {
  it('parte dai più critici, a parità per nome', () => {
    const righe = righeCantieri(
      [
        cantiere('B', { status: 'closed' }),
        cantiere('A', { status: 'running', endDate: '2026-01-01' }),
        cantiere('C', { status: 'running' }),
      ],
      '2026-12-19',
    );
    expect(righe.map((r) => r.id)).toEqual(['A', 'C', 'B']);
  });

  it('cerca per codice, nome o committente senza badare alle maiuscole', () => {
    const r = riga('x', { code: 'AB-1', name: 'Ponte Nord', client: 'Comune di Roma' });
    expect(cercaCantiere(r, 'ab-1')).toBe(true);
    expect(cercaCantiere(r, 'PONTE')).toBe(true);
    expect(cercaCantiere(r, 'roma')).toBe(true);
    expect(cercaCantiere(r, 'milano')).toBe(false);
  });

  it('i filtri sospesi e chiusi guardano lo stato', () => {
    const prova = (k: string, r: RigaElencoCantiere) =>
      FILTRI_CANTIERI.find((f) => f.chiave === k)!.prova(r);
    expect(prova('sospesi', riga('s', { status: 'suspended' }))).toBe(true);
    expect(prova('sospesi', riga('r'))).toBe(false);
    expect(prova('chiuso', riga('c', { status: 'closed' }))).toBe(true);
    expect(prova('', riga('r'))).toBe(true);
  });

  it('ordina per importo in numero, non in testo', () => {
    const importo = COLONNE_CANTIERI.find((c) => c.chiave === 'importo')!.ordina!;
    const a = importo(riga('a', { amount: '900' as unknown as number }));
    const b = importo(riga('b', { amount: '10000' as unknown as number }));
    expect(a).toBe(900);
    expect(b).toBe(10000);
  });
});
