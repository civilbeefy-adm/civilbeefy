/**
 * Richieste di offerta (voce 1.18b, docs/moduli/fornitori.md, decisioni 1–3 e 6): tipi e regole pure. Le regole sui
 * passaggi di stato sono le stesse del server (`RichiestaOffertaService.ammesso`): qui decidono quali pulsanti
 * mostrare, il server resta l'unico a garantirle.
 */

export type StatoRichiesta =
  'sent' | 'taken' | 'requested' | 'received' | 'ordered' | 'arrived' | 'rejected' | 'cancelled';

/** I sei passi, nell'ordine della barra. */
export const PASSI: readonly { stato: StatoRichiesta; etichetta: string; breve: string }[] = [
  { stato: 'sent', etichetta: 'Inviata', breve: 'Inviata' },
  { stato: 'taken', etichetta: 'Presa in carico', breve: 'In carico' },
  { stato: 'requested', etichetta: 'Offerte chieste', breve: 'Chieste' },
  { stato: 'received', etichetta: 'Offerte ricevute', breve: 'Ricevute' },
  { stato: 'ordered', etichetta: 'Ordinato', breve: 'Ordinato' },
  { stato: 'arrived', etichetta: 'Arrivato in cantiere', breve: 'Arrivato' },
];

const USCITE: Record<string, string> = { rejected: 'Respinta', cancelled: 'Annullata' };
const PRIMA_DELL_ORDINE: readonly string[] = ['sent', 'taken', 'requested', 'received'];

export function etichettaStato(s: string): string {
  return PASSI.find((p) => p.stato === s)?.etichetta ?? USCITE[s] ?? s;
}

/** Posizione nella barra dei passi (0–5); per una richiesta chiusa, il passo a cui era arrivata. */
export function indicePasso(r: Pick<RichiestaOfferta, 'status' | 'previousStatus'>): number {
  const s = r.status in USCITE ? (r.previousStatus ?? 'sent') : r.status;
  return Math.max(
    0,
    PASSI.findIndex((p) => p.stato === s),
  );
}

export interface RigaRichiesta {
  id: string;
  /** Materiale dell'Elenco materiali, oppure null per una descrizione libera (noleggi, servizi, subappalti). */
  materialId: string | null;
  description: string;
  quantity: number | null;
  unit: string | null;
}

export interface AziendaInterpellata {
  name: string;
  supplierId: string | null;
}

export interface PrezzoRiga {
  lineId: string;
  /** Null per chi non vede gli importi. */
  unitPrice: number | null;
}

export interface Offerta {
  id: string;
  supplierName: string;
  /** Totale IVA esclusa; null per chi non vede gli importi. */
  amount: number | null;
  deliveryDate: string | null;
  notes: string | null;
  lines: PrezzoRiga[];
}

export interface RichiestaOfferta {
  id: string;
  siteId: string;
  code: string;
  description: string;
  category: string;
  neededBy: string | null;
  urgency: 'normal' | 'urgent';
  notes: string | null;
  suggestedSupplier: string | null;
  lines: RigaRichiesta[];
  suppliers: AziendaInterpellata[];
  offers: Offerta[];
  status: StatoRichiesta;
  previousStatus: string | null;
  rejectionReason: string | null;
  chosenOfferId: string | null;
  chosenSupplier: string | null;
  chosenSupplierId: string | null;
  orderedOn: string | null;
  expectedDelivery: string | null;
  arrivedOn: string | null;
  requestedBy: string;
  requestedByName: string | null;
  createdAt?: string;
  updatedAt?: string;
  version?: number;
}

/** Corpo di `PUT /api/quote-requests/{id}`. */
export interface DatiRichiesta {
  siteId: string;
  code: string;
  description: string;
  category: string;
  neededBy: string | null;
  urgency: 'normal' | 'urgent';
  notes: string | null;
  suggestedSupplier: string | null;
  lines: RigaRichiesta[];
  suppliers: AziendaInterpellata[];
  offers: Offerta[];
  status: StatoRichiesta;
  rejectionReason: string | null;
  chosenOfferId: string | null;
  expectedDelivery: string | null;
  arrivedOn: string | null;
}

