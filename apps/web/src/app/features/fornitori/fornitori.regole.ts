/**
 * Regole pure dell'Indagine di mercato (voce 1.18a, docs/moduli/fornitori.md): categorie, nome normalizzato,
 * partita IVA, ricerca per parole chiave. `chiave` e `partitaIvaValida` sono le stesse di `NomiAziende` nel backend:
 * le due versioni vanno tenute uguali.
 */

export type CategoriaAzienda =
  'materials' | 'rentals' | 'subcontract' | 'piecework' | 'services' | 'professionals' | 'other';

export const CATEGORIE: readonly { valore: CategoriaAzienda; etichetta: string; icona: string }[] =
  [
    { valore: 'materials', etichetta: 'Fornitura materiali', icona: 'inventory_2' },
    { valore: 'rentals', etichetta: 'Noleggi', icona: 'construction' },
    { valore: 'subcontract', etichetta: 'Subappalto', icona: 'engineering' },
    { valore: 'piecework', etichetta: 'Cottimo', icona: 'handyman' },
    { valore: 'services', etichetta: 'Servizi', icona: 'support_agent' },
    { valore: 'professionals', etichetta: 'Professionisti', icona: 'architecture' },
    { valore: 'other', etichetta: 'Altro', icona: 'category' },
  ];

export function etichettaCategoria(c: string): string {
  return CATEGORIE.find((x) => x.valore === c)?.etichetta ?? 'Altro';
}

/** Modulo in cui un'azienda compare già (campo `foundIn`). */
export const MODULI: Record<string, string> = {
  materials: 'Elenco materiali',
  delivery_notes: 'DDT',
  equipment: 'Attrezzature',
  fuel: 'Gasolio',
  workers: 'Maestranze',
  sals: 'SAL subappalti',
  maintenance: 'Fatture manutenzioni',
  orders: 'Richieste di offerta',
};

/** Azienda dell'elenco unico come la restituisce `GET /api/suppliers`. */
export interface Azienda {
  /** Null per un'azienda trovata solo negli altri moduli (`toComplete`). */
  id: string | null;
  key: string;
  name: string;
  category: CategoriaAzienda;
  vatNumber: string | null;
  /** Null senza partita IVA; false se la cifra di controllo non torna (avviso). */
  vatValid: boolean | null;
  address: string | null;
  city: string | null;
  keywords: string | null;
  contactName: string | null;
  phone: string | null;
  email: string | null;
  pec: string | null;
  website: string | null;
  rating: number | null;
  notes: string | null;
  active: boolean;
  version: number;
  toComplete: boolean;
  usedFor: string[];
  foundIn: string[];
}

export type DatiAzienda = Pick<
  Azienda,
  | 'name'
  | 'category'
  | 'vatNumber'
  | 'address'
  | 'city'
  | 'keywords'
  | 'contactName'
  | 'phone'
  | 'email'
  | 'pec'
  | 'website'
  | 'rating'
  | 'notes'
  | 'active'
>;

/** Solo forme societarie, «F.lli» e «& C.»: le parole vere del nome («Di Marco», «Impresa», «Coop») restano. */
const FORME = new Set([
  'srl',
  'srls',
  'spa',
  'snc',
  'sas',
  'sapa',
  'sc',
  'scarl',
  'scrl',
  'scpa',
  'flli',
  'c',
]);

/** Parole del testo in minuscolo, senza accenti né punteggiatura (i punti si tolgono: «S.r.l.» → «srl»). */
function parole(testo: string): string[] {
  return testo
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\./g, '')
    .replace(/'/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter((p) => p.length > 0);
}

/** Nome normalizzato: minuscole, senza accenti, punteggiatura e forma societaria («Rossi S.r.l.» = «ROSSI SRL»). */
export function chiave(nome: string | null | undefined): string {
  if (!nome) return '';
  const tutte = parole(nome);
  const senzaForme = tutte.filter((p) => !FORME.has(p));
  return (senzaForme.length > 0 ? senzaForme : tutte).join(' ');
}

