/** Conversioni tra le date `AAAA-MM-GG` dell'API e i secondi Unix (a mezzanotte locale) usati da ngx-gantt. */

export function giornoInSecondi(giorno: string): number {
  const [a, m, g] = giorno.split('-').map(Number);
  return new Date(a, m - 1, g).getTime() / 1000;
}

export function secondiInGiorno(secondi: number): string {
  const d = new Date(secondi * 1000);
  const due = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${due(d.getMonth() + 1)}-${due(d.getDate())}`;
}

/** Giorni di calendario compresi tra le due date, estremi inclusi. */
export function durataGiorni(inizio: string, fine: string): number {
  return Math.round((giornoInSecondi(fine) - giornoInSecondi(inizio)) / 86400) + 1;
}
