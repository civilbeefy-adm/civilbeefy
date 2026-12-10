import { Riga, escluso, righe } from './permessi-editor';
import { PermessoConcedibile } from './ruoli.service';

/** Una colonna della matrice: un modulo del catalogo con le sue voci (vedere e modificare contano come una). */
export interface Colonna {
  modulo: string;
  voci: Riga[];
}

export type Stato = 'nessuno' | 'consulta' | 'modifica';

export interface Cella {
  stato: Stato;
  modifica: number;
  consulta: number;
  totale: number;
}

/** Le colonne dal catalogo, nell'ordine in cui compaiono; i permessi esclusi dal piano non si contano. */
export function colonne(catalogo: readonly PermessoConcedibile[]): Colonna[] {
  const perModulo = new Map<string, PermessoConcedibile[]>();
  for (const p of catalogo.filter((x) => !escluso(x))) {
    perModulo.set(p.module, [...(perModulo.get(p.module) ?? []), p]);
  }
  return [...perModulo.entries()].map(([modulo, permessi]) => ({ modulo, voci: righe(permessi) }));
}

/** Cosa può fare un ruolo (con i suoi permessi) in un modulo: quante voci in modifica e quante solo in consultazione. */
export function cella(colonna: Colonna, permessi: ReadonlySet<string>): Cella {
  let modifica = 0;
  let consulta = 0;
  for (const voce of colonna.voci) {
    if (voce.modificare && permessi.has(voce.modificare.code)) {
      modifica++;
    } else if (permessi.has(voce.principale.code)) {
      // Un permesso senza coppia vedere/modificare (approvare, gestire…) è un'azione, non una consultazione.
      voce.modificare === null && voce.principale.level !== 'VIEW' ? modifica++ : consulta++;
    }
  }
  const stato: Stato = modifica > 0 ? 'modifica' : consulta > 0 ? 'consulta' : 'nessuno';
  return { stato, modifica, consulta, totale: colonna.voci.length };
}
