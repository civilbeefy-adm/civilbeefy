/** Tipi e regole pure del modulo Attrezzature (voci 1.16a-b): niente Angular, così si provano da soli. */

import {
  CALENDARIO_PREDEFINITO,
  Calendario,
  daStringa,
  eLavorativo,
  formatta,
  giornoSettimana,
  giorniTra,
  sommaGiorni,
} from '../gantt/gantt.calendario';

export type Origine = 'owned' | 'rented' | 'purchased';
/** Tariffa del noleggio: al giorno, a settimana (voce 1.16f) o al mese. */
export type UnitaNoleggio = 'day' | 'week' | 'month';
export type StatoMezzo = 'ok' | 'fault' | 'maintenance';
export type TipoSegnalazione = 'fault' | 'maintenance' | 'request';
export type StatoSegnalazione = 'open' | 'taken' | 'closed';

export const ETICHETTE_ORIGINE: Record<Origine, string> = {
  owned: 'Di proprietà',
  rented: 'A noleggio',
  purchased: 'Acquistata',
};

export const ETICHETTE_STATO_MEZZO: Record<StatoMezzo, string> = {
  ok: 'In ordine',
  fault: 'Guasta',
  maintenance: 'In manutenzione',
};

export const ETICHETTE_TIPO_SEGNALAZIONE: Record<TipoSegnalazione, string> = {
  fault: 'Guasto',
  maintenance: 'Manutenzione da fare',
  request: 'Intervento da richiedere',
};

export const ETICHETTE_STATO_SEGNALAZIONE: Record<StatoSegnalazione, string> = {
  open: 'Da gestire',
  taken: 'Presa in carico',
  closed: 'Chiusa',
};

/** Quantità di un'attrezzatura del parco su un cantiere. */
export interface Carico {
  id: string;
  equipmentId: string;
  siteId: string;
  quantity: number;
  version: number;
}

/** Attrezzatura come la restituisce `GET /api/equipment` (costi null per chi non li vede). */
export interface Attrezzatura {
  id: string;
  name: string;
  category: string | null;
  origin: Origine;
  detailed: boolean;
  serial: string | null;
  brandModel: string | null;
  quantity: number;
  hourlyCost: number | null;
  condition: StatoMezzo;
  inspectionDue: string | null;
  insuranceDue: string | null;
  maintenanceDue: string | null;
  siteId: string | null;
  supplier: string | null;
  rentalFrom: string | null;
  rentalTo: string | null;
  rentalRate: number | null;
  rentalRateUnit: UnitaNoleggio | null;
  returnedOn: string | null;
  purchaseDate: string | null;
  purchasePrice: number | null;
  soldOn: string | null;
  salePrice: number | null;
  saleNote: string | null;
  notes: string | null;
  assignments: Carico[];
  costsVisible: boolean;
  version: number;
}

/** Corpo di `PUT /api/equipment/{id}`: tutto tranne id, versione, carichi e visibilità dei costi. */
export type DatiAttrezzatura = Omit<
  Attrezzatura,
  'id' | 'version' | 'assignments' | 'costsVisible'
>;

/** Segnalazione come la restituisce `GET /api/equipment-reports`. */
export interface Segnalazione {
  id: string;
  equipmentId: string;
  siteId: string | null;
  kind: TipoSegnalazione;
  description: string;
  status: StatoSegnalazione;
  reportedBy: string;
  reportedByName: string | null;
  takenBy: string | null;
  takenAt: string | null;
  closedBy: string | null;
  closedAt: string | null;
  outcome: string | null;
  cost: number | null;
  conditionAfter: StatoMezzo | null;
  createdAt: string;
  version: number;
}

export type DatiSegnalazione = Pick<
  Segnalazione,
  | 'equipmentId'
  | 'siteId'
  | 'kind'
  | 'description'
  | 'status'
  | 'outcome'
  | 'cost'
  | 'conditionAfter'
>;

