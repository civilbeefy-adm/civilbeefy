/**
 * Calendario lavorativo di un cantiere (voce 1.10c): giorni della settimana lavorati, festività nazionali italiane e
 * chiusure (ferie, maltempo). Tutte le date sono `AAAA-MM-GG`; i giorni della settimana seguono ISO (1 = lunedì … 7 = domenica).
 */
export interface Chiusura {
  from: string;
  to: string;
  label: string;
}

export interface Calendario {
  workDays: number[];
  nationalHolidays: boolean;
  closures: Chiusura[];
}

export const CALENDARIO_PREDEFINITO: Calendario = {
  workDays: [1, 2, 3, 4, 5],
  nationalHolidays: true,
  closures: [],
};

const due = (n: number) => String(n).padStart(2, '0');

export function formatta(d: Date): string {
  return `${d.getFullYear()}-${due(d.getMonth() + 1)}-${due(d.getDate())}`;
}

/** Mezzogiorno locale: nessuno slittamento per il cambio dell'ora. */
export function daStringa(giorno: string): Date {
  const [a, m, g] = giorno.split('-').map(Number);
  return new Date(a, m - 1, g, 12);
}

export function sommaGiorni(giorno: string, n: number): string {
  const d = daStringa(giorno);
  d.setDate(d.getDate() + n);
  return formatta(d);
}

/** Giorni di calendario tra due date (negativo se la seconda precede la prima). */
export function giorniTra(da: string, a: string): number {
  return Math.round((daStringa(a).getTime() - daStringa(da).getTime()) / 86_400_000);
}

/** Giorno della settimana ISO: 1 = lunedì … 7 = domenica. */
export function giornoSettimana(giorno: string): number {
  const g = daStringa(giorno).getDay();
  return g === 0 ? 7 : g;
}

/** Domenica di Pasqua (algoritmo anonimo gregoriano). */
function pasqua(anno: number): Date {
  const a = anno % 19;
  const b = Math.floor(anno / 100);
  const c = anno % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mese = Math.floor((h + l - 7 * m + 114) / 31);
  const giorno = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(anno, mese - 1, giorno, 12);
}

/** Festività nazionali italiane dell'anno, compreso il lunedì di Pasqua. */
export function festiviNazionali(anno: number): Set<string> {
  const fissi = [
    '01-01',
    '01-06',
    '04-25',
    '05-01',
    '06-02',
    '08-15',
    '11-01',
    '12-08',
    '12-25',
    '12-26',
  ];
  const festivi = new Set(fissi.map((f) => `${anno}-${f}`));
  const pasquetta = pasqua(anno);
  pasquetta.setDate(pasquetta.getDate() + 1);
  festivi.add(formatta(pasquetta));
  return festivi;
}

const cache = new Map<number, Set<string>>();

function festivi(anno: number): Set<string> {
  let s = cache.get(anno);
  if (!s) {
    s = festiviNazionali(anno);
    cache.set(anno, s);
  }
  return s;
}

export function eLavorativo(cal: Calendario, giorno: string): boolean {
  if (!cal.workDays.includes(giornoSettimana(giorno))) {
    return false;
  }
  if (cal.nationalHolidays && festivi(Number(giorno.slice(0, 4))).has(giorno)) {
    return false;
  }
  return !cal.closures.some((c) => giorno >= c.from && giorno <= c.to);
}

/** Primo giorno lavorativo dal giorno dato (compreso). Con un calendario senza giorni lavorativi restituisce il giorno dato. */
export function dalLavorativo(cal: Calendario, giorno: string, verso: 1 | -1 = 1): string {
  if (cal.workDays.length === 0) {
    return giorno;
  }
  let g = giorno;
  for (let i = 0; i < 3660 && !eLavorativo(cal, g); i++) {
    g = sommaGiorni(g, verso);
  }
  return g;
}

/** Sposta di `n` giorni lavorativi (anche negativi) a partire da un giorno lavorativo. */
export function aggiungiLavorativi(cal: Calendario, giorno: string, n: number): string {
  let g = dalLavorativo(cal, giorno);
  const verso = n < 0 ? -1 : 1;
  for (let restanti = Math.abs(n); restanti > 0; restanti--) {
    g = dalLavorativo(cal, sommaGiorni(g, verso), verso);
  }
  return g;
}

/** Giorni lavorativi compresi tra due date, estremi inclusi (0 se nessuno). */
export function lavorativiTra(cal: Calendario, inizio: string, fine: string): number {
  let n = 0;
  for (let g = inizio; g <= fine; g = sommaGiorni(g, 1)) {
    if (eLavorativo(cal, g)) {
      n++;
    }
  }
  return n;
}
