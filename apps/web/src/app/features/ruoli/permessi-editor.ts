import { PermessoConcedibile } from './ruoli.service';

/** Ordine dei livelli dentro un modulo: dal meno al più potente. */
export const LIVELLI = ['VIEW', 'EDIT', 'APPROVE', 'MANAGE'] as const;

export const ETICHETTE_LIVELLO: Record<string, string> = {
  VIEW: 'Vedere',
  EDIT: 'Modificare',
  APPROVE: 'Approvare',
  MANAGE: 'Gestire',
};

/**
 * Riga dell'editor: un permesso da spuntare e, se esiste «modificare» che implica quello di consultazione della stessa
 * voce, il permesso corrispondente: la riga mostra allora la casella («la vede») e la scelta Consultazione/Modifica.
 */
export interface Riga {
  principale: PermessoConcedibile;
  modificare: PermessoConcedibile | null;
}

export interface GruppoModulo {
  module: string;
  righe: Riga[];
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

/** Le righe di un modulo: «vedere» e «modificare» della stessa voce stanno insieme, gli altri permessi da soli. */
export function righe(permessi: readonly PermessoConcedibile[]): Riga[] {
  const perCodice = new Map(permessi.map((p) => [p.code, p]));
  const assorbiti = new Set<string>();
  const coppie: Riga[] = [];
  for (const p of permessi) {
    const vedere =
      p.level === 'EDIT'
        ? p.implies.map((c) => perCodice.get(c)).find((v) => v?.level === 'VIEW')
        : undefined;
    if (vedere && !assorbiti.has(vedere.code)) {
      assorbiti.add(vedere.code);
      assorbiti.add(p.code);
      coppie.push({ principale: vedere, modificare: p });
    }
  }
  const singole = permessi
    .filter((p) => !assorbiti.has(p.code))
    .map((p): Riga => ({ principale: p, modificare: null }));
  return [...coppie, ...singole];
}

/**
 * Raggruppa per modulo e, dentro il modulo, per voce. L'ordine è quello del menu (`ordine`: codici in ordine di menu);
 * ciò che nel menu non c'è viene dopo, in ordine alfabetico (le voci per livello e poi per etichetta).
 */
export function raggruppa(
  permessi: readonly PermessoConcedibile[],
  ordine: readonly string[] = [],
): GruppoModulo[] {
  const posizione = (r: Riga): number => {
    const i = ordine.indexOf(r.principale.code);
    return i < 0 ? Number.POSITIVE_INFINITY : i;
  };
  const perModulo = new Map<string, PermessoConcedibile[]>();
  for (const p of permessi) {
    perModulo.set(p.module, [...(perModulo.get(p.module) ?? []), p]);
  }
  const gruppi = [...perModulo.entries()].map(([module, lista]): GruppoModulo => ({
    module,
    righe: righe(lista).sort(
      (a, b) =>
        posizione(a) - posizione(b) ||
        LIVELLI.indexOf(a.principale.level) - LIVELLI.indexOf(b.principale.level) ||
        a.principale.label.localeCompare(b.principale.label, 'it'),
    ),
  }));
  const primo = (g: GruppoModulo): number => Math.min(...g.righe.map(posizione));
  return gruppi.sort((a, b) => {
    const [pa, pb] = [primo(a), primo(b)];
    return pa === pb ? a.module.localeCompare(b.module, 'it') : pa < pb ? -1 : 1;
  });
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
  return new Set(
    catalogo.filter((p) => implicati(p.code, catalogo).has(codice)).map((p) => p.code),
  );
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
