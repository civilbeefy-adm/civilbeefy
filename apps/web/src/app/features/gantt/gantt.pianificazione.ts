import { Calendario, aggiungiLavorativi, dalLavorativo, lavorativiTra } from './gantt.calendario';
import { Attivita, Collegamento } from './gantt.service';

/** Nuove date di un'attività dopo il ricalcolo. */
export interface Spostamento {
  id: string;
  startDate: string;
  endDate: string;
}

/**
 * Attività che fanno parte del calcolo: quelle senza figli (milestone comprese). I raggruppamenti hanno date derivate
 * e i collegamenti da/verso un raggruppamento non vincolano nulla.
 */
function foglie(lista: readonly Attivita[]): Attivita[] {
  const conFigli = new Set(lista.map((a) => a.parentId).filter((p): p is string => !!p));
  return lista.filter((a) => !conFigli.has(a.id));
}

/** Durata in giorni lavorativi (almeno 1: una milestone o un'attività su un giorno non lavorativo contano 1). */
function durata(cal: Calendario, a: Attivita): number {
  return a.milestone ? 1 : Math.max(1, lavorativiTra(cal, a.startDate, a.endDate));
}

function fineDaInizio(cal: Calendario, inizio: string, giorni: number): string {
  return aggiungiLavorativi(cal, inizio, giorni - 1);
}

function inizioDaFine(cal: Calendario, fine: string, giorni: number): string {
  return aggiungiLavorativi(cal, dalLavorativo(cal, fine, -1), -(giorni - 1));
}

/** Attività in ordine tale che ogni precedente viene prima delle successive; `null` se i collegamenti formano un ciclo. */
function ordineTopologico(nodi: readonly Attivita[]): Attivita[] | null {
  const ids = new Set(nodi.map((n) => n.id));
  const mancanti = new Map(nodi.map((n) => [n.id, n.links.filter((l) => ids.has(l.id)).length]));
  const successive = new Map<string, string[]>();
  for (const n of nodi) {
    for (const l of n.links) {
      if (ids.has(l.id)) {
        successive.set(l.id, [...(successive.get(l.id) ?? []), n.id]);
      }
    }
  }
  const per = new Map(nodi.map((n) => [n.id, n]));
  const coda = nodi.filter((n) => mancanti.get(n.id) === 0).map((n) => n.id);
  const ordine: Attivita[] = [];
  while (coda.length > 0) {
    const id = coda.shift()!;
    ordine.push(per.get(id)!);
    for (const s of successive.get(id) ?? []) {
      mancanti.set(s, mancanti.get(s)! - 1);
      if (mancanti.get(s) === 0) {
        coda.push(s);
      }
    }
  }
  return ordine.length === nodi.length ? ordine : null;
}

/** Primo inizio consentito a `s` da un collegamento con la precedente `p` (date già aggiornate). */
function inizioMinimo(
  cal: Calendario,
  l: Collegamento,
  p: { startDate: string; endDate: string },
  giorni: number,
): string {
  switch (l.type) {
    case 'FS':
      return aggiungiLavorativi(cal, p.endDate, 1 + l.lag);
    case 'SS':
      return aggiungiLavorativi(cal, p.startDate, l.lag);
    case 'FF':
      return inizioDaFine(cal, aggiungiLavorativi(cal, p.endDate, l.lag), giorni);
    case 'SF':
      return inizioDaFine(cal, aggiungiLavorativi(cal, p.startDate, l.lag), giorni);
  }
}

/**
 * Ricalcolo delle successive: ogni attività inizia al più presto dopo i vincoli dei suoi collegamenti (tipo, ritardo in
 * giorni lavorativi). Si sposta solo in avanti, mai indietro: un'attività già più tarda del necessario resta dov'è.
 * Restituisce solo ciò che cambia, in ordine di calcolo; nessun cambiamento se i collegamenti formano un ciclo.
 */
