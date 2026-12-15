/** Registro gasolio (voce 1.16d): cisterne di cantiere, carichi e rifornimenti dei mezzi. */

export type TipoMovimento = 'load' | 'refuel';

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

/** Giacenza di una cisterna dai movimenti: carichi meno rifornimenti (al decimo di litro). */
export function giacenza(tankId: string, movimenti: readonly MovimentoGasolio[]): number {
  const litri = movimenti
    .filter((m) => m.tankId === tankId)
    .reduce((s, m) => s + (m.kind === 'load' ? m.liters : -m.liters), 0);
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
 * Consumo medio di ogni mezzo, come nella Beta: dal secondo rifornimento in poi, litri dati diviso le ore segnate dal
 * contaore tra il primo e l'ultimo rifornimento con lettura. Il primo non conta: è il gasolio che c'era prima.
 */
export function consumi(movimenti: readonly MovimentoGasolio[]): ConsumoMezzo[] {
  const perMezzo = new Map<string, MovimentoGasolio[]>();
  for (const m of movimenti) {
    if (m.kind === 'refuel' && m.equipmentId) {
      perMezzo.set(m.equipmentId, [...(perMezzo.get(m.equipmentId) ?? []), m]);
    }
  }
  return [...perMezzo.entries()].map(([equipmentId, lista]) => {
    const letti = lista
      .filter((m) => m.hourMeter != null)
      .sort(
        (a, b) =>
          a.movementDate.localeCompare(b.movementDate) || (a.hourMeter ?? 0) - (b.hourMeter ?? 0),
      );
    let litriOra: number | null = null;
    if (letti.length >= 2) {
      const ore = (letti[letti.length - 1].hourMeter ?? 0) - (letti[0].hourMeter ?? 0);
      const litri = letti.slice(1).reduce((s, m) => s + m.liters, 0);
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
