import { describe, expect, it } from 'vitest';
import {
  Azienda,
  chiave,
  cerca,
  controlloPartitaIva,
  conteggi,
  linkSito,
  partitaIvaValida,
  perIniziale,
  pulisciPartitaIva,
} from './fornitori.regole';
import { righeExcel } from './fornitori.esporta';

function azienda(parziale: Partial<Azienda>): Azienda {
  return {
    id: 'a',
    key: chiave(parziale.name ?? 'x'),
    name: 'x',
    category: 'materials',
    vatNumber: null,
    vatValid: null,
    address: null,
    city: null,
    keywords: null,
    contactName: null,
    phone: null,
    email: null,
    pec: null,
    website: null,
    rating: null,
    notes: null,
    active: true,
    version: 0,
    toComplete: false,
    usedFor: [],
    foundIn: [],
    ...parziale,
  };
}

describe('nome normalizzato (uguale al backend, NomiAziendeTest)', () => {
  it('abbina la stessa azienda scritta in modi diversi', () => {
    expect(chiave('Rossi S.r.l.')).toBe('rossi');
    expect(chiave('ROSSI SRL')).toBe('rossi');
    expect(chiave('Edilizia Verdi & C. s.n.c.')).toBe('edilizia verdi');
    expect(chiave('Città Calcestruzzi S.p.A.')).toBe('citta calcestruzzi');
    expect(chiave('F.lli Bianchi')).toBe('bianchi');
    expect(chiave('Nolo-Gru Sud')).toBe('nolo gru sud');
    expect(chiave('S.r.l.')).toBe('srl');
    expect(chiave(null)).toBe('');
  });
});

describe('partita IVA', () => {
  it('ripulisce e controlla la cifra di controllo', () => {
    expect(pulisciPartitaIva(' IT 0774 3110 017 ')).toBe('07743110017');
    expect(partitaIvaValida('07643520567')).toBe(true);
    expect(partitaIvaValida('07643520568')).toBe(false);
    expect(controlloPartitaIva('').tipo).toBe('ok');
    expect(controlloPartitaIva('1234').tipo).toBe('errore');
    expect(controlloPartitaIva('07643520568').tipo).toBe('avviso');
    expect(controlloPartitaIva('IT07643520567').tipo).toBe('ok');
  });
});

describe('ricerca per parole chiave', () => {
  const elenco = [
    azienda({ name: 'Rossi Srl', keywords: 'tubi e raccordi', city: 'Bari' }),
    azienda({ name: 'Gru Sud', category: 'rentals', keywords: 'noleggio gru', city: 'Lecce' }),
    azienda({ name: 'Edil Bianchi', category: 'subcontract', usedFor: ['Carpentiere'] }),
  ];

  it('vuole tutte le parole, in qualunque campo e senza accenti', () => {
    expect(cerca(elenco, 'tubi bari').map((a) => a.name)).toEqual(['Rossi Srl']);
    expect(cerca(elenco, 'BARI tubi').map((a) => a.name)).toEqual(['Rossi Srl']);
    expect(cerca(elenco, 'tubi lecce')).toEqual([]);
    expect(cerca(elenco, 'carpentière').map((a) => a.name)).toEqual(['Edil Bianchi']);
    expect(cerca(elenco, 'noleggi').map((a) => a.name)).toEqual(['Gru Sud']);
    expect(cerca(elenco, '  ')).toHaveLength(3);
  });

  it('conta per categoria e raggruppa per iniziale', () => {
    expect(conteggi(elenco).get('materials')).toBe(1);
    const gruppi = perIniziale([
      azienda({ name: '3M Italia' }),
      azienda({ name: 'Edil Bianchi' }),
      azienda({ name: 'Eurogru' }),
    ]);
    expect(gruppi.map((g) => [g.lettera, g.aziende.length])).toEqual([
      ['#', 1],
      ['E', 2],
    ]);
  });
});

describe('collegamenti e export', () => {
  it('apre solo siti http(s)', () => {
    expect(linkSito('rossi.it')).toBe('https://rossi.it');
    expect(linkSito('http://rossi.it')).toBe('http://rossi.it');
    expect(linkSito('javascript:alert(1)')).toBeNull();
  });

  it('una riga per azienda più l’intestazione', () => {
    const righe = righeExcel([
      azienda({ name: 'Rossi', rating: 4, foundIn: ['materials'], toComplete: true }),
    ]);
    expect(righe).toHaveLength(2);
    expect(righe[1][0]).toEqual({ value: 'Rossi' });
    expect(righe[1][13]).toEqual({ value: 'Elenco materiali' });
    expect(righe[1][14]).toEqual({ value: 'Da completare' });
  });
});
