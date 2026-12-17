import { filtraUtenti, ordinaPerGerarchia, rangoUtente } from './utenti.logica';
import { RuoloDisponibile, UtenteAzienda } from './utenti.service';

const RUOLI: RuoloDisponibile[] = [
  { code: 'admin', label: 'Amministratore', kind: 'system' },
  { code: 'manager', label: 'Manager', kind: 'standard' },
  { code: 'capocantiere', label: 'Capocantiere', kind: 'standard' },
  { code: 'operaio', label: 'Operaio', kind: 'standard' },
  { code: 'visore', label: 'Visore', kind: 'custom' },
];

function utente(
  nome: string,
  cognome: string,
  roles: string[],
  extra: Partial<UtenteAzienda> = {},
) {
  return {
    id: nome,
    username: `${nome}@x.it`,
    email: `${nome}@x.it`,
    firstName: nome,
    lastName: cognome,
    enabled: true,
    roles,
    createdAt: null,
    invitedAt: null,
    ...extra,
  } satisfies UtenteAzienda;
}

describe('ordine per gerarchia', () => {
  it('dal ruolo più alto al più basso, poi per cognome; conta il ruolo più alto di chi ne ha più d’uno', () => {
    const elenco = ordinaPerGerarchia([
      utente('Ugo', 'Zeta', ['operaio']),
      utente('Senza', 'Ruolo', []),
      utente('Vera', 'Visore', ['visore']),
      utente('Carlo', 'Bianchi', ['operaio', 'capocantiere']),
      utente('Anna', 'Alfa', ['operaio']),
      utente('Ada', 'Capo', ['admin']),
      utente('Mara', 'Neri', ['manager']),
    ]);
    expect(elenco.map((u) => u.firstName)).toEqual([
      'Ada',
      'Mara',
      'Carlo',
      'Anna',
      'Ugo',
      'Vera',
      'Senza',
    ]);
    expect(rangoUtente(['subappaltatore'])).toBeLessThan(rangoUtente(['visore']));
  });
});

describe('ricerca su tutta la tabella', () => {
  const elenco = [
    utente('Mario', 'Rossi', ['capocantiere'], { invitedAt: '2026-12-01T10:00:00Z' }),
    utente('Lucia', 'Verdì', ['operaio'], { enabled: false }),
  ];

  it('cerca in nome, email, etichetta del ruolo, stato e invito, senza badare ad accenti e maiuscole', () => {
    expect(filtraUtenti(elenco, 'capocant', RUOLI).map((u) => u.firstName)).toEqual(['Mario']);
    expect(filtraUtenti(elenco, 'verdi', RUOLI).map((u) => u.firstName)).toEqual(['Lucia']);
    expect(filtraUtenti(elenco, 'disattivato', RUOLI).map((u) => u.firstName)).toEqual(['Lucia']);
    expect(filtraUtenti(elenco, 'da inviare', RUOLI).map((u) => u.firstName)).toEqual(['Lucia']);
    expect(filtraUtenti(elenco, 'mario@x', RUOLI)).toHaveLength(1);
  });

  it('più parole devono esserci tutte; la ricerca vuota tiene tutti', () => {
    expect(filtraUtenti(elenco, 'mario operaio', RUOLI)).toHaveLength(0);
    expect(filtraUtenti(elenco, '  ', RUOLI)).toHaveLength(2);
  });
});
