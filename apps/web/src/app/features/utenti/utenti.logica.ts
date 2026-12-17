import { RuoloDisponibile, UtenteAzienda } from './utenti.service';

/**
 * Gerarchia dei ruoli dell'azienda, dal più alto al più basso (ruoli della voce 2.9b). I ruoli personalizzati vanno
 * dopo quelli standard, chi non ha ruoli in fondo.
 */
const GERARCHIA = [
  'admin',
  'proprieta',
  'manager',
  'amministrativo',
  'capocantiere',
  'caposquadra',
  'operaio',
  'subappaltatore',
];
const RANGO_PERSONALIZZATO = GERARCHIA.length;
const RANGO_SENZA_RUOLI = GERARCHIA.length + 1;

/** Posizione di un utente nella gerarchia: quella del suo ruolo più alto (più piccolo = più in alto). */
export function rangoUtente(roles: readonly string[] | null | undefined): number {
  if (!roles || roles.length === 0) {
    return RANGO_SENZA_RUOLI;
  }
  return Math.min(
    ...roles.map((r) => {
      const i = GERARCHIA.indexOf(r);
      return i < 0 ? RANGO_PERSONALIZZATO : i;
    }),
  );
}

export function nomeCompleto(u: UtenteAzienda): string {
  return [u.firstName, u.lastName].filter(Boolean).join(' ') || u.username;
}

/** Utenti dal ruolo più alto al più basso; a parità, per cognome e nome. */
export function ordinaPerGerarchia(utenti: readonly UtenteAzienda[]): UtenteAzienda[] {
  const chiave = (u: UtenteAzienda) => `${u.lastName ?? ''} ${u.firstName ?? ''} ${u.username}`;
  return [...utenti].sort(
    (a, b) =>
      rangoUtente(a.roles) - rangoUtente(b.roles) ||
      chiave(a).localeCompare(chiave(b), 'it', { sensitivity: 'base' }),
  );
}

/** Etichetta di un ruolo dal suo codice; un codice che l'azienda non ha più si mostra com'è. */
export function etichettaRuolo(code: string, ruoli: readonly RuoloDisponibile[]): string {
  return ruoli.find((r) => r.code === code)?.label ?? code;
}

/** Ruoli di un utente per l'elenco: più ruoli si sommano (i permessi sono l'unione). */
export function etichetteRuoli(
  codes: readonly string[] | null | undefined,
  ruoli: readonly RuoloDisponibile[],
): string {
  return codes && codes.length ? codes.map((c) => etichettaRuolo(c, ruoli)).join(' + ') : '—';
}

export function testoInvito(u: UtenteAzienda): string {
  return u.invitedAt
    ? `Inviato il ${new Date(u.invitedAt).toLocaleDateString('it-IT')}`
    : 'Da inviare';
}

/**
 * Ricerca su tutta la riga: nome, email, ruoli (etichette), stato e invito. Più parole devono esserci tutte, in
 * qualsiasi colonna; maiuscole e accenti non contano.
 */
export function filtraUtenti(
  utenti: readonly UtenteAzienda[],
  testo: string,
  ruoli: readonly RuoloDisponibile[],
): UtenteAzienda[] {
  const parole = normalizza(testo).split(/\s+/).filter(Boolean);
  if (parole.length === 0) {
    return [...utenti];
  }
  return utenti.filter((u) => {
    const riga = normalizza(
      [
        nomeCompleto(u),
        u.email ?? '',
        u.username,
        etichetteRuoli(u.roles, ruoli),
        u.enabled ? 'attivo' : 'disattivato',
        testoInvito(u),
      ].join(' '),
    );
    return parole.every((p) => riga.includes(p));
  });
}

function normalizza(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}
