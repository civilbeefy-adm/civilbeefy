import { describe, expect, it } from 'vitest';
import { cella, colonne } from './matrice';
import { PermessoConcedibile } from './ruoli.service';

const p = (
  code: string,
  module: string,
  level: PermessoConcedibile['level'],
  implies: string[] = [],
  extra = {},
): PermessoConcedibile => ({
  code,
  module,
  level,
  label: code,
  implies,
  interfaceOnly: false,
  grantable: true,
  reason: null,
  ...extra,
});

const CAT = [
  p('cantieri-elenco:view', 'cantieri', 'VIEW'),
  p('cantieri-elenco:edit', 'cantieri', 'EDIT', ['cantieri-elenco:view']),
  p('cantieri-dati:view', 'cantieri', 'VIEW'),
  p('cantieri-dati:edit', 'cantieri', 'EDIT', ['cantieri-dati:view']),
  p('utenti:manage', 'utenti', 'MANAGE'),
  p('assistant:use', 'assistente', 'EDIT', [], { grantable: false, reason: 'escluso dal piano' }),
];

describe('matrice dei permessi', () => {
  it('una colonna per modulo, una voce per coppia vedere/modificare, senza i permessi esclusi dal piano', () => {
    const c = colonne(CAT);
    expect(c.map((x) => x.modulo)).toEqual(['cantieri', 'utenti']);
    expect(c[0].voci).toHaveLength(2);
  });

  it('conta le voci in modifica e in sola consultazione', () => {
    const [cantieri] = colonne(CAT);
    const c = cella(
      cantieri,
      new Set(['cantieri-elenco:view', 'cantieri-elenco:edit', 'cantieri-dati:view']),
    );
    expect(c).toEqual({ stato: 'modifica', modifica: 1, consulta: 1, totale: 2 });
  });

  it('solo consultazione e nessun permesso', () => {
    const [cantieri] = colonne(CAT);
    expect(cella(cantieri, new Set(['cantieri-dati:view'])).stato).toBe('consulta');
    expect(cella(cantieri, new Set()).stato).toBe('nessuno');
  });

  it("un permesso di gestione senza coppia è un'azione, non una consultazione", () => {
    const utenti = colonne(CAT)[1];
    expect(cella(utenti, new Set(['utenti:manage'])).stato).toBe('modifica');
  });
});
