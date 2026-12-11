import { EventoSal } from './contabilita.model';

/**
 * Situazione del cantiere «a tutto il…» (voce 1.17d). Il server dà i numeri automatici (A1, A4, P1: dal vivo in bozza,
 * fotografati alla conferma); i totali si compongono qui con le righe scritte a mano, con una funzione pura usata da
 * pagina, stampa ed Excel, così mostrano sempre gli stessi numeri anche offline.
 */
export type SezioneRiga = 'a2' | 'a3' | 'a4' | 'a5' | 'p1e1' | 'p1e2' | 'p2' | 'p3' | 'p4';

export type StatoStima = 'estimate' | 'provisional' | 'final';

export const ETICHETTE_STIMA: Record<StatoStima, string> = {
  estimate: 'Stima',
  provisional: 'Provvisorio',
  final: 'Definitivo',
};

export interface DefinizioneSezione {
  sezione: SezioneRiga;
  titolo: string;
  aiuto: string;
  /** Colonne della tabella da mostrare oltre a descrizione e importo. */
  campi: ('fornitore' | 'fattura' | 'tipo' | 'stato' | 'calcolo')[];
}

export const SEZIONI: Record<SezioneRiga, DefinizioneSezione> = {
  a2: {
    sezione: 'a2',
    titolo: 'A2 Lavori eseguiti non contabilizzati',
    aiuto: 'SIL stimato dall’ultimo SAL alla data della situazione, economie riconosciute.',
    campi: ['stato'],
  },
  a3: {
    sezione: 'a3',
    titolo: 'A3 Materiali a piè d’opera',
    aiuto: 'Materiali in cantiere non ancora posati: fornitore, fattura, importo.',
    campi: ['fornitore', 'fattura'],
  },
  a4: {
    sezione: 'a4',
    titolo: 'A4 Riserve, maggiori oneri, caro prezzi',
    aiuto: 'Stima di quanto si recupera, oltre agli accordi bonari già chiusi.',
    campi: ['stato'],
  },
  a5: { sezione: 'a5', titolo: 'A5 Varie', aiuto: 'Altri ricavi.', campi: [] },
  p1e1: {
    sezione: 'p1e1',
    titolo: 'Rettifica p1e1 · costi da distribuire in %',
    aiuto:
      'Costi già in P1 che valgono per tutta la commessa (es. impianto cantiere): si toglie la parte non ancora maturata.',
    campi: [],
  },
  p1e2: {
    sezione: 'p1e2',
    titolo: 'Rettifica p1e2 · costi futuri da imputare in %',
    aiuto:
      'Costi che arriveranno (collaudi, campo base, ripiegamento): si aggiunge la quota maturata.',
    campi: ['calcolo', 'stato'],
  },
  p2: {
    sezione: 'p2',
    titolo: 'P2 Costi pervenuti',
    aiuto: 'Fatture provvisorie o definitive non ancora nei costi industriali.',
    campi: ['fornitore', 'fattura', 'tipo', 'stato'],
  },
  p3: {
    sezione: 'p3',
    titolo: 'P3 Costi sostenuti da pervenire',
    aiuto: 'Polizze, noli, acconti, fornitori del mese non ancora fatturati.',
    campi: ['fornitore', 'tipo', 'stato'],
  },
  p4: {
    sezione: 'p4',
    titolo: 'P4 Varie e stime',
    aiuto: 'Mezzi, manodopera, carburante, costi di sede distribuiti sulle commesse.',
    campi: ['calcolo', 'tipo', 'stato'],
  },
};

export const SEZIONI_RICAVI: readonly SezioneRiga[] = ['a2', 'a3', 'a4', 'a5'];
export const SEZIONI_COSTI: readonly SezioneRiga[] = ['p2', 'p3', 'p4'];

export interface RigaSituazione {
  id: string;
  section: SezioneRiga;
  description: string;
  amount: number;
  supplier: string | null;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  costType: string | null;
  competence: string | null;
  estimateState: StatoStima | null;
  quantityA: number | null;
  quantityB: number | null;
  days: number | null;
  dailyRate: number | null;
  note: string | null;
}

export interface PeriodoSg {
  label: string | null;
  /** Ultimo anno del periodo; null per l'ultimo («e seguenti»). */
  toYear: number | null;
  pct: number;
}

