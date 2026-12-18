import { MIGLIAIA_SEMPRE } from '../../../shared/euro';
const EURO = new Intl.NumberFormat('it-IT', {
  style: 'currency',
  currency: 'EUR',
  maximumFractionDigits: 0,
  ...MIGLIAIA_SEMPRE,
});
const ORE = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 1 });

export const euro = (v: number | null | undefined): string => (v == null ? '—' : EURO.format(v));
export const ore = (v: number | null | undefined): string =>
  v == null ? '—' : `${ORE.format(v)} h`;

/** Data `AAAA-MM-GG` come «12 dic». */
export function giornoBreve(iso: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString('it-IT', {
    day: 'numeric',
    month: 'short',
  });
}

/** Mese `AAAA-MM` come «dic». */
export function meseBreve(mese: string): string {
  return new Date(`${mese}-01T00:00:00`).toLocaleDateString('it-IT', { month: 'short' });
}

/** Oggi in `AAAA-MM-GG`, ora locale. */
export function oggiIso(adesso = new Date()): string {
  const m = String(adesso.getMonth() + 1).padStart(2, '0');
  const g = String(adesso.getDate()).padStart(2, '0');
  return `${adesso.getFullYear()}-${m}-${g}`;
}