export const NUOVA: DatiAttrezzatura = {
  name: '',
  category: null,
  origin: 'owned',
  detailed: false,
  serial: null,
  brandModel: null,
  quantity: 1,
  hourlyCost: 0,
  condition: 'ok',
  inspectionDue: null,
  insuranceDue: null,
  maintenanceDue: null,
  siteId: null,
  supplier: null,
  rentalFrom: null,
  rentalTo: null,
  rentalRate: null,
  rentalRateUnit: 'day',
  returnedOn: null,
  purchaseDate: null,
  purchasePrice: null,
  soldOn: null,
  salePrice: null,
  saleNote: null,
  notes: null,
};

export function datiDi(a: Attrezzatura): DatiAttrezzatura {
  const {
    id: _id,
    version: _v,
    assignments: _c,
    costsVisible: _cv,
    tenantId: _t,
    ...dati
  } = a as Attrezzatura & { tenantId?: string };
  return dati;
}

/** Quante unità sono sui cantieri e quante restano libere nel parco. */
export function sulCantiere(a: Pick<Attrezzatura, 'assignments'>, siteId?: string): number {
  return a.assignments
    .filter((c) => !siteId || c.siteId === siteId)
    .reduce((s, c) => s + c.quantity, 0);
}

export function libere(a: Pick<Attrezzatura, 'assignments' | 'quantity'>): number {
  return Math.max(0, a.quantity - sulCantiere(a));
}

/** Fuori dagli elenchi attivi: venduta o noleggio restituito. */
export function dismessa(a: Pick<Attrezzatura, 'soldOn' | 'returnedOn'>): boolean {
  return !!a.soldOn || !!a.returnedOn;
}

/** Giorni da oggi a una data `yyyy-MM-dd` (negativi se passata). */
export function giorniA(iso: string, oggi: Date = new Date()): number {
  const [y, m, d] = iso.split('-').map(Number);
  const data = Date.UTC(y, m - 1, d);
  const base = Date.UTC(oggi.getFullYear(), oggi.getMonth(), oggi.getDate());
  return Math.round((data - base) / 86_400_000);
}

/** Soglia degli avvisi: una scadenza entro questi giorni compare come «in scadenza». */
export const GIORNI_AVVISO = 30;

export interface Scadenza {
  cosa: string;
  data: string;
  giorni: number;
  livello: 'scaduta' | 'vicina';
}

/** Scadenze da segnalare (scadute o entro `GIORNI_AVVISO`), la più urgente per prima. */
export function scadenze(a: Attrezzatura, oggi: Date = new Date()): Scadenza[] {
  if (dismessa(a)) {
    return [];
  }
  const voci: [string, string | null][] = [
    ['Revisione', a.inspectionDue],
    ['Assicurazione', a.insuranceDue],
    ['Manutenzione', a.maintenanceDue],
    ['Fine noleggio', a.origin === 'rented' ? a.rentalTo : null],
  ];
  return voci
    .filter((v): v is [string, string] => !!v[1])
    .map(([cosa, data]) => ({ cosa, data, giorni: giorniA(data, oggi) }))
    .filter((s) => s.giorni <= GIORNI_AVVISO)
    .map((s) => ({ ...s, livello: s.giorni < 0 ? ('scaduta' as const) : ('vicina' as const) }))
    .sort((x, y) => x.giorni - y.giorni);
}

/** Testo breve di una scadenza: «Revisione scaduta da 3 giorni», «Fine noleggio tra 5 giorni», «… oggi». */
export function testoScadenza(s: Scadenza): string {
  if (s.giorni === 0) return `${s.cosa} oggi`;
  if (s.giorni === 1) return `${s.cosa} domani`;
  if (s.giorni < 0) {
    const n = -s.giorni;
    return `${s.cosa} scaduta da ${n} ${n === 1 ? 'giorno' : 'giorni'}`;
  }
  return `${s.cosa} tra ${s.giorni} giorni`;
}

/** Etichette della tariffa del noleggio: «al giorno», «a settimana», «al mese». */
export const ETICHETTE_UNITA_NOLEGGIO: Record<UnitaNoleggio, string> = {
  day: 'al giorno',
  week: 'a settimana',
  month: 'al mese',
};

function lavorativi(cal: Calendario, dal: string, al: string): number {
  let n = 0;
  for (let g = dal; g <= al; g = sommaGiorni(g, 1)) {
    if (eLavorativo(cal, g)) n++;
  }
  return n;
}

