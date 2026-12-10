import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { API_URL } from '../../core/api/api-url';
import { AllegatiService } from '../../core/allegati/allegati.service';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { SincronizzazioneService } from '../../core/sincronizzazione/sincronizzazione.service';
import { LOCAL_DB } from '../../db/db-locale';
import { uuidv7 } from '../../shared/uuid';

/** Tipo di allegato delle foto e dei PDF dei DDT (lo stesso nome della tabella sul server). */
export const ENTITA_FOTO = 'delivery_notes';

export type StatoLetturaIa = 'none' | 'pending' | 'done' | 'failed';
const DDT = 'delivery-notes';
const MATERIALI = 'materials';

export const UNITA = ['pz', 'kg', 't', 'm', 'm²', 'm³', 'l', 'sacchi', 'bancali', 'altro'] as const;

export type StatoDdt = 'to_review' | 'confirmed';

export const ETICHETTE_STATO_DDT: Record<StatoDdt, string> = {
  to_review: 'Da controllare',
  confirmed: 'Confermato',
};

/** Materiale dell'elenco come lo restituisce `GET /api/materials` (`unitCost` null senza l'elenco materiali). */
export interface Materiale {
  id: string;
  name: string;
  unit: string;
  category: string | null;
  unitCost: number | null;
  supplierName: string | null;
  minStock: number | null;
  notes: string | null;
  active: boolean;
  quantityIn: number;
  /** Usata nei cantieri (voce 1.14c); la giacenza è caricato meno usato. */
  quantityUsed: number;
  quantityStock: number;
  version: number;
}

export type DatiMateriale = Pick<
  Materiale,
  'name' | 'unit' | 'category' | 'unitCost' | 'supplierName' | 'minStock' | 'notes' | 'active'
>;

/** Riga del DDT. `materialId` vuoto = materiale nuovo (si crea alla conferma). */
export interface RigaDdt {
  id: string;
  description: string;
  quantity: number | null;
  unit: string | null;
  materialId: string | null;
  uncertain: boolean;
  unitPrice: number | null;
  wbsTaskId: string | null;
  /** Righe nate da «Duplica»: stesso gruppo, ripartiscono la quantità che il DDT dice (`originalQuantity`). */
  splitGroup: string | null;
  originalQuantity: number | null;
}

export interface Ddt {
  id: string;
  siteId: string;
  supplierName: string | null;
  number: string | null;
  noteDate: string | null;
  wbsTaskId: string | null;
  status: StatoDdt;
  lines: RigaDdt[];
  notes: string | null;
  /** Lettura della foto con IA (voce 1.14b): `none` mai letta, `pending` in corso, `done`, `failed`. */
  aiStatus: StatoLetturaIa;
  /** Perché la lettura con IA non è riuscita (es. quota esaurita): il DDT si compila a mano. */
  aiError: string | null;
  uploadedBy: string;
  uploadedByName: string | null;
  createdAt: string;
  confirmedByName: string | null;
  confirmedAt: string | null;
  modifiedByName: string | null;
  modifiedAt: string | null;
  duplicates: number;
  version: number;
}

export interface VoceWbs {
  id: string;
  code: string;
  name: string;
  level: number;
}

export interface FiltriDdt {
  siteId?: string | null;
  status?: StatoDdt | null;
  q?: string | null;
}

/** Stato di invio di un DDT caricato dal telefono. */
export type StatoInvio = 'in-attesa' | StatoDdt;

// ---------------------------------------------------------------------------------------------------------------
// Regole delle righe (pure, testate a parte)
// ---------------------------------------------------------------------------------------------------------------

/**
 * Valuta una quantità scritta come operazione (`12*3+4`, `2,5*4`): solo numeri, + - * / e parentesi. Restituisce
 * null se il testo non è un'operazione valida o il risultato non è un numero finito.
 */