export interface FigureSituazione {
  siteId: string;
  asOf: string;
  site: {
    code: string;
    name: string;
    client: string | null;
    amount: number;
    overheadPct: number | null;
  };
  a1: number;
  a1Rows: {
    id: string;
    number: string;
    date: string;
    amount: number;
    economyLists: number;
    total: number;
  }[];
  a4: number;
  a4Rows: { id: string; number: string; date: string; amount: number }[];
  openReservesRequested: number;
  p1: number;
  p1ByCategory: Record<string, number>;
  p1UpToYear: Record<string, number>;
  p1Warnings: string[];
  computedAt: string;
}

export interface Situazione {
  id: string;
  siteId: string;
  asOf: string;
  companySharePct: number;
  variations: number;
  advance: number;
  overheadPeriods: PeriodoSg[];
  bidProfit: number | null;
  itemIds: Record<string, string>;
  status: 'draft' | 'confirmed';
  confirmedBy: string | null;
  confirmedAt: string | null;
  snapshot: FigureSituazione | null;
  rows: RigaSituazione[];
  log: EventoSal[];
  version: number;
}

export type DatiSituazione = Pick<
  Situazione,
  | 'siteId'
  | 'asOf'
  | 'companySharePct'
  | 'variations'
  | 'advance'
  | 'overheadPeriods'
  | 'bidProfit'
  | 'itemIds'
  | 'status'
  | 'rows'
>;

export function datiSituazione(s: Situazione): DatiSituazione {
  return {
    siteId: s.siteId,
    asOf: s.asOf,
    companySharePct: s.companySharePct,
    variations: s.variations,
    advance: s.advance,
    overheadPeriods: s.overheadPeriods.map((p) => ({ ...p })),
    bidProfit: s.bidProfit,
    itemIds: { ...s.itemIds },
    status: s.status,
    rows: s.rows.map((r) => ({ ...r })),
  };
}

/** Anni di confine delle spese generali per periodo (servono al server per dividere P1). */
export function anniDiConfine(periodi: readonly PeriodoSg[]): number[] {
  return periodi.map((p) => p.toYear).filter((a): a is number => a != null);
}

/** Importo di una riga di stima: N° × n° × giorni × €/giorno, se ci sono giorni e tariffa. */
export function importoStima(
  r: Pick<RigaSituazione, 'quantityA' | 'quantityB' | 'days' | 'dailyRate' | 'amount'>,
): number {
  if (r.days == null || r.dailyRate == null) return r.amount;
  return arrotonda((r.quantityA ?? 1) * (r.quantityB ?? 1) * r.days * r.dailyRate);
}

export interface Colonna {
  totA: number;
  totP: number;
  /** C: spese generali in € e percentuale media risultante. */
  sg: number;
  sgPct: number;
  totD: number;
  utile: number;
  utilePct: number | null;
  margine: number;
  marginePct: number | null;
}

export interface CalcoloSituazione {
  contratto: number;
  perizie: number;
  totaleAppalto: number;
  quotaPct: number;
  quotaImpresa: number;
  anticipazione: number;
  lavoriEseguiti: number;
  /** Lavori eseguiti / quota impresa (0–1, non limitato: oltre 1 il contratto è superato). */
  avanzamento: number;
  daEseguire: number;
  a1: number;
  a2: number;
  a3: number;
  a4Auto: number;
  a4Mano: number;
  a4: number;
  a5: number;
  p1: number;
  /** Rettifiche in € (p1e1 negativa: toglie la parte non maturata; p1e2 positiva: aggiunge la quota maturata). */
  rettificaE1: number;
  rettificaE2: number;
  p2: number;
  p3: number;
  p4: number;
  contabile: Colonna;
  rettificata: Colonna;
  utileGara: number | null;
}

function somma(righe: readonly RigaSituazione[], sezione: SezioneRiga): number {
  return arrotonda(
    righe.filter((r) => r.section === sezione).reduce((t, r) => t + importoStima(r), 0),
  );
}

/**
 * Totali della situazione. Spese generali: senza periodi, SG % del cantiere su TOT P; con i periodi, P1 si divide per
 * anno (P1 fino al 31/12 degli anni di confine, dal server) e righe manuali e rettifiche stanno nell'ultimo periodo.
 */