/**
 * Costo di un noleggio dal giorno `dal` al giorno `al`, inclusi (voce 1.16f, decisione 26 di Alex): quello che
 * l'azienda paga, indipendente dalle ore. La tariffa si riporta al giorno lavorativo del calendario del cantiere
 * (al mese: ÷ giorni lavorativi del mese; a settimana, lunedì-domenica: ÷ giorni lavorativi della settimana; al
 * giorno: la tariffa stessa) e si conta per ogni giorno lavorativo. Un mese o una settimana senza giorni lavorativi
 * si conta a giorni di calendario. Stessa regola di `CostoNoleggio` nell'API.
 */
export function costoNoleggio(
  tariffa: number,
  unita: UnitaNoleggio | null,
  dal: string,
  al: string,
  cal: Calendario = CALENDARIO_PREDEFINITO,
): number {
  if (al < dal) return 0;
  if (unita !== 'month' && unita !== 'week') return tariffa * lavorativi(cal, dal, al);
  let totale = 0;
  let inizio =
    unita === 'month' ? `${dal.slice(0, 8)}01` : sommaGiorni(dal, 1 - giornoSettimana(dal));
  while (inizio <= al) {
    const d = daStringa(inizio);
    const fine =
      unita === 'month'
        ? formatta(new Date(d.getFullYear(), d.getMonth() + 1, 0, 12))
        : sommaGiorni(inizio, 6);
    const da = inizio < dal ? dal : inizio;
    const a = fine > al ? al : fine;
    let periodo = lavorativi(cal, inizio, fine);
    let usati = lavorativi(cal, da, a);
    if (periodo === 0) {
      periodo = giorniTra(inizio, fine) + 1;
      usati = giorniTra(da, a) + 1;
    }
    totale += (tariffa * usati) / periodo;
    inizio = sommaGiorni(fine, 1);
  }
  return totale;
}

/**
 * Costo maturato di un noleggio fino a oggi, alla restituzione o alla fine prevista se è già passata, a giorni
 * lavorativi del calendario del cantiere (voce 1.16f).
 */
export function maturato(
  a: Attrezzatura,
  oggi: Date = new Date(),
  cal: Calendario = CALENDARIO_PREDEFINITO,
): number | null {
  if (a.origin !== 'rented' || a.rentalRate == null || !a.rentalFrom) {
    return null;
  }
  const oggiIso = formatta(oggi);
  const fine = a.returnedOn ?? (a.rentalTo && a.rentalTo < oggiIso ? a.rentalTo : oggiIso);
  return (
    Math.round(costoNoleggio(a.rentalRate, a.rentalRateUnit, a.rentalFrom, fine, cal) * 100) / 100
  );
}

/** Testo di ricerca: nome, categoria, targa o matricola, marca e modello, fornitore. */
export function corrisponde(a: Attrezzatura, ricerca: string): boolean {
  const q = ricerca.trim().toLocaleLowerCase('it');
  if (!q) return true;
  return [a.name, a.category, a.serial, a.brandModel, a.supplier]
    .filter(Boolean)
    .some((t) => (t as string).toLocaleLowerCase('it').includes(q));
}

/** Categorie già usate, senza doppioni (ignorando maiuscole), in ordine alfabetico. */
export function categorie(lista: readonly Attrezzatura[]): string[] {
  const viste = new Map<string, string>();
  for (const a of lista) {
    const c = a.category?.trim();
    if (c && !viste.has(c.toLocaleLowerCase('it'))) viste.set(c.toLocaleLowerCase('it'), c);
  }
  return [...viste.values()].sort((x, y) => x.localeCompare(y, 'it'));
}

/** Data `yyyy-MM-dd` in formato italiano `gg/mm/aaaa` (trattino se manca). */
export function dataIt(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '');
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '—';
}

