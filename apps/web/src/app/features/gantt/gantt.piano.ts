import { Attivita, Collegamento } from './gantt.service';
import { durataGiorni } from './gantt.date';

/** Livelli massimi di sottoattività sotto una radice (come nel backend, `PianoAttivita`). */
export const PROFONDITA_MASSIMA = 5;

export function figliDi(lista: readonly Attivita[], id: string): Attivita[] {
  return lista.filter((a) => a.parentId === id);
}

export function discendenti(lista: readonly Attivita[], id: string): Set<string> {
  const trovati = new Set<string>();
  const da = [id];
  while (da.length > 0) {
    const corrente = da.pop()!;
    for (const f of figliDi(lista, corrente)) {
      if (!trovati.has(f.id)) {
        trovati.add(f.id);
        da.push(f.id);
      }
    }
  }
  return trovati;
}

/** Livelli di antenati di un'attività (0 = radice). */
export function livello(lista: readonly Attivita[], id: string): number {
  const per = new Map(lista.map((a) => [a.id, a]));
  let n = 0;
  let corrente = per.get(id)?.parentId ?? null;
  const visti = new Set<string>();
  while (corrente && !visti.has(corrente)) {
    visti.add(corrente);
    n++;
    corrente = per.get(corrente)?.parentId ?? null;
  }
  return n;
}

/**
 * Attività in cui si può mettere `id`: non una milestone, non lei stessa né una sua discendente, e senza superare
 * la profondità massima.
 */
export function padriPossibili(lista: readonly Attivita[], id: string | null): Attivita[] {
  const esclusi = id ? discendenti(lista, id) : new Set<string>();
  return lista.filter(
    (a) => !a.milestone && a.id !== id && !esclusi.has(a.id) && livello(lista, a.id) + 1 < PROFONDITA_MASSIMA,
  );
}

/** Date e avanzamento dei raggruppamenti calcolati dai figli, dal più profondo al più alto (come fa il server). */
export function conGruppiCalcolati(lista: readonly Attivita[]): Attivita[] {
  const per = new Map(lista.map((a) => [a.id, { ...a }]));
  const conFigli = lista.filter((a) => lista.some((f) => f.parentId === a.id));
  conFigli.sort((x, y) => livello(lista, y.id) - livello(lista, x.id));
  for (const g of conFigli) {
    const figli = [...per.values()].filter((f) => f.parentId === g.id);
    let inizio = figli[0].startDate;
    let fine = figli[0].endDate;
    let peso = 0;
    let somma = 0;
    for (const f of figli) {
      inizio = f.startDate < inizio ? f.startDate : inizio;
      fine = f.endDate > fine ? f.endDate : fine;
      const giorni = durataGiorni(f.startDate, f.endDate);
      peso += giorni;
      somma += giorni * f.progress;
    }
    const gruppo = per.get(g.id)!;
    gruppo.startDate = inizio;
    gruppo.endDate = fine;
    gruppo.progress = peso === 0 ? 0 : Math.round(somma / peso);
  }
  return lista.map((a) => per.get(a.id)!);
}

/** True se aggiungere a `id` queste precedenti chiuderebbe un ciclo di dipendenze. */
export function chiudeUnCiclo(lista: readonly Attivita[], id: string, nuove: readonly Collegamento[]): boolean {
  const per = new Map(lista.map((a) => [a.id, a]));
  const da = nuove.map((c) => c.id);
  const visitate = new Set<string>();
  while (da.length > 0) {
    const u = da.pop()!;
    if (u === id) {
      return true;
    }
    if (visitate.has(u)) {
      continue;
    }
    visitate.add(u);
    for (const c of per.get(u)?.links ?? []) {
      da.push(c.id);
    }
  }
  return false;
}

/** Attività con figli: un raggruppamento. */
export function eRaggruppamento(lista: readonly Attivita[], id: string): boolean {
  return lista.some((a) => a.parentId === id);
}
