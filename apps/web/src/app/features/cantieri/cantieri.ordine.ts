import { Cantiere } from './cantieri.service';
import { Livello } from './semaforo';

export type ChiaveOrdine = 'gravita' | 'nome' | 'codice' | 'avanzamento' | 'importo';
export type Direzione = 'asc' | 'desc';

export const ETICHETTE_ORDINE: Record<ChiaveOrdine, string> = {
  gravita: 'Semaforo',
  nome: 'Nome',
  codice: 'Codice',
  avanzamento: 'Avanzamento',
  importo: 'Importo',
};

export interface RigaCantiere {
  c: Cantiere;
  esito: { complessivo: Livello | 'chiuso' };
}

const GRAVITA: Record<Livello | 'chiuso', number> = { critico: 0, attenzione: 1, ok: 2, chiuso: 3 };

const confronta = (a: string, b: string): number =>
  a.localeCompare(b, 'it', { sensitivity: 'base', numeric: true });

/**
 * Ordina le righe (copia). A parità si usa il nome e poi l'id, così l'ordine è stabile.
 * `asc` sul semaforo = dai più critici; i cantieri senza codice restano in fondo in entrambe le direzioni.
 */
export function ordina<T extends RigaCantiere>(
  righe: readonly T[],
  chiave: ChiaveOrdine,
  direzione: Direzione,
): T[] {
  const segno = direzione === 'asc' ? 1 : -1;
  const principale = (a: T, b: T): number => {
    switch (chiave) {
      case 'gravita':
        return GRAVITA[a.esito.complessivo] - GRAVITA[b.esito.complessivo];
      case 'nome':
        return confronta(a.c.name, b.c.name);
      case 'codice':
        return confronta(a.c.code, b.c.code);
      case 'avanzamento':
        return a.c.progress - b.c.progress;
      case 'importo':
        return Number(a.c.amount) - Number(b.c.amount);
    }
  };
  return [...righe].sort((a, b) => {
    if (chiave === 'codice' && (!a.c.code || !b.c.code) && a.c.code !== b.c.code) {
      return a.c.code ? -1 : 1;
    }
    return (
      segno * principale(a, b) || confronta(a.c.name, b.c.name) || a.c.id.localeCompare(b.c.id)
    );
  });
}