export function valutaQuantita(testo: string): number | null {
  const s = testo.replace(/\s+/g, '').replace(/,/g, '.');
  if (!s || !/^[0-9.+\-*/()]+$/.test(s)) {
    return null;
  }
  let i = 0;
  const numero = (): number | null => {
    if (s[i] === '(') {
      i++;
      const v = somma();
      if (s[i] !== ')') return null;
      i++;
      return v;
    }
    if (s[i] === '-') {
      i++;
      const v = numero();
      return v == null ? null : -v;
    }
    const m = /^[0-9]*\.?[0-9]+/.exec(s.slice(i));
    if (!m) return null;
    i += m[0].length;
    return Number(m[0]);
  };
  const prodotto = (): number | null => {
    let v = numero();
    while (v != null && (s[i] === '*' || s[i] === '/')) {
      const op = s[i++];
      const b = numero();
      if (b == null) return null;
      v = op === '*' ? v * b : v / b;
    }
    return v;
  };
  const somma = (): number | null => {
    let v = prodotto();
    while (v != null && (s[i] === '+' || s[i] === '-')) {
      const op = s[i++];
      const b = prodotto();
      if (b == null) return null;
      v = op === '+' ? v + b : v - b;
    }
    return v;
  };
  const v = somma();
  if (v == null || i !== s.length || !Number.isFinite(v)) {
    return null;
  }
  return Math.round(v * 1000) / 1000;
}

export function nuovaRiga(dati: Partial<RigaDdt> = {}): RigaDdt {
  return {
    id: uuidv7(),
    description: '',
    quantity: null,
    unit: null,
    materialId: null,
    uncertain: false,
    unitPrice: null,
    wbsTaskId: null,
    splitGroup: null,
    originalQuantity: null,
    ...dati,
  };
}

/** Quantità di un gruppo di «Duplica»: quanto dice il DDT, quanto è assegnato e la differenza. */
export interface Ripartizione {
  totale: number;
  assegnato: number;
  /** Positiva: mancano; negativa: assegnato in più. */
  differenza: number;
}

export function ripartizione(righe: readonly RigaDdt[], gruppo: string): Ripartizione {
  const membri = righe.filter((r) => r.splitGroup === gruppo);
  const totale = membri.find((r) => r.originalQuantity != null)?.originalQuantity ?? 0;
  const assegnato = arrotonda(membri.reduce((s, r) => s + (r.quantity ?? 0), 0));
  return { totale, assegnato, differenza: arrotonda(totale - assegnato) };
}

/**
 * «Duplica»: aggiunge dopo la riga una riga uguale (stesso materiale, unità e prezzo) per ripartire la quantità su
 * un'altra voce WBS, con la differenza ancora da assegnare come quantità proposta (100 → 60 + 40 → 60 + 25 + 15).
 * La prima volta la riga entra in un gruppo e la sua quantità diventa «quanto dice il DDT».
 */
export function duplica(righe: readonly RigaDdt[], id: string): RigaDdt[] {
  const k = righe.findIndex((r) => r.id === id);
  if (k < 0) {
    return [...righe];
  }
  const base = righe[k];
  const gruppo = base.splitGroup ?? uuidv7();
  const originale = base.splitGroup ? base.originalQuantity : (base.quantity ?? 0);
  const aggiornate = righe.map((r) =>
    r.id === base.id || (base.splitGroup && r.splitGroup === base.splitGroup)
      ? { ...r, splitGroup: gruppo, originalQuantity: originale }
      : r,
  );
  const { differenza } = ripartizione(aggiornate, gruppo);
  const ultima = aggiornate.map((r) => r.splitGroup).lastIndexOf(gruppo);
  const copia = nuovaRiga({
    ...base,
    id: uuidv7(),
    splitGroup: gruppo,
    originalQuantity: originale,
    quantity: differenza > 0 ? differenza : null,
    wbsTaskId: null,
  });
  return [...aggiornate.slice(0, ultima + 1), copia, ...aggiornate.slice(ultima + 1)];
}

/**
 * Togli riga: se resta una sola riga del suo gruppo di «Duplica», torna una riga normale con la quantità del DDT.
 */
export function togliRiga(righe: readonly RigaDdt[], id: string): RigaDdt[] {
  const tolta = righe.find((r) => r.id === id);
  const restanti = righe.filter((r) => r.id !== id);
  if (!tolta?.splitGroup) {
    return restanti;
  }
  const gruppo = restanti.filter((r) => r.splitGroup === tolta.splitGroup);
  if (gruppo.length !== 1) {
    return restanti;
  }
  return restanti.map((r) =>
    r.id === gruppo[0].id ? { ...r, splitGroup: null, originalQuantity: null } : r,
  );
}

