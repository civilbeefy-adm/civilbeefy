/**
 * In italiano Intl non separa le migliaia sotto 10.000 («5600,00 €» accanto a «54.000,00 €»): `useGrouping: 'always'`
 * le separa sempre. È un'opzione ES2023 che i tipi del target ES2022 non conoscono ancora, da qui il cast.
 */
export const MIGLIAIA_SEMPRE = { useGrouping: 'always' } as unknown as Intl.NumberFormatOptions;

const FORMATO = new Intl.NumberFormat('it-IT', {
  style: 'currency',
  currency: 'EUR',
  ...MIGLIAIA_SEMPRE,
});

/** Importo in euro con il formato italiano (non richiede i dati di locale di Angular). */
export function euro(value: number): string {
  return FORMATO.format(value);
}
