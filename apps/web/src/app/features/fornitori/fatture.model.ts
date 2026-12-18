/**
 * Fatture di manutenzione dei mezzi (voce 1.16e, docs/moduli/fornitori.md, decisioni 5 e 9–12): tipi e regole pure.
 * Una fattura ha una riga per mezzo; il totale è la somma degli imponibili delle righe.
 */

export type TipoIntervento = 'ordinary' | 'repair' | 'inspection' | 'tyres' | 'other';

export const TIPI_INTERVENTO: readonly {
  valore: TipoIntervento;
  etichetta: string;
  icona: string;
}[] = [
  { valore: 'ordinary', etichetta: 'Tagliando', icona: 'oil_barrel' },
  { valore: 'repair', etichetta: 'Riparazione', icona: 'build' },
  { valore: 'inspection', etichetta: 'Revisione o verifica', icona: 'fact_check' },
  { valore: 'tyres', etichetta: 'Pneumatici o cingoli', icona: 'tire_repair' },
  { valore: 'other', etichetta: 'Altro', icona: 'more_horiz' },
];

export function etichettaTipo(t: string): string {
  return TIPI_INTERVENTO.find((x) => x.valore === t)?.etichetta ?? 'Altro';
}

export interface RigaFattura {
  id: string;
  equipmentId: string;
  kind: TipoIntervento;
  description: string;
  taxableAmount: number | null;
  /** Segnalazione aperta del mezzo che questa riga chiude (decisione 12). */
  reportId: string | null;
  /** Aggiorna la «prossima manutenzione» del mezzo. */
  nextMaintenanceDue: string | null;
}

export interface FatturaManutenzione {
  id: string;
  supplierName: string;
  invoiceNumber: string | null;
  invoiceDate: string;
  lines: RigaFattura[];
  total: number;
  notes: string | null;
  createdAt?: string;
  version?: number;
}

export type DatiFattura = Pick<
  FatturaManutenzione,
  'supplierName' | 'invoiceNumber' | 'invoiceDate' | 'lines' | 'notes'
>;

/** Riga «Manutenzioni» della scheda del mezzo; `taxableAmount` null per chi non ha la voce (decisione 10). */
export interface VoceManutenzione {
  invoiceId: string;
  invoiceDate: string;
  supplierName: string;
  invoiceNumber: string | null;
  kind: TipoIntervento;
  description: string;
  taxableAmount: number | null;
}

export interface SegnalazioneAperta {
  id: string;
  equipmentId: string;
  kind: string;
  description: string;
  createdAt: string;
}

/** Ciò che l'IA ha letto dalla fattura (`POST /api/equipment-maintenance-invoices/read`). */
export interface LetturaFattura {
  supplierName: string | null;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  lines: {
    equipmentId: string | null;
    /** Il mezzo come scritto in fattura, quando non si è trovato nel parco. */
    equipmentText: string | null;
    kind: TipoIntervento;
    description: string;
    taxableAmount: number | null;
  }[];
}

export function totale(righe: readonly Pick<RigaFattura, 'taxableAmount'>[]): number {
  return Math.round(righe.reduce((s, r) => s + (r.taxableAmount ?? 0), 0) * 100) / 100;
}

/** Riga del modulo: come `RigaFattura`, con il mezzo ancora da scegliere e quanto ha letto l'IA. */
export interface RigaModulo extends Omit<RigaFattura, 'equipmentId'> {
  equipmentId: string | null;
  /** Il mezzo letto in fattura e non trovato nel parco: la persona lo sceglie. */
  mezzoLetto: string | null;
}

/**
 * Il modulo dopo la lettura: i dati già scritti restano, quelli vuoti si riempiono; le righe lette prendono il posto
 * delle righe ancora vuote (senza mezzo né descrizione) e si aggiungono alle altre.
 */
export function applicaLettura(
  modulo: { supplierName: string; invoiceNumber: string; invoiceDate: string; righe: RigaModulo[] },
  letto: LetturaFattura,
  nuovoId: () => string,
): { supplierName: string; invoiceNumber: string; invoiceDate: string; righe: RigaModulo[] } {
  const piene = modulo.righe.filter((r) => r.equipmentId || r.description.trim());
  const lette: RigaModulo[] = letto.lines.map((l) => ({
    id: nuovoId(),
    equipmentId: l.equipmentId,
    mezzoLetto: l.equipmentId ? null : l.equipmentText,
    kind: l.kind,
    description: l.description,
    taxableAmount: l.taxableAmount,
    reportId: null,
    nextMaintenanceDue: null,
  }));
  const righe = [...piene, ...lette];
  return {
    supplierName: modulo.supplierName.trim() || letto.supplierName || '',
    invoiceNumber: modulo.invoiceNumber.trim() || letto.invoiceNumber || '',
    invoiceDate: modulo.invoiceDate || letto.invoiceDate || '',
    righe: righe.length > 0 ? righe : modulo.righe,
  };
}

/** Il primo problema che impedisce di salvare, o null. */
export function problemaModulo(m: {
  supplierName: string;
  invoiceDate: string;
  righe: readonly RigaModulo[];
}): string | null {
  if (!m.supplierName.trim()) return 'Scrivi il fornitore.';
  if (!m.invoiceDate) return 'Scegli la data della fattura.';
  if (m.righe.length === 0) return 'Aggiungi almeno una riga.';
  const i = m.righe.findIndex((r) => !r.equipmentId);
  if (i >= 0) return `Riga ${i + 1}: scegli il mezzo.`;
  const j = m.righe.findIndex((r) => !r.description.trim());
  if (j >= 0) return `Riga ${j + 1}: scrivi cosa è stato fatto.`;
  const k = m.righe.findIndex((r) => r.taxableAmount != null && r.taxableAmount < 0);
  if (k >= 0) return `Riga ${k + 1}: l'imponibile non può essere negativo.`;
  return null;
}
