/**
 * Contabilità attiva (voce 1.17c): tipi dei documenti verso il committente e regole pure (stato dell'incasso, filtri,
 * totali). Stessi campi di `GET /api/active-documents`.
 */
export type TipoDocumento = 'sal' | 'invoice' | 'economy_list' | 'settlement' | 'reserve';

export const ETICHETTE_TIPO: Record<TipoDocumento, string> = {
  sal: 'SAL',
  invoice: 'Fattura',
  economy_list: 'Lista in economia',
  settlement: 'Accordo bonario',
  reserve: 'Riserva',
};

export const ICONE_TIPO: Record<TipoDocumento, string> = {
  sal: 'request_quote',
  invoice: 'receipt_long',
  economy_list: 'checklist',
  settlement: 'handshake',
  reserve: 'gavel',
};

/** Tipi che vede e prepara chi non ha `accounting:approve` (il capocantiere). */
export const TIPI_CAPOCANTIERE: readonly TipoDocumento[] = ['sal', 'economy_list'];

export interface DocumentoAttivo {
  id: string;
  siteId: string;
  kind: TipoDocumento;
  number: string;
  docDate: string;
  amount: number;
  vatRate: number | null;
  description: string | null;
  client: string | null;
  salId: string | null;
  dueDate: string | null;
  collected: boolean;
  collectedOn: string | null;
  requestedAmount: number | null;
  settledReserves: string[];
  settledAmount: number | null;
  version: number;
}

export type DatiDocumento = Omit<DocumentoAttivo, 'id' | 'version' | 'collected' | 'settledAmount'>;

export function datiDocumento(d: DocumentoAttivo): DatiDocumento {
  return {
    siteId: d.siteId,
    kind: d.kind,
    number: d.number,
    docDate: d.docDate,
    amount: d.amount,
    vatRate: d.vatRate,
    description: d.description,
    client: d.client,
    salId: d.salId,
    dueDate: d.dueDate,
    collectedOn: d.collectedOn,
    requestedAmount: d.requestedAmount,
    settledReserves: [...d.settledReserves],
  };
}

/** SAL, fatture e accordi si incassano; liste in economia (sommate al SAL) e riserve no. */
export function incassabile(kind: TipoDocumento): boolean {
  return kind === 'sal' || kind === 'invoice' || kind === 'settlement';
}

export type StatoIncasso = 'da-incassare' | 'scaduto' | 'incassato' | null;

export function statoIncasso(d: DocumentoAttivo, oggi: string): StatoIncasso {
  if (!incassabile(d.kind)) return null;
  if (d.collectedOn) return 'incassato';
  return d.dueDate && d.dueDate < oggi ? 'scaduto' : 'da-incassare';
}

export type FiltroAttiva = 'da-incassare' | 'scadute' | 'incassate' | 'tutte';

export const FILTRI_ATTIVA: { chiave: FiltroAttiva; etichetta: string }[] = [
  { chiave: 'da-incassare', etichetta: 'Da incassare' },
  { chiave: 'scadute', etichetta: 'Scadute' },
  { chiave: 'incassate', etichetta: 'Incassate' },
  { chiave: 'tutte', etichetta: 'Tutte' },
];

/** «Da incassare» comprende anche le scadute: sono ancora da incassare. */
export function nelFiltro(d: DocumentoAttivo, filtro: FiltroAttiva, oggi: string): boolean {
  const s = statoIncasso(d, oggi);
  switch (filtro) {
    case 'da-incassare':
      return s === 'da-incassare' || s === 'scaduto';
    case 'scadute':
      return s === 'scaduto';
    case 'incassate':
      return s === 'incassato';
    default:
      return true;
  }
}

/** Importo IVA compresa (l'IVA è facoltativa). */
export function ivato(d: Pick<DocumentoAttivo, 'amount' | 'vatRate'>): number {
  return arrotonda(d.amount * (1 + (d.vatRate ?? 0) / 100));
}

/** Somma delle liste in economia collegate a ciascun SAL (regola 9: si sommano al SAL). */
export function listePerSal(documenti: readonly DocumentoAttivo[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const d of documenti) {
    if (d.kind === 'economy_list' && d.salId) {
      m.set(d.salId, arrotonda((m.get(d.salId) ?? 0) + d.amount));
    }
  }
  return m;
}

/** Accordo bonario che chiude una riserva, se c'è. */
export function accordoDi(
  riserva: Pick<DocumentoAttivo, 'id'>,
  documenti: readonly DocumentoAttivo[],
): DocumentoAttivo | undefined {
  return documenti.find((d) => d.kind === 'settlement' && d.settledReserves.includes(riserva.id));
}

export interface TotaliAttiva {
  /** SAL più liste in economia collegate. */
  contabilizzato: number;
  daIncassare: number;
  scaduto: number;
  incassato: number;
  riserveAperte: number;
}

export function totaliAttiva(documenti: readonly DocumentoAttivo[], oggi: string): TotaliAttiva {
  const t: TotaliAttiva = {
    contabilizzato: 0,
    daIncassare: 0,
    scaduto: 0,
    incassato: 0,
    riserveAperte: 0,
  };
  for (const d of documenti) {
    if (d.kind === 'sal' || d.kind === 'economy_list') t.contabilizzato += d.amount;
    if (d.kind === 'reserve' && !accordoDi(d, documenti)) t.riserveAperte += d.requestedAmount ?? 0;
    // Gli incassi seguono le fatture se ci sono, altrimenti i SAL: qui si sommano tutti i documenti incassabili
    // così come registrati, IVA compresa.
    const s = statoIncasso(d, oggi);
    if (s === 'incassato') t.incassato += ivato(d);
    else if (s === 'scaduto') {
      t.scaduto += ivato(d);
      t.daIncassare += ivato(d);
    } else if (s === 'da-incassare') t.daIncassare += ivato(d);
  }
  return {
    contabilizzato: arrotonda(t.contabilizzato),
    daIncassare: arrotonda(t.daIncassare),
    scaduto: arrotonda(t.scaduto),
    incassato: arrotonda(t.incassato),
    riserveAperte: arrotonda(t.riserveAperte),
  };
}

/** Prossimo numero proposto per un tipo: il massimo numerico più uno (i numeri sono testo, es. «12/2026»). */
export function prossimoNumeroDocumento(
  documenti: readonly DocumentoAttivo[],
  siteId: string,
  kind: TipoDocumento,
): string {
  const numeri = documenti
    .filter((d) => d.siteId === siteId && d.kind === kind)
    .map((d) => parseInt(d.number, 10))
    .filter((n) => Number.isFinite(n));
  return String(numeri.length ? Math.max(...numeri) + 1 : 1);
}

/** Data ISO più n giorni (per la scadenza scritta come «… giorni»). */
export function piuGiorni(data: string, giorni: number): string {
  const [a, m, g] = data.split('-').map(Number);
  const d = new Date(Date.UTC(a, m - 1, g + giorni));
  return d.toISOString().slice(0, 10);
}

/** Giorni tra due date ISO (b − a). */
export function giorniTra(a: string, b: string): number {
  const ms = Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`);
  return Math.round(ms / 86_400_000);
}

export function arrotonda(v: number): number {
  return Math.round(v * 100) / 100;
}