/** Voce WBS effettiva di una riga: della riga, altrimenti del DDT (la terza scelta la fa il server alla conferma). */
export function wbsEffettiva(riga: RigaDdt, ddt: Pick<Ddt, 'wbsTaskId'>): string | null {
  return riga.wbsTaskId ?? ddt.wbsTaskId ?? null;
}

/** Cosa impedisce la conferma (testo da mostrare) o null se si può confermare. */
export function bloccoConferma(righe: readonly RigaDdt[]): string | null {
  if (righe.length === 0) {
    return 'Aggiungi almeno una riga prima di confermare.';
  }
  const senzaQuantita = righe.find((r) => !r.quantity || r.quantity <= 0);
  if (senzaQuantita) {
    return `Manca la quantità di «${senzaQuantita.description || 'una riga'}».`;
  }
  const senzaNome = righe.find((r) => !r.description.trim());
  if (senzaNome) {
    return 'Ogni riga deve avere la descrizione del materiale.';
  }
  return null;
}

/** Abbina una descrizione letta sul DDT a un materiale dell'elenco con lo stesso nome (senza maiuscole). */
export function abbinaMateriale(
  descrizione: string,
  materiali: readonly Materiale[],
): Materiale | null {
  const d = descrizione.trim().toLowerCase();
  return d ? (materiali.find((m) => m.name.trim().toLowerCase() === d) ?? null) : null;
}

/**
 * Risultato della lettura con IA arrivato mentre la scheda è aperta: come sul server, riempie solo i campi ancora vuoti
 * e le righe se non ce ne sono, così non si perde quello che il capocantiere sta scrivendo. Versione e stato della
 * lettura vengono dal server (il prossimo salvataggio parte dalla versione giusta).
 */
export function unisciLettura(locale: Ddt, server: Ddt): Ddt {
  return {
    ...locale,
    supplierName: locale.supplierName || server.supplierName,
    number: locale.number || server.number,
    noteDate: locale.noteDate || server.noteDate,
    lines: locale.lines.length ? locale.lines : server.lines,
    aiStatus: server.aiStatus,
    aiError: server.aiError,
    version: server.version,
  };
}

