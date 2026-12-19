import { ColonnaElenco, FiltroElenco } from '../../shared/elenco/elenco.component';
import { datiMancanti } from './cantieri.completezza';
import { ordina } from './cantieri.ordine';
import { Cantiere } from './cantieri.service';
import { EsitoSemaforo, calcolaSemaforo } from './semaforo';

/** Una riga dell'elenco: il cantiere con il suo semaforo. L'`id` serve al componente condiviso (ADR 0068). */
export interface RigaElencoCantiere {
  id: string;
  c: Cantiere;
  esito: EsitoSemaforo;
}

const GRAVITA = { critico: 0, attenzione: 1, ok: 2, chiuso: 3 } as const;

/** I cantieri con il semaforo, già nell'ordine iniziale: dai più critici (poi per nome). */
export function righeCantieri(cantieri: readonly Cantiere[], oggi?: string): RigaElencoCantiere[] {
  const righe = cantieri.map((c) => ({ id: c.id, c, esito: calcolaSemaforo(c, oggi) }));
  return ordina(righe, 'gravita', 'asc');
}

/** Filtri a chip: il semaforo, più «Sospesi» e «Da completare» (prima erano il filtro per stato). */
export const FILTRI_CANTIERI: FiltroElenco<RigaElencoCantiere>[] = [
  { chiave: '', etichetta: 'Tutti', prova: () => true },
  { chiave: 'critico', etichetta: 'Critico', prova: (r) => r.esito.complessivo === 'critico' },
  {
    chiave: 'attenzione',
    etichetta: 'Attenzione',
    prova: (r) => r.esito.complessivo === 'attenzione',
  },
  { chiave: 'ok', etichetta: 'In regola', prova: (r) => r.esito.complessivo === 'ok' },
  { chiave: 'sospesi', etichetta: 'Sospesi', prova: (r) => r.c.status === 'suspended' },
  { chiave: 'incompleti', etichetta: 'Da completare', prova: (r) => datiMancanti(r.c).length > 0 },
  { chiave: 'chiuso', etichetta: 'Chiusi', prova: (r) => r.esito.complessivo === 'chiuso' },
];

export const COLONNE_CANTIERI: ColonnaElenco<RigaElencoCantiere>[] = [
  { chiave: 'semaforo', etichetta: 'Semaforo', ordina: (r) => GRAVITA[r.esito.complessivo] },
  { chiave: 'nome', etichetta: 'Cantiere', ordina: (r) => r.c.name },
  { chiave: 'avanzamento', etichetta: 'Avanzamento', ordina: (r) => r.c.progress },
  { chiave: 'costi', etichetta: 'Costi' },
  { chiave: 'importo', etichetta: 'Importo', numerica: true, ordina: (r) => Number(r.c.amount) },
];

export const cercaCantiere = (r: RigaElencoCantiere, testo: string): boolean => {
  const q = testo.toLocaleLowerCase('it');
  return [r.c.code, r.c.name, r.c.client ?? ''].some((v) => v.toLocaleLowerCase('it').includes(q));
};
