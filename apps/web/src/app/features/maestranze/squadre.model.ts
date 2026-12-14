/** Squadra di cantiere come la restituisce `GET /api/squads` (voce 1.12m). */
export interface Squadra {
  id: string;
  siteId: string;
  name: string;
  /** Nullo finché non si sceglie chi guida la squadra (voce 1.12p). */
  leaderId: string | null;
  active: boolean;
  notes: string | null;
  version: number;
}

/** Campi modificabili: è anche il corpo di `PUT /api/squads/{id}`. */
export type DatiSquadra = Omit<Squadra, 'id' | 'version'>;

export type RuoloMembro = 'leader' | 'worker';

/** Periodo di appartenenza come lo restituisce `GET /api/squad-members`. */
export interface MembroSquadra {
  id: string;
  squadId: string;
  workerId: string;
  validFrom: string;
  validUntil: string | null;
  role: RuoloMembro;
  version: number;
}

export type DatiMembro = Omit<MembroSquadra, 'id' | 'version'>;

export type StatoPeriodo = 'in-corso' | 'futuro' | 'chiuso';

/** Cantiere con le sue squadre, nell'ordine in cui la pagina le mostra. */
export interface GruppoCantiere {
  siteId: string;
  squadre: Squadra[];
}

/** Giorno `yyyy-MM-dd` spostato di `n` giorni (calcolo a mezzogiorno locale: nessuno slittamento per il fuso). */
export function spostaGiorno(iso: string, n: number): string {
  const [a, m, g] = iso.split('-').map(Number);
  const d = new Date(a, m - 1, g + n, 12);
  const p = (x: number) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function statoPeriodo(m: MembroSquadra, oggi: string): StatoPeriodo {
  if (m.validFrom > oggi) return 'futuro';
  if (m.validUntil !== null && m.validUntil < oggi) return 'chiuso';
  return 'in-corso';
}

/** Vero se il periodo copre il giorno (estremi compresi; senza fine è aperto). */
export function attivoIl(m: MembroSquadra, giorno: string): boolean {
  return m.validFrom <= giorno && (m.validUntil === null || m.validUntil >= giorno);
}

/** Periodi di una squadra: in corso e futuri per primi (il caposquadra in testa), poi lo storico dal più recente. */
export function periodiDi(membri: MembroSquadra[], squadId: string, oggi: string): MembroSquadra[] {
  const rango = (m: MembroSquadra) =>
    statoPeriodo(m, oggi) === 'chiuso' ? 2 : m.role === 'leader' ? 0 : 1;
  return membri
    .filter((m) => m.squadId === squadId)
    .sort((a, b) => rango(a) - rango(b) || b.validFrom.localeCompare(a.validFrom));
}

/** Numero di persone in squadra oggi. */
export function contaAttivi(membri: MembroSquadra[], squadId: string, oggi: string): number {
  return membri.filter((m) => m.squadId === squadId && attivoIl(m, oggi)).length;
}

/**
 * Periodo della stessa persona che si sovrappone a `da`–`a` (fine vuota = senza fine), se c'è. Il server rifiuta
 * con 409: qui serve a dirlo prima, anche offline. `escludi` è il periodo che si sta modificando.
 */
export function sovrapposto(
  membri: MembroSquadra[],
  workerId: string,
  da: string,
  a: string | null,
  escludi: string[] = [],
): MembroSquadra | undefined {
  return membri.find(
    (m) =>
      m.workerId === workerId &&
      !escludi.includes(m.id) &&
      m.validFrom <= (a ?? '9999-12-31') &&
      (m.validUntil ?? '9999-12-31') >= da,
  );
}

/** Squadre per cantiere: prima le attive, poi per nome; i cantieri seguono l'ordine di `ordineCantieri`. */
export function raggruppaPerCantiere(
  squadre: Squadra[],
  ordineCantieri: string[],
): GruppoCantiere[] {
  const perCantiere = new Map<string, Squadra[]>();
  for (const s of squadre) {
    perCantiere.set(s.siteId, [...(perCantiere.get(s.siteId) ?? []), s]);
  }
  const noti = ordineCantieri.filter((id) => perCantiere.has(id));
  const altri = [...perCantiere.keys()].filter((id) => !ordineCantieri.includes(id));
  return [...noti, ...altri].map((siteId) => ({
    siteId,
    squadre: perCantiere
      .get(siteId)!
      .sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, 'it')),
  }));
}

const FORMATO_DATA = new Intl.DateTimeFormat('it-IT', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

/** `yyyy-MM-dd` come data italiana (`gg/mm/aaaa`), a mezzogiorno locale: nessuno slittamento per il fuso. */
export function dataItaliana(iso: string): string {
  const [a, m, g] = iso.split('-').map(Number);
  return FORMATO_DATA.format(new Date(a, m - 1, g, 12));
}

/**
 * Le persone della ditta attive e libere: nessun periodo in corso o futuro in una squadra, questa o un'altra (una
 * persona sta in una sola squadra al giorno). Sono le sole che si propongono quando si aggiunge qualcuno a una squadra.
 */
export function personeLibere<T extends { id: string; kind: string; active: boolean }>(
  persone: T[],
  membri: MembroSquadra[],
  oggi: string,
): T[] {
  const occupate = new Set(
    membri.filter((m) => statoPeriodo(m, oggi) !== 'chiuso').map((m) => m.workerId),
  );
  return persone.filter((p) => p.kind === 'company' && p.active && !occupate.has(p.id));
}
