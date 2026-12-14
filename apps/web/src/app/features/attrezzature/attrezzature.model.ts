/** Tipi e regole pure del modulo Attrezzature (voci 1.16a-b): niente Angular, così si provano da soli. */

export type Origine = 'owned' | 'rented' | 'purchased';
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
  rentalRateUnit: 'day' | 'month' | null;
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

/** Costo maturato di un noleggio fino a oggi (o alla restituzione): tariffa × giorni (al mese = 30 giorni). */
export function maturato(a: Attrezzatura, oggi: Date = new Date()): number | null {
  if (a.origin !== 'rented' || a.rentalRate == null || !a.rentalFrom) {
    return null;
  }
  const fine = a.returnedOn ?? (a.rentalTo && giorniA(a.rentalTo, oggi) < 0 ? a.rentalTo : null);
  const giorni = Math.max(0, (fine ? giorniA(fine, oggi) : 0) - giorniA(a.rentalFrom, oggi) + 1);
  const alGiorno = a.rentalRateUnit === 'month' ? a.rentalRate / 30 : a.rentalRate;
  return Math.round(giorni * alGiorno * 100) / 100;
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
  hours: number;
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
export function totaleOre(righe: readonly Pick<OraMacchina, 'hours'>[]): number {
  return Math.round(righe.reduce((s, r) => s + r.hours, 0) * 100) / 100;
}
