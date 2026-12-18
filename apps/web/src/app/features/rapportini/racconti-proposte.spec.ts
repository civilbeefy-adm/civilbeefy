import { chiaviProposta, parteDi } from './racconti.dialog';
import { PropostaSmistamento } from './rapportini.service';

const proposta: PropostaSmistamento = {
  groups: [
    { kind: 'team', key: 'capo', label: 'Squadra Verdi', text: 'Getto solaio', uncertain: false },
    { kind: 'company', key: 'Edil Nord', label: 'Edil Nord', text: '  ', uncertain: true },
  ],
  notes: 'Calcestruzzo in ritardo di 40 minuti',
  unassigned: null,
};

/** Voce 4.5: la dettatura propone, l'utente applica una parte alla volta o tutte insieme. */
describe('proposte della dettatura', () => {
  it('propone solo le parti con un testo', () => {
    expect(chiaviProposta(proposta)).toEqual(['g:team|capo', 'notes']);
  });

  it('applica solo le parti scelte', () => {
    expect(parteDi(proposta, ['notes'])).toEqual({
      groups: [],
      notes: 'Calcestruzzo in ritardo di 40 minuti',
      unassigned: null,
    });
    const gruppo = parteDi(proposta, ['g:team|capo']);
    expect(gruppo.groups.map((g) => g.key)).toEqual(['capo']);
    expect(gruppo.notes).toBeNull();
  });

  it('«Applica tutte» equivale alla proposta intera', () => {
    const tutte = parteDi(proposta, chiaviProposta(proposta));
    expect(tutte.groups.map((g) => g.key)).toEqual(['capo']);
    expect(tutte.notes).toBe(proposta.notes);
  });
});