export interface EventoRichiesta {
  id: string;
  requestId: string;
  kind: 'message' | 'status';
  text: string | null;
  statusTo: string | null;
  author: string;
  authorName: string | null;
  createdAt: string;
}

export function datiDi(r: RichiestaOfferta): DatiRichiesta {
  return {
    siteId: r.siteId,
    code: r.code,
    description: r.description,
    category: r.category,
    neededBy: r.neededBy,
    urgency: r.urgency,
    notes: r.notes,
    suggestedSupplier: r.suggestedSupplier,
    lines: r.lines,
    suppliers: r.suppliers,
    offers: r.offers,
    status: r.status,
    rejectionReason: r.rejectionReason,
    chosenOfferId: r.chosenOfferId,
    expectedDelivery: r.expectedDelivery,
    arrivedOn: r.arrivedOn,
  };
}

/** Chi chiede (capocantiere, `fornitori-offerte:edit`) e chi lavora (ufficio, `quote-requests:manage`). */
export interface Ruolo {
  chiede: boolean;
  gestisce: boolean;
}

/** Stesse regole del server: chi può passare da uno stato all'altro. */
export function ammesso(
  r: Pick<RichiestaOfferta, 'status' | 'previousStatus'>,
  a: StatoRichiesta,
  ruolo: Ruolo,
): boolean {
  const da = r.status;
  if (da === a) {
    return false;
  }
  if (da in USCITE) {
    const chi = da === 'rejected' ? ruolo.gestisce : ruolo.gestisce || ruolo.chiede;
    return chi && a === r.previousStatus;
  }
  const primaDellOrdine = PRIMA_DELL_ORDINE.includes(da);
  switch (a) {
    case 'cancelled':
      return ruolo.chiede && da === 'sent';
    case 'rejected':
      return ruolo.gestisce && primaDellOrdine;
    case 'arrived':
      return (ruolo.gestisce || ruolo.chiede) && da === 'ordered';
    case 'ordered':
      return ruolo.gestisce && (primaDellOrdine || da === 'arrived');
    default:
      return ruolo.gestisce && (primaDellOrdine || da === 'ordered');
  }
}

/** Il richiedente corregge la richiesta solo finché è inviata; l'ufficio sempre, tranne se annullata. */
export function modificabile(r: Pick<RichiestaOfferta, 'status'>, ruolo: Ruolo): boolean {
  return ruolo.gestisce ? r.status !== 'cancelled' : ruolo.chiede && r.status === 'sent';
}

export function aperta(r: Pick<RichiestaOfferta, 'status'>): boolean {
  return !['arrived', 'rejected', 'cancelled'].includes(r.status);
}

/** In ritardo: la data «serve entro» è passata e non è ancora ordinata. */
export function inRitardo(r: Pick<RichiestaOfferta, 'status' | 'neededBy'>, oggi: string): boolean {
  return !!r.neededBy && r.neededBy < oggi && PRIMA_DELL_ORDINE.includes(r.status);
}

/** Ordine delle schede: in ritardo, poi urgenti, poi la data più vicina (senza data in fondo), poi le più recenti. */
export function ordina(richieste: readonly RichiestaOfferta[], oggi: string): RichiestaOfferta[] {
  const chiave = (r: RichiestaOfferta) => [
    inRitardo(r, oggi) ? 0 : 1,
    r.urgency === 'urgent' && aperta(r) ? 0 : 1,
  ];
  return [...richieste].sort((a, b) => {
    const [ka, kb] = [chiave(a), chiave(b)];
    return (
      ka[0] - kb[0] ||
      ka[1] - kb[1] ||
      (a.neededBy ?? '9999').localeCompare(b.neededBy ?? '9999') ||
      (b.createdAt ?? '').localeCompare(a.createdAt ?? '')
    );
  });
}