/** Partita IVA ripulita da spazi, punti e prefisso «IT»; null se vuota. */
export function pulisciPartitaIva(piva: string | null | undefined): string | null {
  if (!piva) return null;
  let s = piva.replace(/[\s.-]/g, '').toUpperCase();
  if (s.startsWith('IT')) s = s.slice(2);
  return s.length > 0 ? s : null;
}

/** Cifra di controllo della partita IVA italiana (11 cifre). */
export function partitaIvaValida(piva: string | null | undefined): boolean {
  if (!piva || !/^\d{11}$/.test(piva)) return false;
  let somma = 0;
  for (let i = 0; i < 10; i++) {
    let c = Number(piva[i]);
    if (i % 2 === 1) {
      c *= 2;
      if (c > 9) c -= 9;
    }
    somma += c;
  }
  return (10 - (somma % 10)) % 10 === Number(piva[10]);
}

/** Esito del controllo della partita IVA mentre si scrive: niente da dire, errore (blocca) o avviso. */
export function controlloPartitaIva(piva: string | null | undefined): {
  tipo: 'ok' | 'errore' | 'avviso';
  testo: string | null;
} {
  const s = pulisciPartitaIva(piva);
  if (!s) return { tipo: 'ok', testo: null };
  if (!/^\d{11}$/.test(s)) return { tipo: 'errore', testo: 'La partita IVA ha 11 cifre' };
  if (!partitaIvaValida(s)) {
    return { tipo: 'avviso', testo: 'La cifra di controllo non torna: verifica la partita IVA' };
  }
  return { tipo: 'ok', testo: 'Partita IVA corretta' };
}

/** Testo in cui cerca la ricerca: nome, attività, città, categoria, «già usata per» (forme societarie comprese). */
function testoRicerca(a: Azienda): string {
  const campi = [a.name, a.keywords, a.city, etichettaCategoria(a.category), a.contactName];
  return parole([...campi, ...a.usedFor].join(' ')).join(' ');
}

/** Ricerca per parole chiave: devono esserci tutte (come nella Beta), in qualunque ordine. */
export function cerca(aziende: readonly Azienda[], q: string): Azienda[] {
  const cercate = parole(q);
  if (cercate.length === 0) return [...aziende];
  return aziende.filter((a) => {
    const t = testoRicerca(a);
    return cercate.every((p) => t.includes(p));
  });
}

/** Un'azienda (diversa da `propria`) che ha già lo stesso nome normalizzato o la stessa partita IVA. */
export function doppione(
  aziende: readonly Azienda[],
  dati: Pick<DatiAzienda, 'name' | 'vatNumber'>,
  propria: Azienda | null,
): string | null {
  const altre = aziende.filter((x) => x.id && x.id !== propria?.id);
  const k = chiave(dati.name);
  const stessoNome = altre.find((x) => x.key === k);
  if (stessoNome) return `Esiste già un'azienda «${stessoNome.name}»`;
  const piva = pulisciPartitaIva(dati.vatNumber);
  const stessaPiva = piva ? altre.find((x) => x.vatNumber === piva) : undefined;
  return stessaPiva ? `La partita IVA è già di «${stessaPiva.name}»` : null;
}

/**
 * Una sola riga per azienda: una riga «da completare» sparisce se c'è già una scheda con lo stesso nome normalizzato
 * (appena completata e non ancora arrivata al server, o aggiunta a mano con quel nome).
 */
export function senzaDoppioni(aziende: readonly Azienda[]): Azienda[] {
  const conScheda = new Set(aziende.filter((a) => !a.toComplete).map((a) => a.key));
  return aziende.filter((a) => !a.toComplete || !conScheda.has(a.key));
}

/** Quante aziende per categoria (per i filtri). */
export function conteggi(aziende: readonly Azienda[]): Map<CategoriaAzienda, number> {
  const m = new Map<CategoriaAzienda, number>();
  for (const a of aziende) m.set(a.category, (m.get(a.category) ?? 0) + 1);
  return m;
}

