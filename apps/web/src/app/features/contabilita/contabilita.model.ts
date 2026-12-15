/**
 * Contabilità (voci 1.17a-b): tipi delle API, etichette e regole pure (importi scritti come operazioni, importo del
 * SAL proposto dal progressivo, numero del SAL successivo, periodi, file CSV per Excel). Nessuna dipendenza da Angular,
 * così le regole si provano con test semplici.
 */

export type Categoria = 'labour' | 'subcontract' | 'materials' | 'equipment' | 'other';

export const CATEGORIE: readonly Categoria[] = [
  'labour',
  'subcontract',
  'materials',
  'equipment',
  'other',
];

export const ETICHETTE_CATEGORIA: Record<Categoria, string> = {
  labour: 'Manodopera della ditta',
  subcontract: 'Subappalto e cottimo',
  materials: 'Materiali',
  equipment: 'Attrezzature e noli',
  other: 'Altri costi diretti',
};

export const ICONE_CATEGORIA: Record<Categoria, string> = {
  labour: 'engineering',
  subcontract: 'handshake',
  materials: 'inventory_2',
  equipment: 'agriculture',
  other: 'receipt_long',
};

/** Costo scritto a mano (`GET /api/site-costs`). */
export interface CostoCantiere {
  id: string;
  siteId: string;
  category: Categoria;
  description: string;
  amount: number;
  costDate: string;
  wbsTaskId: string | null;
  version: number;
}

export type DatiCosto = Omit<CostoCantiere, 'id' | 'version'>;

export type FonteRiga = 'hours' | 'sal' | 'ddt' | 'rental' | 'purchase' | 'fuel' | 'manual';

export interface RigaCosto {
  source: FonteRiga;
  refId: string | null;
  label: string;
  date: string | null;
  quantity: number | null;
  unit: string | null;
  unitCost: number | null;
  amount: number;
}

export interface CategoriaCosti {
  category: Categoria;
  total: number;
  rows: RigaCosto[];
}

/** Costi industriali calcolati dal server (`GET /api/accounting/industrial-costs`). */
export interface CostiIndustriali {
  siteId: string;
  from: string | null;
  to: string | null;
  categories: CategoriaCosti[];
  total: number;
  overheadPct: number | null;
  overhead: number;
  profitPct: number | null;
  profit: number;
  grandTotal: number;
  warnings: string[];
  notes: string[];
  computedAt: string;
}

/**
 * Dati del contratto della Contabilità (`GET /api/site-contract-data`): `id` è il cantiere; codice, nome e stato
 * servono a scegliere il cantiere anche a chi non ha l'elenco cantieri.
 */
export interface DatiContratto {
  id: string;
  code: string;
  name: string;
  status: string;
  /** Committente e importo del contratto dalla scheda cantiere (sola lettura). */
  client: string | null;
  amount: number | null;
  overheadPct: number | null;
  profitPct: number | null;
  paymentDays: number | null;
}

export interface Ripartizione {
  wbsTaskId: string;
  amount: number;
}

export interface VoceFornitura {
  deliveryNoteId: string | null;
  description: string | null;
  amount: number | null;
}

export interface EventoSal {
  action: 'created' | 'confirmed' | 'unlocked' | 'paid' | 'payment_cancelled';
  by: string;
  byName: string | null;
  at: string;
}

export type StatoSal = 'draft' | 'confirmed';

/** SAL di un subappaltatore (`GET /api/subcontract-sals`). */
export interface SalSubappalto {
  id: string;
  siteId: string;
  companyName: string;
  number: number;
  salDate: string;
  progressiveAmount: number | null;
  amount: number;
  retention: number;
  description: string | null;
  supplyAndInstall: boolean;
  status: StatoSal;
  confirmedBy: string | null;
  confirmedAt: string | null;
  paidOn: string | null;
  dueDate: string | null;
  splits: Ripartizione[];
  deliveryNotes: VoceFornitura[];
  log: EventoSal[];
  version: number;
}

/** Corpo di `PUT /api/subcontract-sals/{id}`. */
export type DatiSal = Pick<
  SalSubappalto,
  | 'siteId'
  | 'companyName'
  | 'number'
  | 'salDate'
  | 'progressiveAmount'
  | 'amount'
  | 'retention'
  | 'description'
  | 'supplyAndInstall'
  | 'status'
  | 'paidOn'
  | 'splits'
  | 'deliveryNotes'
