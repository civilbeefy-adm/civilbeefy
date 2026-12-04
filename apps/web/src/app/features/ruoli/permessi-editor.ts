import { PermessoConcedibile } from './ruoli.service';

/** Ordine dei livelli dentro un modulo: dal meno al più potente. */
export const LIVELLI = ['VIEW', 'EDIT', 'APPROVE', 'MANAGE'] as const;

export const ETICHETTE_LIVELLO: Record<string, string> = {
  VIEW: 'Vedere',
  EDIT: 'Modificare',
  APPROVE: 'Approvare',
  MANAGE: 'Gestire',
};

export interface GruppoModulo {
  module: string;
  permessi: PermessoConcedibile[];
}

/** Il permesso è escluso dal piano dell'azienda: non si può concedere, e si nasconde se il ruolo non lo ha. */
export function escluso(p: PermessoConcedibile): boolean {
  return !p.grantable && p.reason === 'escluso dal piano';
}

/**
 * Permessi da mostrare nell'editor. Si nascondono quelli esclusi dal piano, a meno che il ruolo li abbia già (così si
 * possono togliere). I permessi «solo interfaccia» restano: decidono cosa compare nel menu e i modelli standard li usano.
 */
export function visibili(
  permessi: readonly PermessoConcedibile[],
  selezionati: ReadonlySet<string>,
): PermessoConcedibile[] {
  return permessi.filter((p) => !escluso(p) || selezionati.has(p.code));
}

/** Raggruppa per modulo (in ordine alfabetico) e, dentro il modulo, per livello e poi per etichetta. */
export function raggruppa(permessi: readonly PermessoConcedibile[]): GruppoModulo[] {
  const perModulo = new Map<string, PermessoConcedibile[]>();
  for (const p of permessi) {
    perModulo.set(p.module, [...(perModulo.get(p.module) ?? []), p]);
  }
  return [...perModulo.entries()]
    .sort(([a], [b]) => a.localeCompare(b, 'it'))
    .map(([module, lista]) => ({
      module,
      permessi: [...lista].sort(
        (a, b) => LIVELLI.indexOf(a.level) - LIVELLI.indexOf(b.level) || a.label.localeCompare(b.label, 'it'),
      ),
    }));
}

/** Permessi implicati da `codice`, anche in più passi (A implica B che implica C). */
export function implicati(codice: string, catalogo: readonly PermessoConcedibile[]): Set<string> {
  const perCodice = new Map(catalogo.map((p) => [p.code, p]));
  const risultato = new Set<string>();
  const daVedere = [codice];
  while (daVedere.length) {
    const corrente = perCodice.get(daVedere.pop()!);
    for (const i of corrente?.implies ?? []) {
      if (!risultato.has(i)) {
        risultato.add(i);
        daVedere.push(i);
      }
    }
  }
  return risultato;
}

/** Permessi che implicano `codice` (se si toglie «vedere» vanno tolti anche «modificare» e simili). */
export function implicanti(codice: string, catalogo: readonly PermessoConcedibile[]): Set<string> {
  return new Set(catalogo.filter((p) => implicati(p.code, catalogo).has(codice)).map((p) => p.code));
}

/**
 * Seleziona o deseleziona un permesso rispettando le implicazioni: scegliere «modificare» seleziona anche «vedere»;
 * togliere «vedere» toglie anche ciò che lo implica. Restituisce un nuovo insieme, l'originale non cambia.
 */
export function imposta(
  selezionati: ReadonlySet<string>,
  codice: string,
  attivo: boolean,
  catalogo: readonly PermessoConcedibile[],
): Set<string> {
  const risultato = new Set(selezionati);
  if (attivo) {
    risultato.add(codice);
    implicati(codice, catalogo).forEach((c) => risultato.add(c));
  } else {
    risultato.delete(codice);
    implicanti(codice, catalogo).forEach((c) => risultato.delete(c));
  }
  return risultato;
}

/** Il permesso è selezionato solo perché lo richiede un altro scelto (non si può togliere da solo). */
export function richiestoDaAltri(
  codice: string,
  selezionati: ReadonlySet<string>,
  catalogo: readonly PermessoConcedibile[],
): boolean {
  return [...selezionati].some((s) => s !== codice && implicati(s, catalogo).has(codice));
}

/**
 * Il permesso si può spuntare: lo concede chi agisce (e il piano), e lo stesso vale per ciò che implica, perché il
 * backend lo seleziona insieme. Togliere è sempre ammesso.
 */
export function abilitato(
  p: PermessoConcedibile,
  selezionati: ReadonlySet<string>,
  catalogo: readonly PermessoConcedibile[],
): boolean {
  if (selezionati.has(p.code)) {
    return true;
  }
  const perCodice = new Map(catalogo.map((x) => [x.code, x]));
  return [p.code, ...implicati(p.code, catalogo)].every(
    (c) => selezionati.has(c) || (perCodice.get(c)?.grantable ?? false),
  );
}