/** Iniziale per i gruppi della rubrica: lettera, o «#» per numeri e simboli. */
export function iniziale(nome: string): string {
  const c = nome.normalize('NFD').replace(/\p{M}/gu, '').trim().charAt(0).toUpperCase();
  return /[A-Z]/.test(c) ? c : '#';
}

/** Raggruppa per iniziale, mantenendo l'ordine dell'elenco. */
export function perIniziale(
  aziende: readonly Azienda[],
): { lettera: string; aziende: Azienda[] }[] {
  const gruppi: { lettera: string; aziende: Azienda[] }[] = [];
  for (const a of aziende) {
    const l = iniziale(a.name);
    const ultimo = gruppi[gruppi.length - 1];
    if (ultimo?.lettera === l) ultimo.aziende.push(a);
    else gruppi.push({ lettera: l, aziende: [a] });
  }
  return gruppi;
}

/** Collegamento sicuro al sito: solo http(s); senza schema si aggiunge https://. */
export function linkSito(sito: string | null | undefined): string | null {
  if (!sito) return null;
  const s = sito.trim();
  if (/^https?:\/\//i.test(s)) return s;
  if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return null;
  return `https://${s}`;
}

/** Dati di un'azienda letti con l'IA (voce 1.18a2, `POST /api/suppliers/read`): null se il documento non li ha. */
export interface LetturaAzienda {
  name: string | null;
  category: CategoriaAzienda | null;
  vatNumber: string | null;
  address: string | null;
  city: string | null;
  keywords: string | null;
  contactName: string | null;
  phone: string | null;
  email: string | null;
  pec: string | null;
  website: string | null;
}

export type CampoLetto = keyof LetturaAzienda;

export const ETICHETTE_CAMPI: Record<CampoLetto, string> = {
  name: 'Ragione sociale',
  category: 'Categoria',
  vatNumber: 'Partita IVA',
  address: 'Indirizzo',
  city: 'Città',
  keywords: 'Cosa fa o vende',
  contactName: 'Referente',
  phone: 'Telefono',
  email: 'Email',
  pec: 'PEC',
  website: 'Sito internet',
};

export interface Differenza {
  campo: CampoLetto;
  scritto: string;
  letto: string;
}

/**
 * Confronto tra la scheda e i dati letti: i campi vuoti si riempiono (`compilati`), quelli già scritti con un valore
 * diverso si mostrano alla persona (`diversi`), che sceglie «Usa i dati letti» o «Tieni quelli scritti». La categoria
 * conta come vuota se la persona non l'ha ancora scelta (`categoriaScelta` falso: scheda nuova).
 */
export function confrontaLettura(
  scheda: Record<CampoLetto, string | null>,
  letti: LetturaAzienda,
  categoriaScelta: boolean,
): { compilati: CampoLetto[]; diversi: Differenza[] } {
  const compilati: CampoLetto[] = [];
  const diversi: Differenza[] = [];
  for (const campo of Object.keys(ETICHETTE_CAMPI) as CampoLetto[]) {
    const letto = letti[campo]?.trim();
    if (!letto) continue;
    const scritto = scheda[campo]?.trim() ?? '';
    const vuoto = !scritto || (campo === 'category' && !categoriaScelta);
    if (vuoto) {
      if (scritto !== letto) compilati.push(campo);
    } else if (!uguali(campo, scritto, letto)) {
      diversi.push({ campo, scritto, letto });
    }
  }
  return { compilati, diversi };
}

/** Uguali a meno di maiuscole, spazi e punteggiatura (partita IVA: solo le cifre; nome: come `chiave`). */
function uguali(campo: CampoLetto, a: string, b: string): boolean {
  if (campo === 'vatNumber') return pulisciPartitaIva(a) === pulisciPartitaIva(b);
  if (campo === 'name') return chiave(a) === chiave(b);
  const semplice = (s: string) => parole(s).join(' ');
  return semplice(a) === semplice(b);
}
