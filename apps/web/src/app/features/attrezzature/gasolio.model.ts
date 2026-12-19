/** Registro gasolio (voce 1.16d): cisterne di cantiere, carichi, rifornimenti dei mezzi e travasi (voce 1.16i). */

export type TipoMovimento = 'load' | 'refuel' | 'transfer';

/** Sotto questa quota della capacità la cisterna è da ricaricare (come nella Beta). */
export const SOGLIA_RISERVA = 0.2;

export interface Cisterna {
  id: string;
  siteId: string;
  name: string;
  capacityLiters: number;
  /** Giacenza calcolata dal server (carichi meno rifornimenti); in locale si ricalcola dai movimenti. */
  stockLiters: number;
  notes: string | null;
  version: number;
}

export interface MovimentoGasolio {
  id: string;
  tankId: string;
  siteId: string;
  kind: TipoMovimento;
  movementDate: string;
  liters: number;
  /** Solo per i travasi: la cisterna in cui entra il gasolio (stesso cantiere). */
  targetTankId?: string | null;
  /** Solo per i rifornimenti: il mezzo e la lettura del contaore. */
  equipmentId: string | null;
  hourMeter: number | null;
  /** Solo per i carichi, e solo a chi vede i costi: fornitore e prezzo al litro. */
  supplier: string | null;
  unitPrice: number | null;
  notes: string | null;
  updatedBy?: string | null;
  version: number;
}

/** Litri che il movimento aggiunge (positivi) o toglie (negativi) alla cisterna; zero se non la riguarda. */
export function effetto(m: MovimentoGasolio, tankId: string): number {
  if (m.kind === 'transfer' && m.targetTankId === tankId) return m.liters;
  if (m.tankId !== tankId) return 0;
  return m.kind === 'load' ? m.liters : -m.liters;
}

/** Giacenza di una cisterna dai movimenti: carichi e travasi in arrivo meno rifornimenti e travasi in uscita. */
export function giacenza(tankId: string, movimenti: readonly MovimentoGasolio[]): number {
  const litri = movimenti.reduce((s, m) => s + effetto(m, tankId), 0);
  return Math.round(litri * 10) / 10;
}

export function quota(c: Pick<Cisterna, 'capacityLiters' | 'stockLiters'>): number {
  return c.capacityLiters > 0 ? Math.min(1, Math.max(0, c.stockLiters / c.capacityLiters)) : 0;
}

export function inRiserva(c: Pick<Cisterna, 'capacityLiters' | 'stockLiters'>): boolean {
  return quota(c) < SOGLIA_RISERVA;
}

export interface ConsumoMezzo {
  equipmentId: string;
  /** Litri dati al mezzo in tutto (tutti i rifornimenti). */
  litri: number;
  rifornimenti: number;
  /** Litri all'ora dal contaore, escluso il primo rifornimento; `null` se servono altre letture. */
  litriOra: number | null;
}

/**
 * Consumo medio di ogni mezzo, come nella Beta: litri dati dopo il primo rifornimento con lettura del contaore, fino
 * all'ultimo con lettura, diviso le ore tra le due letture. Il primo non conta: è il gasolio che c'era prima.
 */
export function consumi(movimenti: readonly MovimentoGasolio[]): ConsumoMezzo[] {
  const perMezzo = new Map<string, MovimentoGasolio[]>();
  for (const m of movimenti) {
    if (m.kind === 'refuel' && m.equipmentId) {
      perMezzo.set(m.equipmentId, [...(perMezzo.get(m.equipmentId) ?? []), m]);
    }
  }
  return [...perMezzo.entries()].map(([equipmentId, lista]) => {
    const ordinati = [...lista].sort(
      (a, b) =>
        a.movementDate.localeCompare(b.movementDate) || (a.hourMeter ?? 0) - (b.hourMeter ?? 0),
    );
    const primo = ordinati.findIndex((m) => m.hourMeter != null);
    const ultimo = ordinati.map((m) => m.hourMeter != null).lastIndexOf(true);
    let litriOra: number | null = null;
    if (primo >= 0 && ultimo > primo) {
      const ore = (ordinati[ultimo].hourMeter ?? 0) - (ordinati[primo].hourMeter ?? 0);
      // Tutti i litri dati dopo la prima lettura, fino all'ultima compresa (anche quelli senza contaore).
      const litri = ordinati.slice(primo + 1, ultimo + 1).reduce((s, m) => s + m.liters, 0);
      litriOra = ore > 0 ? Math.round((litri / ore) * 10) / 10 : null;
    }
    return {
      equipmentId,
      litri: Math.round(lista.reduce((s, m) => s + m.liters, 0) * 10) / 10,
      rifornimenti: lista.length,
      litriOra,
    };
  });
}

/** Litri con il separatore italiano (1.240,5). */
export function litri(v: number): string {
  return `${v.toLocaleString('it-IT', { maximumFractionDigits: 1 })} l`;
}