>;

export function datiSal(s: SalSubappalto): DatiSal {
  return {
    siteId: s.siteId,
    companyName: s.companyName,
    number: s.number,
    salDate: s.salDate,
    progressiveAmount: s.progressiveAmount,
    amount: s.amount,
    retention: s.retention,
    description: s.description,
    supplyAndInstall: s.supplyAndInstall,
    status: s.status,
    paidOn: s.paidOn,
    splits: s.splits,
    deliveryNotes: s.deliveryNotes,
  };
}

export const ETICHETTE_EVENTO: Record<EventoSal['action'], string> = {
  created: 'Creato',
  confirmed: 'Confermato e bloccato',
  unlocked: 'Sbloccato',
  paid: 'Segnato pagato',
  payment_cancelled: 'Pagamento annullato',
};

/**
 * Legge un importo scritto come numero o come operazione (`12500+3200`, `1.250,50 - 300`, `3*450`), con la virgola
 * decimale italiana. Restituisce null se il testo non è un'operazione valida. Niente `eval`: un piccolo analizzatore
 * con + − × ÷ e parentesi.
 */
export function importoDaTesto(testo: string | null | undefined): number | null {
  if (testo == null) return null;
  const s = testo.replace(/\s+/g, '').replace(/€/g, '').replace(/×/g, '*').replace(/÷/g, '/');
  if (!s) return null;
  // Formato italiano: il punto separa le migliaia, la virgola i decimali (se c'è una virgola).
  // Senza virgola, un punto seguito da tre cifre (12.500) è il separatore delle migliaia.
  const normalizzato = s.includes(',')
    ? s.replace(/\./g, '').replace(/,/g, '.')
    : /\d\.\d{3}(?!\d)/.test(s) && !/\.\d{1,2}(?!\d)|\.\d{4,}/.test(s)
      ? s.replace(/\./g, '')
      : s;
  if (!/^[0-9+\-*/().]+$/.test(normalizzato)) return null;
  let i = 0;
  const leggiNumero = (): number | null => {
    const m = /^\d+(\.\d+)?|^\.\d+/.exec(normalizzato.slice(i));
    if (!m) return null;
    i += m[0].length;
    return Number(m[0]);
  };
  const fattore = (): number | null => {
    if (normalizzato[i] === '-') {
      i++;
      const v = fattore();
      return v == null ? null : -v;
    }
    if (normalizzato[i] === '+') {
      i++;
      return fattore();
    }
    if (normalizzato[i] === '(') {
      i++;
      const v = espressione();
      if (v == null || normalizzato[i] !== ')') return null;
      i++;
      return v;
    }
    return leggiNumero();
  };
  const termine = (): number | null => {
    let v = fattore();
    while (v != null && (normalizzato[i] === '*' || normalizzato[i] === '/')) {
      const op = normalizzato[i++];
      const d = fattore();
      if (d == null || (op === '/' && d === 0)) return null;
      v = op === '*' ? v * d : v / d;
    }
    return v;
  };
  const espressione = (): number | null => {
    let v = termine();
    while (v != null && (normalizzato[i] === '+' || normalizzato[i] === '-')) {
      const op = normalizzato[i++];
      const d = termine();
      if (d == null) return null;
      v = op === '+' ? v + d : v - d;
    }
    return v;
  };
  const risultato = espressione();
  if (risultato == null || i !== normalizzato.length || !Number.isFinite(risultato)) return null;
  return Math.round(risultato * 100) / 100;
}

