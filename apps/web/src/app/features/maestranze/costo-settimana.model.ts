import { TipoPersona } from './personale.service';
import { giornoIso, lunedi } from './ore.service';

/** Stato del foglio di un giorno: la persona ha inviato le ore (uguali o cambiate dal capocantiere) o no. */
export type StatoFoglio = 'same' | 'different' | 'no_sheet';

/** Un giorno con ore, come lo restituisce `GET /api/work-hours/costs` (voce 1.12h). */
export interface GiornoCosto {
  date: string;
  hours: number | null;
  cigHours: number | null;
  sheet: StatoFoglio;
  confirmed: boolean;
  cost: number | null;
}

export interface PersonaCosto {
  workerId: string;
  kind: TipoPersona;
  firstName: string;
  lastName: string;
  qualification: string | null;
  companyName: string | null;
  /** Costo orario di oggi; 0 se non è stato inserito nell'elenco personale (allora `cost` è vuoto). */
  hourlyCost: number | null;
  days: GiornoCosto[];
  hours: number;
  cigHours: number;
  cost: number | null;
}

export interface CostoSettimana {
  from: string;
  to: string;
  siteId: string;
  people: PersonaCosto[];
  totals: {
    hours: number;
    cigHours: number;
    cost: number;
    same: number;
    different: number;
    noSheet: number;
    /** Persone con ore ma senza costo orario: il costo totale non le comprende. */
    withoutCost: number;
  };
}

/** I sette giorni (lunedì-domenica) della settimana del giorno indicato. */
export function giorniDellaSettimana(giorno: string): string[] {
  const inizio = lunedi(giorno);
  return Array.from({ length: 7 }, (_, i) => giornoIso(inizio, i));
}

/** Le celle di una persona, una per giorno della settimana (vuota se quel giorno non ha ore). */
export function celleSettimana(p: PersonaCosto, giorni: string[]): (GiornoCosto | null)[] {
  const perGiorno = new Map(p.days.map((d) => [d.date, d]));
  return giorni.map((g) => perGiorno.get(g) ?? null);
}

const ETICHETTE_FOGLIO: Record<StatoFoglio, string> = {
  same: 'ore inviate e uguali',
  different: 'ore cambiate dal capocantiere',
  no_sheet: 'senza foglio, ore scritte dal capocantiere',
};

export function etichettaFoglio(s: StatoFoglio): string {
  return ETICHETTE_FOGLIO[s];
}

/** «dal 14 al 20 dicembre 2026» (con il mese anche sul primo giorno se cambia). */
export function etichettaSettimana(lunediIso: string): string {
  const inizio = new Date(`${lunediIso}T12:00:00`);
  const fine = new Date(`${giornoIso(lunediIso, 6)}T12:00:00`);
  const stessoMese = inizio.getMonth() === fine.getMonth();
  const primo = new Intl.DateTimeFormat(
    'it-IT',
    stessoMese ? { day: 'numeric' } : { day: 'numeric', month: 'long' },
  );
  const ultimo = new Intl.DateTimeFormat('it-IT', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  return `dal ${primo.format(inizio)} al ${ultimo.format(fine)}`;
}

/** CSV con separatore «;» (Excel in italiano): una riga per persona, ore per giorno, totali e costo. */
export function csvCosto(dati: CostoSettimana, giorni: string[]): string {
  const numero = (n: number | null | undefined) =>
    n == null ? '' : n.toLocaleString('it-IT', { maximumFractionDigits: 2, useGrouping: false });
  const testo = (s: string | null | undefined) => `"${(s ?? '').replace(/"/g, '""')}"`;
  const righe = [
    [
      'Cognome',
      'Nome',
      'Ditta',
      'Qualifica',
      ...giorni,
      'Ore',
      'Cassa integrazione',
      'Costo orario',
      'Costo',
    ]
      .map(testo)
      .join(';'),
    ...dati.people.map((p) =>
      [
        testo(p.lastName),
        testo(p.firstName),
        testo(p.companyName),
        testo(p.qualification),
        ...celleSettimana(p, giorni).map((c) => numero(c?.hours)),
        numero(p.hours),
        numero(p.cigHours),
        numero(p.hourlyCost),
        numero(p.cost),
      ].join(';'),
    ),
    [
      testo('Totale'),
      '',
      '',
      '',
      ...giorni.map(() => ''),
      numero(dati.totals.hours),
      numero(dati.totals.cigHours),
      '',
      numero(dati.totals.cost),
    ].join(';'),
  ];
  return righe.join('\r\n');
}