export function ricalcolaSuccessive(lista: readonly Attivita[], cal: Calendario): Spostamento[] {
  const nodi = foglie(lista);
  const ordine = ordineTopologico(nodi);
  if (!ordine) {
    return [];
  }
  const date = new Map(nodi.map((n) => [n.id, { startDate: n.startDate, endDate: n.endDate }]));
  const cambiati: Spostamento[] = [];
  for (const n of ordine) {
    const giorni = durata(cal, n);
    let richiesto = '';
    for (const l of n.links) {
      const p = date.get(l.id);
      if (p) {
        const m = inizioMinimo(cal, l, p, giorni);
        richiesto = m > richiesto ? m : richiesto;
      }
    }
    const corrente = date.get(n.id)!;
    if (richiesto && corrente.startDate < richiesto) {
      const startDate = dalLavorativo(cal, richiesto);
      const endDate = n.milestone ? startDate : fineDaInizio(cal, startDate, giorni);
      date.set(n.id, { startDate, endDate });
      cambiati.push({ id: n.id, startDate, endDate });
    }
  }
  return cambiati;
}

/**
 * Percorso critico: attività collegate senza margine (slack zero) rispetto alla fine del progetto. Calcolo classico in
 * due passate su indici di giorni lavorativi; le attività senza precedenti partono dalla loro data.
 */
export function percorsoCritico(lista: readonly Attivita[], cal: Calendario): Set<string> {
  const nodi = foglie(lista);
  const ordine = ordineTopologico(nodi);
  if (!ordine || nodi.length === 0) {
    return new Set();
  }
  const base = dalLavorativo(
    cal,
    nodi.reduce((min, n) => (n.startDate < min ? n.startDate : min), nodi[0].startDate),
  );
  const indice = (giorno: string) => lavorativiTra(cal, base, dalLavorativo(cal, giorno)) - 1;
  const ids = new Set(nodi.map((n) => n.id));
  const d = new Map(nodi.map((n) => [n.id, durata(cal, n)]));
  const es = new Map<string, number>();
  const ef = new Map<string, number>();

  for (const n of ordine) {
    const giorni = d.get(n.id)!;
    let inizio = Number.NEGATIVE_INFINITY;
    for (const l of n.links) {
      if (!ids.has(l.id)) {
        continue;
      }
      const pes = es.get(l.id)!;
      const pef = ef.get(l.id)!;
      const minimo =
        l.type === 'FS'
          ? pef + 1 + l.lag
          : l.type === 'SS'
            ? pes + l.lag
            : l.type === 'FF'
              ? pef + l.lag - giorni + 1
              : pes + l.lag - giorni + 1;
      inizio = Math.max(inizio, minimo);
    }
    const start = Number.isFinite(inizio) ? inizio : indice(n.startDate);
    es.set(n.id, start);
    ef.set(n.id, start + giorni - 1);
  }

  const fineProgetto = Math.max(...ef.values());
  const lf = new Map(nodi.map((n) => [n.id, fineProgetto]));
  const ls = new Map<string, number>();
  const successive = new Map<string, { s: Attivita; l: Collegamento }[]>();
  const conCollegamenti = new Set<string>();
  for (const n of nodi) {
    for (const l of n.links) {
      if (ids.has(l.id)) {
        successive.set(l.id, [...(successive.get(l.id) ?? []), { s: n, l }]);
        conCollegamenti.add(n.id);
        conCollegamenti.add(l.id);
      }
    }
  }
  for (const n of [...ordine].reverse()) {
    const giorni = d.get(n.id)!;
    let tardiva = lf.get(n.id)!;
    for (const { s, l } of successive.get(n.id) ?? []) {
      const sls = ls.get(s.id)!;
      const slf = lf.get(s.id)!;
      const massimo =
        l.type === 'FS'
          ? sls - 1 - l.lag
          : l.type === 'SS'
            ? sls - l.lag + giorni - 1
            : l.type === 'FF'
              ? slf - l.lag
              : slf - l.lag + giorni - 1;
      tardiva = Math.min(tardiva, massimo);
    }
    lf.set(n.id, tardiva);
    ls.set(n.id, tardiva - giorni + 1);
  }
  return new Set(
    nodi
      .filter((n) => conCollegamenti.has(n.id) && ls.get(n.id)! - es.get(n.id)! === 0)
      .map((n) => n.id),
  );
}
