/**
 * Semaforo di un cantiere (voce 1.9): due indicatori, costi e tempi, e lo stato complessivo, che è il peggiore dei
 * due. Funzioni pure: il risultato dipende solo dai dati del cantiere e dalla data di oggi.
 */
export type Livello = 'ok' | 'attenzione' | 'critico';

export interface SogliePredefinite {
  costiAttenzione: number;
  costiCritico: number;
  ritardoAttenzione: number;
  ritardoCritico: number;
}

/** Soglie di partenza: costi +5% / +10% oltre il previsto, ritardo 7 / 15 giorni. */
export const SOGLIE: SogliePredefinite = {
  costiAttenzione: 5,
  costiCritico: 10,
  ritardoAttenzione: 7,
  ritardoCritico: 15,
};

export interface DatiSemaforo {
  status: string;
  bidCost: number;
  costsManual: number;
  progress: number;
  endDate: string | null;
  thresholds?: Record<string, unknown> | null;
}

export interface EsitoSemaforo {
  costi: Livello;
  tempi: Livello;
  complessivo: Livello | 'chiuso';
  /** Scostamento dei costi sul previsto in proporzione all'avanzamento, in %; `null` se non calcolabile. */
  scostamentoCosti: number | null;
  giorniRitardo: number;
}

const ORDINE: Livello[] = ['ok', 'attenzione', 'critico'];

export function soglie(t?: Record<string, unknown> | null): SogliePredefinite {
  const n = (chiave: string, predefinito: number) => {
    const v = Number(t?.[chiave]);
    return t?.[chiave] !== undefined &&
      t?.[chiave] !== null &&
      t?.[chiave] !== '' &&
      Number.isFinite(v) &&
      v >= 0
      ? v
      : predefinito;
  };
  return {
    costiAttenzione: n('costiAttenzione', SOGLIE.costiAttenzione),
    costiCritico: n('costiCritico', SOGLIE.costiCritico),
    ritardoAttenzione: n('ritardoAttenzione', SOGLIE.ritardoAttenzione),
    ritardoCritico: n('ritardoCritico', SOGLIE.ritardoCritico),
  };
}

function livello(valore: number, attenzione: number, critico: number): Livello {
  return valore > critico ? 'critico' : valore > attenzione ? 'attenzione' : 'ok';
}

/** Giorni interi tra due date `AAAA-MM-GG` (a - b), calcolati in UTC per non risentire dell'ora legale. */
export function giorniTra(a: string, b: string): number {
  return Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000);
}

export function oggiIso(adesso = new Date()): string {
  const m = String(adesso.getMonth() + 1).padStart(2, '0');
  const g = String(adesso.getDate()).padStart(2, '0');
  return `${adesso.getFullYear()}-${m}-${g}`;
}

export function calcolaSemaforo(c: DatiSemaforo, oggi: string = oggiIso()): EsitoSemaforo {
  const s = soglie(c.thresholds);
  // Costi: si confrontano con la quota del costo di gara corrispondente all'avanzamento.
  const atteso = (c.bidCost * c.progress) / 100;
  const scostamentoCosti = atteso > 0 ? ((c.costsManual - atteso) / atteso) * 100 : null;
  const costi =
    scostamentoCosti === null ? 'ok' : livello(scostamentoCosti, s.costiAttenzione, s.costiCritico);
  // Tempi: giorni oltre la fine prevista di un cantiere non ancora concluso.
  const giorniRitardo =
    c.endDate && c.progress < 100 && c.status !== 'closed'
      ? Math.max(0, giorniTra(oggi, c.endDate))
      : 0;
  const tempi = livello(giorniRitardo, s.ritardoAttenzione, s.ritardoCritico);
  const peggiore = ORDINE[Math.max(ORDINE.indexOf(costi), ORDINE.indexOf(tempi))];
  return {
    costi,
    tempi,
    complessivo: c.status === 'closed' ? 'chiuso' : peggiore,
    scostamentoCosti,
    giorniRitardo,
  };
}

export const ETICHETTE_LIVELLO: Record<Livello | 'chiuso', string> = {
  ok: 'In regola',
  attenzione: 'Attenzione',
  critico: 'Critico',
  chiuso: 'Chiuso',
};