const NUMERO = new Intl.NumberFormat('it-IT', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** Importo come testo modificabile, con la virgola decimale. */
export function testoImporto(v: number | null | undefined): string {
  return v == null ? '' : NUMERO.format(v);
}

/** SAL della stessa ditta e cantiere, escluso quello in modifica, dal più recente. */
export function precedenti(
  tutti: readonly SalSubappalto[],
  s: Pick<SalSubappalto, 'id' | 'siteId' | 'companyName'>,
) {
  const ditta = chiaveDitta(s.companyName);
  return tutti
    .filter((x) => x.id !== s.id && x.siteId === s.siteId && chiaveDitta(x.companyName) === ditta)
    .sort((a, b) => b.number - a.number);
}

/** Numero proposto per un nuovo SAL della ditta: il successivo all'ultimo. */
export function prossimoNumero(
  tutti: readonly SalSubappalto[],
  siteId: string,
  ditta: string,
): number {
  const ultimi = precedenti(tutti, { id: '', siteId, companyName: ditta });
  return ultimi.length ? ultimi[0].number + 1 : 1;
}

/**
 * Importo proposto per il SAL: il progressivo meno il progressivo del SAL precedente della stessa ditta (quello con il
 * numero più alto tra i minori di questo). Senza precedente, il progressivo intero.
 */
export function importoProposto(
  tutti: readonly SalSubappalto[],
  s: Pick<SalSubappalto, 'id' | 'siteId' | 'companyName' | 'number'>,
  progressivo: number,
): number {
  const prima = precedenti(tutti, s).find((x) => x.number < s.number);
  const base = prima ? (prima.progressiveAmount ?? 0) : 0;
  return Math.round((progressivo - base) * 100) / 100;
}

export function chiaveDitta(nome: string | null | undefined): string {
  return (nome ?? '').trim().toLocaleLowerCase('it');
}

/** Differenza ancora da ripartire sulle voci WBS (positiva se manca, negativa se si è ripartito troppo). */
export function daRipartire(
  importo: number,
  ripartizioni: readonly { amount: number | null }[],
): number {
  const fatto = ripartizioni.reduce((t, r) => t + (r.amount ?? 0), 0);
  return Math.round((importo - fatto) * 100) / 100;
}

/** Stato del SAL per i filtri dell'elenco. */
export function statoSal(s: SalSubappalto): 'da-confermare' | 'da-pagare' | 'pagato' {
  if (s.status !== 'confirmed') return 'da-confermare';
  return s.paidOn ? 'pagato' : 'da-pagare';
}

export function scaduto(s: SalSubappalto, oggi: string): boolean {
  return statoSal(s) === 'da-pagare' && !!s.dueDate && s.dueDate < oggi;
}

// ---- Periodo -------------------------------------------------------------------------------------------------

export interface Periodo {
  from: string | null;
  to: string | null;
}

function iso(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function oggiIso(oggi: Date = new Date()): string {
  return iso(oggi);
}

/** Il mese che contiene `data` (`yyyy-MM-dd`), spostato di `delta` mesi. */
export function mese(data: string, delta = 0): Periodo {
  const [a, m] = data.split('-').map(Number);
  const inizio = new Date(a, m - 1 + delta, 1);
  const fine = new Date(inizio.getFullYear(), inizio.getMonth() + 1, 0);
  return { from: iso(inizio), to: iso(fine) };
}

export function nomeMese(p: Periodo): string {
  if (!p.from) return '';
  const [a, m] = p.from.split('-').map(Number);
  const t = new Date(a, m - 1, 1).toLocaleDateString('it-IT', { month: 'long', year: 'numeric' });
  return t.charAt(0).toUpperCase() + t.slice(1);
}

export function dataIt(data: string | null | undefined): string {
  if (!data) return '—';
  const [a, m, g] = data.slice(0, 10).split('-');
  return `${g}/${m}/${a}`;
}

// ---- File per Excel (CSV con il punto e virgola, come le altre esportazioni) ----------------------------------

const CSV = (v: string | number | null | undefined) => {
  const t = v == null ? '' : typeof v === 'number' ? String(v).replace('.', ',') : v;
  return /[;"\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};

function righeCsv(righe: (string | number | null)[][]): string {
  return righe.map((r) => r.map(CSV).join(';')).join('\r\n') + '\r\n';
}

/** «Esporta in Excel» dei costi industriali: una riga per voce, con i totali per categoria e generali. */
export function csvCostiIndustriali(c: CostiIndustriali, cantiere: string): string {
  const righe: (string | number | null)[][] = [
    ['Costi industriali', cantiere],
    [
      'Periodo',
      c.from ? `dal ${dataIt(c.from)}` : "dall'inizio",
      c.to ? `al ${dataIt(c.to)}` : 'a oggi',
    ],
    [],
    ['Categoria', 'Voce', 'Data', 'Quantità', 'Unità', 'Costo unitario', 'Importo'],
  ];
  for (const cat of c.categories) {
    for (const r of cat.rows) {
      righe.push([
        ETICHETTE_CATEGORIA[cat.category],
        r.label,
        r.date ? dataIt(r.date) : '',
        r.quantity,
        r.unit === 'day' ? 'giorni' : r.unit,
        r.unitCost,
        r.amount,
      ]);
    }
    righe.push([
      `Totale ${ETICHETTE_CATEGORIA[cat.category].toLowerCase()}`,
      '',
      '',
      '',
      '',
      '',
      cat.total,
    ]);
  }
  righe.push([]);
  righe.push(['Totale costi industriali', '', '', '', '', '', c.total]);
  righe.push([`Spese generali (${c.overheadPct ?? 0} %)`, '', '', '', '', '', c.overhead]);
  righe.push([`Utile (${c.profitPct ?? 0} %)`, '', '', '', '', '', c.profit]);
  righe.push(['Totale generale', '', '', '', '', '', c.grandTotal]);
  return '﻿' + righeCsv(righe);
}

export const INTESTAZIONE_MODELLO = ['Data', 'Categoria', 'Descrizione', 'Importo'];

/** Modello Excel dei costi a mano: intestazione e due righe d'esempio da sostituire. */
export function csvModelloCosti(): string {
  return (
    '﻿' +
    righeCsv([
      INTESTAZIONE_MODELLO,
      ['15/11/2026', 'Altri costi diretti', 'Smaltimento macerie', 1250.5],
      ['30/11/2026', 'Materiali', 'Ferro acquistato al banco', 480],
    ])
  );
}

export interface RigaImportata {
  riga: number;
  dati: Omit<DatiCosto, 'siteId' | 'wbsTaskId'> | null;
  errore: string | null;
}

/** Categoria da testo libero: etichetta italiana o codice, ignorando maiuscole. Default «Altri costi diretti». */
function categoriaDaTesto(t: string): Categoria | null {
  const s = t.trim().toLocaleLowerCase('it');
  if (!s) return 'other';
  for (const c of CATEGORIE) {
    const e = ETICHETTE_CATEGORIA[c].toLocaleLowerCase('it');
    if (s === c || s === e || e.startsWith(s)) return c;
  }
  if (s.startsWith('manodopera')) return 'labour';
  if (s.startsWith('subappalt') || s.startsWith('cottim')) return 'subcontract';
  if (s.startsWith('material')) return 'materials';
  if (s.startsWith('attrezz') || s.startsWith('nol')) return 'equipment';
  if (s.startsWith('altr')) return 'other';
  return null;
}

/** Data da `gg/mm/aaaa`, `aaaa-mm-gg` o una data di Excel già letta. */
function dataDaCella(v: unknown): string | null {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return iso(v);
  const s = String(v ?? '').trim();
  let m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

/** Legge le righe del modello (prima riga = intestazione). Ogni riga è valida o porta il motivo dello scarto. */
export function righeDaModello(righe: unknown[][]): RigaImportata[] {
  const risultato: RigaImportata[] = [];
  righe.slice(1).forEach((r, i) => {
    const celle = r.map((c) => (c == null ? '' : c));
    if (celle.every((c) => String(c).trim() === '')) return;
    const n = i + 2;
    const costDate = dataDaCella(celle[0]);
    const category = categoriaDaTesto(String(celle[1] ?? ''));
    const description = String(celle[2] ?? '').trim();
    const amount =
      typeof celle[3] === 'number' ? (celle[3] as number) : importoDaTesto(String(celle[3] ?? ''));
    const errore = !costDate
      ? 'data mancante o non valida'
      : !category
        ? 'categoria sconosciuta'
        : !description
          ? 'descrizione mancante'
          : amount == null
            ? 'importo non valido'
            : null;
    risultato.push({
      riga: n,
      errore,
      dati: errore
        ? null
        : { costDate: costDate!, category: category!, description, amount: amount! },
    });
  });
  return risultato;
}
