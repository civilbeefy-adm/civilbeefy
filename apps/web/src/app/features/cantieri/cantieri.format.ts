import { EsitoSemaforo } from './semaforo';

const DATA = new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short', year: 'numeric' });
const PERCENTUALE = new Intl.NumberFormat('it-IT', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
const COMPATTO = new Intl.NumberFormat('it-IT', { notation: 'compact', maximumFractionDigits: 1 });

/** Data `AAAA-MM-GG` in forma leggibile («12 mar 2026»), `null` se manca. */
export function dataLeggibile(iso: string | null | undefined): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? '');
  return m ? DATA.format(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12)) : null;
}

/** Importo in euro in forma breve per gli spazi stretti (es. «1,8 Mln €»). */
export function euroBreve(valore: number): string {
  return `${COMPATTO.format(valore)} €`;
}

/** Scostamento dei costi con segno, es. «+7,2%», oppure `null` se non calcolabile. */
export function testoScostamento(esito: EsitoSemaforo): string | null {
  const s = esito.scostamentoCosti;
  if (s === null) {
    return null;
  }
  return `${s > 0 ? '+' : s < 0 ? '−' : ''}${PERCENTUALE.format(Math.abs(s))}%`;
}

/** Riga sui tempi: ritardo, conclusione o scadenza prevista, secondo lo stato del cantiere. */
export function testoTempi(stato: string, fine: string | null, esito: EsitoSemaforo): string {
  if (stato === 'closed') {
    return 'Concluso';
  }
  if (esito.giorniRitardo > 0) {
    return `${esito.giorniRitardo} ${esito.giorniRitardo === 1 ? 'giorno' : 'giorni'} di ritardo`;
  }
  const data = dataLeggibile(fine);
  return data ? `Fine prevista ${data}` : 'Fine non indicata';
}