export function calcolaSituazione(
  s: Pick<
    Situazione,
    'companySharePct' | 'variations' | 'advance' | 'overheadPeriods' | 'bidProfit' | 'rows'
  >,
  f: FigureSituazione,
): CalcoloSituazione {
  const contratto = f.site.amount ?? 0;
  const perizie = s.variations ?? 0;
  const totaleAppalto = arrotonda(contratto + perizie);
  const quotaPct = s.companySharePct ?? 100;
  const quotaImpresa = arrotonda((totaleAppalto * quotaPct) / 100);
  const a2 = somma(s.rows, 'a2');
  const lavoriEseguiti = arrotonda(f.a1 + a2);
  const avanzamento = quotaImpresa > 0 ? lavoriEseguiti / quotaImpresa : 0;
  const av = Math.min(Math.max(avanzamento, 0), 1);
  const a3 = somma(s.rows, 'a3');
  const a4Mano = somma(s.rows, 'a4');
  const a5 = somma(s.rows, 'a5');
  const a4 = arrotonda(f.a4 + a4Mano);
  const totA = arrotonda(f.a1 + a2 + a3 + a4 + a5);
  const p2 = somma(s.rows, 'p2');
  const p3 = somma(s.rows, 'p3');
  const p4 = somma(s.rows, 'p4');
  const rettificaE1 = arrotonda(somma(s.rows, 'p1e1') * (av - 1));
  const rettificaE2 = arrotonda(somma(s.rows, 'p1e2') * av);

  const colonna = (rettifiche: number): Colonna => {
    const totP = arrotonda(f.p1 + rettifiche + p2 + p3 + p4);
    const sg = speseGenerali(s.overheadPeriods, f, totP);
    const totD = arrotonda(totP + sg);
    const utile = arrotonda(totA - totD);
    const margine = arrotonda(totA - totP);
    return {
      totA,
      totP,
      sg,
      sgPct: totP !== 0 ? (sg / totP) * 100 : 0,
      totD,
      utile,
      utilePct: totA !== 0 ? (utile / totA) * 100 : null,
      margine,
      marginePct: totA !== 0 ? (margine / totA) * 100 : null,
    };
  };

  return {
    contratto,
    perizie,
    totaleAppalto,
    quotaPct,
    quotaImpresa,
    anticipazione: s.advance ?? 0,
    lavoriEseguiti,
    avanzamento,
    daEseguire: arrotonda(quotaImpresa - lavoriEseguiti),
    a1: f.a1,
    a2,
    a3,
    a4Auto: f.a4,
    a4Mano,
    a4,
    a5,
    p1: f.p1,
    rettificaE1,
    rettificaE2,
    p2,
    p3,
    p4,
    contabile: colonna(0),
    rettificata: colonna(rettificaE1 + rettificaE2),
    utileGara: s.bidProfit,
  };
}

function speseGenerali(periodi: readonly PeriodoSg[], f: FigureSituazione, totP: number): number {
  if (periodi.length === 0) return arrotonda((totP * (f.site.overheadPct ?? 0)) / 100);
  let sg = 0;
  let prima = 0;
  for (const p of periodi) {
    if (p.toYear == null) {
      // Ultimo periodo: il resto di P1 e tutto ciò che non è P1 (righe a mano e rettifiche).
      sg += ((totP - prima) * p.pct) / 100;
    } else {
      const fino = f.p1UpToYear[String(p.toYear)] ?? 0;
      sg += ((fino - prima) * p.pct) / 100;
      prima = fino;
    }
  }
  return arrotonda(sg);
}

/** Codice automatico dell'allegato: `<commessa>_a2a` per una riga, `<commessa>_P1` per la voce intera. */
export function codiceRiga(commessa: string, sezione: SezioneRiga, indice: number): string {
  return `${commessa}_${sezione}${lettera(indice)}`;
}

export function codiceVoce(commessa: string, voce: string): string {
  return `${commessa}_${voce.toUpperCase()}`;
}

function lettera(i: number): string {
  let s = '';
  let n = i;
  do {
    s = String.fromCharCode(97 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return s;
}

/** Utile % delle situazioni confermate, dalla più vecchia, per il grafico dello storico (colonna rettificata). */
export function andamentoUtile(
  situazioni: readonly Situazione[],
): { id: string; asOf: string; pct: number | null }[] {
  return situazioni
    .filter((s) => s.status === 'confirmed' && s.snapshot)
    .sort((a, b) => a.asOf.localeCompare(b.asOf))
    .map((s) => ({
      id: s.id,
      asOf: s.asOf,
      pct: calcolaSituazione(s, s.snapshot!).rettificata.utilePct,
    }));
}

export function percentuale(v: number | null | undefined, decimali = 1): string {
  if (v == null || !Number.isFinite(v)) return '—';
  return `${v.toLocaleString('it-IT', { minimumFractionDigits: decimali, maximumFractionDigits: decimali })} %`;
}

function arrotonda(v: number): number {
  return Math.round(v * 100) / 100;
}
