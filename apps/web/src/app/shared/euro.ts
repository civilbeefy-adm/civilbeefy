const FORMATO = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' });

/** Importo in euro con il formato italiano (non richiede i dati di locale di Angular). */
export function euro(value: number): string {
  return FORMATO.format(value);
}