/** Oggi in `yyyy-MM-dd`, ora locale. */
export function oggiIso(d: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Ore di un mezzo in un giorno, come le restituisce `GET /api/equipment-hours` (voce 1.16c). */
export interface OraMacchina {
  id: string;
  equipmentId: string;
  siteId: string;
  workDate: string;
  /** Ultimo valore scritto: per il caposquadra è una proposta (voce 1.16g). */
  hours: number;
  /**
   * Ore confermate dal capocantiere, le sole che contano nei costi e nel rapportino; `null` se mai confermate.
   * Assente solo nelle copie locali salvate prima della voce 1.16g, che valevano subito.
   */
  approvedHours?: number | null;
  /** In attesa di conferma: mai confermate o proposta diversa dalle ore confermate. */
  pending?: boolean;
  /** `report` dal rapportino del giorno, `register` dal registro delle ore. */
  source: 'report' | 'register';
  notes: string | null;
  updatedBy?: string | null;
  version: number;
}

/**
 * Mezzi a cui si possono segnare le ore su un cantiere: con scheda, non venduti né restituiti, e presenti sul
 * cantiere (di proprietà caricati lì, a noleggio o acquistati per quel cantiere). Stessa regola del server.
 */
export function mezziConOre(lista: readonly Attrezzatura[], siteId: string): Attrezzatura[] {
  return lista.filter(
    (a) =>
      a.detailed &&
      !dismessa(a) &&
      (a.origin === 'owned' ? sulCantiere(a, siteId) > 0 : a.siteId === siteId),
  );
}

/** I sette giorni (lunedì → domenica, `yyyy-MM-dd`) della settimana che contiene il giorno dato. */
export function settimanaDi(iso: string): string[] {
  const [a, m, g] = iso.split('-').map(Number);
  const d = new Date(a, m - 1, g, 12);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => {
    const giorno = new Date(d);
    giorno.setDate(d.getDate() + i);
    return oggiIso(giorno);
  });
}

/** Somma delle ore (arrotondata ai centesimi). */
/** Ore che contano (confermate dal capocantiere): `null` se la riga è solo una proposta (voce 1.16g). */
export function oreConfermate(o: Pick<OraMacchina, 'hours' | 'approvedHours'>): number | null {
  return o.approvedHours === undefined ? o.hours : o.approvedHours;
}

export function totaleOre(righe: readonly Pick<OraMacchina, 'hours'>[]): number {
  return Math.round(righe.reduce((s, r) => s + r.hours, 0) * 100) / 100;
}

/** Come si segnano le ore dei mezzi su un cantiere (voce 1.16l): ogni giorno, a settimana o al mese. */
export type ModoOre = 'daily' | 'weekly' | 'monthly';

/** Tutti i giorni (`yyyy-MM-dd`) del mese che contiene il giorno dato. */
export function meseDi(iso: string): string[] {
  const [a, m] = iso.split('-').map(Number);
  const giorni = new Date(a, m, 0).getDate();
  return Array.from(
    { length: giorni },
    (_, i) => `${iso.slice(0, 8)}${String(i + 1).padStart(2, '0')}`,
  );
}

/**
 * Divide un totale di ore in parti uguali sui giorni lavorativi dati (voce 1.16l), a quarti d'ora come nel resto del
 * registro: i quarti che avanzano vanno ai primi giorni (decisione di Alex del 19/12/2026), così la somma torna sempre
 * il totale. 31 ore su 5 giorni → 6,25 · 6,25 · 6,25 · 6,25 · 6. Restituisce `null` se il totale non ci sta (più di 24
 * ore al giorno o nessun giorno lavorativo); con totale 0 nessun giorno ha ore.
 */
export function dividiOre(totale: number, giorni: readonly string[]): Map<string, number> | null {
  const quarti = Math.round(totale * 4);
  const esito = new Map<string, number>();
  if (quarti <= 0) {
    return esito;
  }
  if (giorni.length === 0 || quarti > giorni.length * 24 * 4) {
    return null;
  }
  const base = Math.floor(quarti / giorni.length);
  const resto = quarti % giorni.length;
  giorni.forEach((g, i) => {
    const q = base + (i < resto ? 1 : 0);
    if (q > 0) {
      esito.set(g, q / 4);
    }
  });
  return esito;
}

/** I giorni lavorativi del cantiere tra quelli dati (calendario della voce 1.10c, predefinito se non c'è). */
export function lavorativiDi(
  giorni: readonly string[],
  cal: Calendario = CALENDARIO_PREDEFINITO,
): string[] {
  return giorni.filter((g) => eLavorativo(cal, g));
}