/** I numeri in alto: nuove da prendere in carico, in lavorazione, ordinate da ricevere, in ritardo. */
export function contatori(
  richieste: readonly RichiestaOfferta[],
  oggi: string,
): { nuove: number; inLavorazione: number; daRicevere: number; inRitardo: number } {
  return {
    nuove: richieste.filter((r) => r.status === 'sent').length,
    inLavorazione: richieste.filter((r) => ['taken', 'requested', 'received'].includes(r.status))
      .length,
    daRicevere: richieste.filter((r) => r.status === 'ordered').length,
    inRitardo: richieste.filter((r) => inRitardo(r, oggi)).length,
  };
}

/** Totale di un'offerta: dai prezzi delle righe quando ogni riga ne ha uno, altrimenti il totale scritto. */
export function totaleOfferta(o: Offerta, righe: readonly RigaRichiesta[]): number | null {
  if (o.lines.length > 0) {
    let totale = 0;
    for (const p of o.lines) {
      const q = righe.find((r) => r.id === p.lineId)?.quantity;
      if (p.unitPrice == null || q == null) {
        return o.amount;
      }
      totale += p.unitPrice * q;
    }
    return Math.round(totale * 100) / 100;
  }
  return o.amount;
}

/** Offerte dalla più bassa (quelle senza importo in fondo). */
export function offerteInOrdine(r: Pick<RichiestaOfferta, 'offers'>): Offerta[] {
  return [...r.offers].sort(
    (a, b) => (a.amount ?? Number.MAX_VALUE) - (b.amount ?? Number.MAX_VALUE),
  );
}

const ALFABETO = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Codice leggibile della richiesta, es. `RDO-2612-K7QM` (anno e mese, quattro caratteri a caso). */
export function nuovoCodice(oggi: Date, casuale: () => number = Math.random): string {
  const aamm =
    String(oggi.getFullYear() % 100).padStart(2, '0') +
    String(oggi.getMonth() + 1).padStart(2, '0');
  let coda = '';
  for (let i = 0; i < 4; i++) {
    coda += ALFABETO[Math.floor(casuale() * ALFABETO.length)];
  }
  return `RDO-${aamm}-${coda}`;
}

/** Ultimo messaggio di una richiesta, per la scheda nell'elenco. */
export function ultimoMessaggio(
  eventi: readonly EventoRichiesta[],
  requestId: string,
): EventoRichiesta | null {
  let ultimo: EventoRichiesta | null = null;
  for (const e of eventi) {
    if (e.requestId === requestId && e.kind === 'message') {
      if (!ultimo || e.createdAt >= ultimo.createdAt) {
        ultimo = e;
      }
    }
  }
  return ultimo;
}

/** Ciò che serve di un'azienda dell'Indagine di mercato per proporla in una richiesta. */
export interface AziendaProposta {
  name: string;
  id: string | null;
  category: string;
  keywords: string | null;
  usedFor: readonly string[];
}

/**
 * Aziende da interpellare, con in alto le «Adatte» (come nella Beta): stessa categoria della richiesta e almeno una
 * parola della richiesta (di quattro lettere o più) nel nome, in cosa fa o in cosa le si è già preso.
 */
export function aziendeAdatte(
  r: Pick<RichiestaOfferta, 'category' | 'description' | 'lines'>,
  aziende: readonly AziendaProposta[],
  normalizza: (s: string) => string,
): { azienda: AziendaProposta; adatta: boolean }[] {
  const parole = new Set(
    normalizza([r.description, ...r.lines.map((l) => l.description)].join(' '))
      .split(' ')
      .filter((p) => p.length >= 4),
  );
  return aziende
    .map((azienda) => {
      const testo = normalizza(
        [azienda.name, azienda.keywords ?? '', ...azienda.usedFor].join(' '),
      ).split(' ');
      const adatta = azienda.category === r.category && testo.some((p) => parole.has(p));
      return { azienda, adatta };
    })
    .sort(
      (a, b) =>
        Number(b.adatta) - Number(a.adatta) || a.azienda.name.localeCompare(b.azienda.name, 'it'),
    );
}
