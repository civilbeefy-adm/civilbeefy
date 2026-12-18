import { VoceMenu } from './menu.config';

/** Ciò che l'utente può vedere: permessi del ruolo e funzionalità incluse nel piano. */
export interface Visibilita {
  permessi: ReadonlySet<string>;
  funzionalita: ReadonlySet<string>;
  /** Nasconde le voci di moduli non ancora esistenti (restano raggiungibili dalla rotta). */
  nascondiSegnaposto?: boolean;
}

/**
 * Tiene le voci consentite. Il permesso o la funzionalità di un gruppo valgono anche per i figli;
 * un gruppo rimasto senza figli visibili sparisce. Con `nascondiSegnaposto` le voci «In arrivo» non compaiono.
 */
export function filtraMenu(voci: readonly VoceMenu[], vis: Visibilita): VoceMenu[] {
  const risultato: VoceMenu[] = [];
  for (const v of voci) {
    if (
      (v.permesso &&
        !vis.permessi.has(v.permesso) &&
        !v.ancheCon?.some((a) => vis.permessi.has(`${a.chiave}:view`))) ||
      (v.funzionalita && !vis.funzionalita.has(v.funzionalita))
    ) {
      continue;
    }
    if (!v.figli) {
      if (!(vis.nascondiSegnaposto && v.segnaposto)) {
        risultato.push(v);
      }
      continue;
    }
    const figli = filtraMenu(v.figli, vis);
    if (figli.length > 0) {
      risultato.push({ ...v, figli });
    }
  }
  return risultato;
}

/** Riga di un gruppo mostrata «a piatto»: titolo di sottogruppo oppure voce. */
export type RigaMenu = { tipo: 'titolo'; etichetta: string } | { tipo: 'voce'; voce: VoceMenu };

/** Appiattisce i figli di un gruppo (i sottogruppi diventano un titolo seguito dalle loro voci). */
export function righeGruppo(gruppo: VoceMenu): RigaMenu[] {
  return (gruppo.figli ?? []).flatMap((f): RigaMenu[] =>
    f.figli
      ? [{ tipo: 'titolo', etichetta: f.etichetta }, ...righeGruppo(f)]
      : [{ tipo: 'voce', voce: f }],
  );
}

/** Identificativo stabile di una voce di menu, usato negli `id` HTML (aria-controls). */
export function idVoce(v: VoceMenu): string {
  return v.etichetta.toLowerCase().replace(/[^a-z0-9]+/g, '-');
}

/** Vero se una voce (o un suo discendente) corrisponde all'indirizzo corrente. */
export function contieneRotta(v: VoceMenu, url: string): boolean {
  const percorso = url.split(/[?#]/)[0];
  if (v.rotta) {
    return v.prefisso
      ? percorso === v.rotta || percorso.startsWith(v.rotta + '/')
      : percorso === v.rotta;
  }
  return (v.figli ?? []).some((f) => contieneRotta(f, url));
}

/** Voce con una rotta e il percorso dei gruppi che la contengono (per la ricerca nel menu). */
export interface VocePercorso {
  voce: VoceMenu;
  percorso: string[];
}

/** Tutte le voci con una rotta, in ordine di menu, ciascuna con il percorso dei suoi gruppi. */
export function vociNavigabili(voci: readonly VoceMenu[], percorso: string[] = []): VocePercorso[] {
  return voci.flatMap((v): VocePercorso[] =>
    v.figli
      ? vociNavigabili(v.figli, [...percorso, v.etichetta])
      : v.rotta
        ? [{ voce: v, percorso }]
        : [],
  );
}

/** Confronto di ricerca: minuscolo e senza accenti. */
export function normalizzaRicerca(testo: string): string {
  return testo
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();
}

/** Voci della barra in basso del telefono (voce 4.7b), in ordine di posizione, da un menu già filtrato. */
export function vociMobili(voci: readonly VoceMenu[]): VoceMenu[] {
  return vociNavigabili(voci)
    .map((v) => v.voce)
    .filter((v) => v.mobile)
    .sort((a, b) => a.mobile!.posizione - b.mobile!.posizione);
}