/** CSV dell'elenco materiali con separatore «;» (Excel in italiano) e numeri con la virgola. */
export function csvMateriali(materiali: readonly Materiale[], conCosti: boolean): string {
  const testo = (s: string | null | undefined) =>
    `"${(s ?? '').replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;
  const num = (n: number | null | undefined) => (n == null ? '' : String(n).replace('.', ','));
  const intestazione = [
    'Materiale',
    'Unità',
    'Categoria',
    'Fornitore',
    'Quantità caricata',
    'Quantità usata',
    'Giacenza',
    'Scorta minima',
  ];
  if (conCosti) {
    intestazione.push('Costo unitario');
  }
  const righe = [intestazione.join(';')];
  for (const m of materiali) {
    const r = [
      testo(m.name),
      testo(m.unit),
      testo(m.category),
      testo(m.supplierName),
      num(m.quantityIn),
      num(m.quantityUsed),
      num(m.quantityStock),
      num(m.minStock),
    ];
    if (conCosti) {
      r.push(num(m.unitCost));
    }
    righe.push(r.join(';'));
  }
  return righe.join('\r\n');
}

function arrotonda(n: number): number {
  return Math.round(n * 1000) / 1000;
}

// ---------------------------------------------------------------------------------------------------------------
// Servizi
// ---------------------------------------------------------------------------------------------------------------

/**
 * Elenco materiali (voce 1.14a). Letture dal server con copia locale per lavorare offline; scritture solo dalla
 * outbox (`PUT /api/materials/{id}`).
 */
@Injectable({ providedIn: 'root' })
export class MaterialiService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = `${inject(API_URL)}/${MATERIALI}`;
  private readonly db = inject(LOCAL_DB);
  private readonly sync = inject(SincronizzazioneService);
  private readonly profile = inject(ProfiloService);

  /** Elenco per nome (con la quantità caricata nel cantiere indicato o in tutti quelli visibili). */
  async load(siteId?: string | null): Promise<{ materiali: Materiale[]; offline: boolean }> {
    const pending = await this.sync.pendingByEntity(MATERIALI);
    let remote: Materiale[];
    try {
      remote = await firstValueFrom(
        this.http.get<Materiale[]>(this.apiUrl, { params: siteId ? { siteId } : {} }),
      );
    } catch {
      return { materiali: await this.fromLocal(), offline: true };
    }
    if (siteId) {
      // Le quantità di un solo cantiere non vanno nella copia locale (che tiene quelle di tutti).
      return { materiali: remote, offline: false };
    }
    const tenantId = (await this.profile.load())?.tenant?.id ?? '';
    const toPut = remote.filter((m) => !pending.has(m.id)).map((m) => ({ ...m, tenantId }));
    await this.db.transaction('rw', this.db.materials, async () => {
      const keep = new Set([...pending.keys(), ...toPut.map((m) => m.id)]);
      const stale = (await this.db.materials.toCollection().primaryKeys()).filter(
        (k) => !keep.has(k),
      );
      await this.db.materials.bulkDelete(stale);
      await this.db.materials.bulkPut(toPut);
    });
    return { materiali: await this.fromLocal(), offline: false };
  }

  async create(dati: DatiMateriale): Promise<Materiale> {
    const m: Materiale = {
      ...dati,
      id: uuidv7(),
      quantityIn: 0,
      quantityUsed: 0,
      quantityStock: 0,
      version: 0,
    };
    await this.db.materials.put({ ...m });
    await this.sync.enqueue(MATERIALI, 'create', { id: m.id, ...dati });
    void this.sync.flush();
    return m;
  }

  async save(m: Materiale, dati: DatiMateriale): Promise<void> {
    await this.db.materials.update(m.id, { ...dati });
    await this.sync.enqueue(MATERIALI, 'update', { id: m.id, ...dati });
    void this.sync.flush();
  }

  async remove(m: Materiale): Promise<void> {
    await this.db.materials.delete(m.id);
    await this.sync.enqueue(MATERIALI, 'delete', { id: m.id });
    void this.sync.flush();
  }

  private async fromLocal(): Promise<Materiale[]> {
    const righe = (await this.db.materials.toArray()) as unknown as Materiale[];
    return righe.sort((a, b) => a.name.localeCompare(b.name, 'it'));
  }
}

/**
 * DDT dei cantieri (voce 1.14a). Il DDT viaggia sempre con tutte le sue righe in un'unica scrittura dalla outbox
 * (`PUT /api/delivery-notes/{id}`); le foto sono allegati che partono da soli quando torna la rete.
 */
@Injectable({ providedIn: 'root' })
export class DdtService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = `${inject(API_URL)}/${DDT}`;
  private readonly db = inject(LOCAL_DB);
  private readonly sync = inject(SincronizzazioneService);
  private readonly profile = inject(ProfiloService);
  private readonly allegati = inject(AllegatiService);

  /** Elenco dei DDT (prima pagina, al massimo 200) dal server, o dalla copia locale se offline. */
  async elenco(filtri: FiltriDdt): Promise<{ ddt: Ddt[]; offline: boolean }> {
    const params: Record<string, string> = { size: '200' };
    if (filtri.siteId) params['siteId'] = filtri.siteId;
    if (filtri.status) params['status'] = filtri.status;
    if (filtri.q?.trim()) params['q'] = filtri.q.trim();
    try {
      const pagina = await firstValueFrom(
        this.http.get<{ content: Ddt[] }>(this.apiUrl, { params }),
      );
      await this.inLocale(pagina.content);
      const inCoda = await this.sync.pendingByEntity(DDT);
      // Un DDT ancora in coda resta com'è sul dispositivo (anche se il server non l'ha ancora ricevuto).
      const locali = (await this.db.delivery_notes.bulkGet([...inCoda.keys()])).filter(
        (d): d is NonNullable<typeof d> => !!d,
      ) as unknown as Ddt[];
      const unite = new Map(pagina.content.map((d) => [d.id, d]));
      for (const d of locali) {
        if (inCoda.get(d.id) === 'delete') unite.delete(d.id);
        else if (corrisponde(d, filtri)) unite.set(d.id, d);
      }
      return { ddt: ordina([...unite.values()]), offline: false };
    } catch {
      const tutti = (await this.db.delivery_notes.toArray()) as unknown as Ddt[];
      return { ddt: ordina(tutti.filter((d) => corrisponde(d, filtri))), offline: true };
    }
  }

  /** «I DDT che ho caricato», con il cantiere proposto e lo stato di invio di ognuno. */
  async miei(): Promise<{
    ddt: Ddt[];
    cantiere: string | null;
    inAttesa: Set<string>;
    offline: boolean;
  }> {
    const io = (await this.profile.load())?.userId ?? '';
    const inCoda = await this.sync.pendingByEntity(DDT);
    const fotoInAttesa = new Set(
      (await this.db.pendingUploads.toArray())
        .filter((u) => u.entityType === ENTITA_FOTO)
        .map((u) => u.entityId),
    );
    const inAttesa = new Set([...inCoda.keys(), ...fotoInAttesa]);
    let offline = false;
    try {
      const r = await firstValueFrom(
        this.http.get<{ defaultSiteId: string | null; notes: Ddt[] }>(`${this.apiUrl}/mine`),
      );
      await this.inLocale(r.notes.filter((d) => !inCoda.has(d.id)));
      await this.db.delivery_note_views.put({ key: 'mine', defaultSiteId: r.defaultSiteId });
    } catch {
      offline = true;
    }
    const vista = await this.db.delivery_note_views.get('mine');
    const miei = ((await this.db.delivery_notes.toArray()) as unknown as Ddt[]).filter(
      (d) => d.uploadedBy === io,
    );
    return {
      ddt: ordina(miei),
      cantiere: (vista?.['defaultSiteId'] as string | null) ?? null,
      inAttesa,
      offline,
    };
  }

  /** Un DDT: dal server se raggiungibile (e non ha modifiche in coda), altrimenti dal dispositivo. */
  async leggi(id: string): Promise<Ddt | null> {
    const inCoda = await this.sync.pendingByEntity(DDT);
    if (!inCoda.has(id)) {
      try {
        const d = await firstValueFrom(
          this.http.get<Ddt>(`${this.apiUrl}/${encodeURIComponent(id)}`),
        );
        await this.inLocale([d]);
        return d;
      } catch {
        // Offline o non ancora arrivato al server: si usa la copia locale.
      }
    }
    return ((await this.db.delivery_notes.get(id)) as unknown as Ddt | undefined) ?? null;
  }

  /**
   * «Leggi con IA»: il server rilegge le foto e risponde con il DDT aggiornato (solo online: non è una modifica del
   * DDT, quindi non passa dalla coda). Se l'IA non riesce, il motivo è in `aiError`.
   */
  async leggiConIa(id: string): Promise<Ddt> {
    const d = await firstValueFrom(
      this.http.post<Ddt>(`${this.apiUrl}/${encodeURIComponent(id)}/read`, null),
    );
    await this.inLocale([d]);
    return d;
  }

  /** Voci WBS del cantiere (attività del Gantt con il codice), anche offline dall'ultima lettura. */
  async wbs(siteId: string): Promise<VoceWbs[]> {
    const chiave = `wbs:${siteId}`;
    try {
      const voci = await firstValueFrom(
        this.http.get<VoceWbs[]>(`${this.apiUrl}/wbs`, { params: { siteId } }),
      );
      await this.db.delivery_note_views.put({ key: chiave, voci });
      return voci;
    } catch {
      return (
        ((await this.db.delivery_note_views.get(chiave))?.['voci'] as VoceWbs[] | undefined) ?? []
      );
    }
  }

  /**
   * «Carica DDT»: crea il DDT sul dispositivo (id generato qui, niente doppioni se l'invio si ripete), accoda il DDT e
   * poi le foto, che partono da sole quando c'è campo. Restituisce il DDT creato.
   */
  async carica(siteId: string, note: string | null, file: readonly File[]): Promise<Ddt> {
    const profilo = await this.profile.load();
    const d: Ddt = {
      id: uuidv7(),
      siteId,
      supplierName: null,
      number: null,
      noteDate: null,
      wbsTaskId: null,
      status: 'to_review',
      lines: [],
      notes: note?.trim() || null,
      aiStatus: 'none',
      aiError: null,
      uploadedBy: profilo?.userId ?? '',
      uploadedByName: profilo?.name ?? null,
      createdAt: new Date().toISOString(),
      confirmedByName: null,
      confirmedAt: null,
      modifiedByName: null,
      modifiedAt: null,
      duplicates: 0,
      version: 0,
    };
    await this.db.delivery_notes.put({ ...d, tenantId: profilo?.tenant?.id ?? '' });
    await this.sync.enqueue(DDT, 'create', {
      id: d.id,
      siteId,
      status: 'to_review',
      notes: d.notes,
    });
    for (const f of file) {
      await this.allegati.add(ENTITA_FOTO, d.id, f);
    }
    void this.sync.flush();
    return d;
  }

  /** Nuovo DDT di chi gestisce i DDT (foto o «DDT senza foto»): solo sul dispositivo finché non si salva. */
  nuovo(siteId: string): Ddt {
    return {
      id: uuidv7(),
      siteId,
      supplierName: null,
      number: null,
      noteDate: null,
      wbsTaskId: null,
      status: 'to_review',
      lines: [],
      notes: null,
      aiStatus: 'none',
      aiError: null,
      uploadedBy: '',
      uploadedByName: null,
      createdAt: new Date().toISOString(),
      confirmedByName: null,
      confirmedAt: null,
      modifiedByName: null,
      modifiedAt: null,
      duplicates: 0,
      version: 0,
    };
  }

  /**
   * Salva il DDT con tutte le righe (`status = confirmed` conferma). Dalla versione nota al server: una modifica
   * partita da una copia vecchia diventa un conflitto da risolvere, non una sovrascrittura.
   */
  async salva(d: Ddt, status: StatoDdt): Promise<Ddt> {
    const profilo = await this.profile.load();
    const nuovo = !(await this.db.delivery_notes.get(d.id));
    const salvato: Ddt = {
      ...d,
      status,
      uploadedBy: d.uploadedBy || profilo?.userId || '',
      uploadedByName: d.uploadedByName ?? profilo?.name ?? null,
      confirmedAt:
        status === 'confirmed' ? (d.confirmedAt ?? new Date().toISOString()) : d.confirmedAt,
      confirmedByName:
        status === 'confirmed' ? (d.confirmedByName ?? profilo?.name ?? null) : d.confirmedByName,
    };
    await this.db.delivery_notes.put({ ...salvato, tenantId: profilo?.tenant?.id ?? '' });
    const { siteId, supplierName, number, noteDate, wbsTaskId, lines, notes } = salvato;
    await this.sync.enqueue(
      DDT,
      nuovo ? 'create' : 'update',
      { id: d.id, siteId, supplierName, number, noteDate, wbsTaskId, status, lines, notes },
      d.version > 0 ? { baseVersion: d.version } : {},
    );
    void this.sync.flush();
    return salvato;
  }

  /** «Tocca di nuovo per scartare»: sparisce subito e la cancellazione parte dalla outbox. */
  async scarta(d: Ddt): Promise<void> {
    await this.db.delivery_notes.delete(d.id);
    await this.sync.enqueue(DDT, 'delete', { id: d.id });
    void this.sync.flush();
  }

  private async inLocale(lista: readonly Ddt[]): Promise<void> {
    const tenantId = (await this.profile.load())?.tenant?.id ?? '';
    await this.db.delivery_notes.bulkPut(lista.map((d) => ({ ...d, tenantId })));
  }
}

function corrisponde(d: Ddt, f: FiltriDdt): boolean {
  const q = f.q?.trim().toLowerCase();
  return (
    (!f.siteId || d.siteId === f.siteId) &&
    (!f.status || d.status === f.status) &&
    (!q || `${d.supplierName ?? ''} ${d.number ?? ''}`.toLowerCase().includes(q))
  );
}

function ordina(lista: Ddt[]): Ddt[] {
  return lista.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
