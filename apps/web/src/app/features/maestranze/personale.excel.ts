import type { Cell, Row } from 'write-excel-file/browser';
import { importoDaTesto } from '../contabilita/contabilita.model';
import type { Tabella } from '../utenti/importa-utenti.logica';
import type { Opzione } from './persona.dialog';
import {
  DatiPersona,
  ETICHETTE_TIPO,
  Persona,
  TipoPersona,
  datiDi,
  nomeCompleto,
} from './personale.service';

/**
 * Elenco personale in Excel (voce 1.12i, come nella Beta): export delle persone mostrate e import che aggiorna chi c'è
 * già senza duplicarlo. Le colonne sono le stesse nei due sensi, così si esporta, si corregge in Excel e si reimporta.
 */
export const COLONNE = [
  'Cognome',
  'Nome',
  'Tipo',
  'Ditta',
  'Qualifica',
  'Costo orario (€/h)',
  'Telefono',
  'Email',
  'Attiva',
  'Cantiere',
  'In cantiere dal',
  'Fino al',
  'Caposquadra',
  'Note',
] as const;

/** Scritta della colonna «Cantiere» per chi non è impegnato: reimportata, rilascia la persona. */
export const DISPONIBILE = 'Disponibile';

const TESTATA = '#D9E2F3';

function data(iso: string | null): Cell {
  return iso ? { value: new Date(`${iso}T00:00:00`), type: Date, format: 'dd/mm/yyyy' } : null;
}

function testo(v: string | null | undefined): Cell {
  return v ? { value: v } : null;
}

/** Le righe del foglio (separate dal download, per provarle). */
export function righeExport(
  persone: readonly Persona[],
  nomeCantiere: (id: string) => string,
): Row[] {
  return [
    COLONNE.map((t) => ({ value: t, fontWeight: 'bold', backgroundColor: TESTATA })),
    ...persone.map((p): Row => {
      const impegnata = p.active && !!p.siteId;
      return [
        { value: p.lastName },
        { value: p.firstName },
        { value: ETICHETTE_TIPO[p.kind] },
        testo(p.companyName),
        testo(p.qualification),
        { value: p.hourlyCost, type: Number, format: '#,##0.00' },
        testo(p.phone),
        testo(p.email),
        { value: p.active ? 'Sì' : 'No' },
        { value: impegnata ? nomeCantiere(p.siteId!) : DISPONIBILE },
        impegnata ? data(p.siteFrom) : null,
        impegnata ? data(p.siteUntil) : null,
        { value: p.teamLeader ? 'Sì' : 'No' },
        testo(p.notes),
      ];
    }),
  ];
}

export async function esportaPersonale(
  persone: readonly Persona[],
  nomeCantiere: (id: string) => string,
  nomeFile: string,
): Promise<void> {
  const { default: writeXlsxFile } = await import('write-excel-file/browser');
  const larghezze = [18, 16, 12, 22, 18, 12, 15, 26, 8, 28, 13, 13, 12, 30];
  await writeXlsxFile([
    {
      data: righeExport(persone, nomeCantiere),
      sheet: 'Personale',
      columns: larghezze.map((width) => ({ width })),
    },
  ]).toFile(nomeFile);
}

// ---------------------------------------------------------------- import

export type EsitoImport = 'nuova' | 'aggiornata' | 'invariata' | 'errore';

export interface RigaImportPersona {
  /** Numero della riga nel file (la prima è l'intestazione). */
  riga: number;
  nome: string;
  esito: EsitoImport;
  /** Perché la riga è scartata. */
  errore?: string;
  /** Cosa non si è potuto applicare, senza scartare la riga (es. cantiere di chi è in squadra). */
  avviso?: string;
  /** La persona già in elenco che la riga aggiorna. */
  esistente?: Persona;
  dati?: DatiPersona;
}

type Campo =
  | 'cognome'
  | 'nome'
  | 'tipo'
  | 'ditta'
  | 'qualifica'
  | 'costo'
  | 'telefono'
  | 'email'
  | 'attiva'
  | 'cantiere'
  | 'dal'
  | 'al'
  | 'note';

/** Intestazioni riconosciute (senza accenti né maiuscole), comprese quelle esportate. */
const NOMI_COLONNA: Record<Campo, readonly string[]> = {
  cognome: ['cognome'],
  nome: ['nome'],
  tipo: ['tipo', 'tipologia'],
  ditta: ['ditta', 'impresa', 'azienda', 'societa'],
  qualifica: ['qualifica', 'mansione'],
  costo: ['costo orario h', 'costo orario', 'costo', 'costo h'],
  telefono: ['telefono', 'cellulare', 'tel'],
  email: ['email', 'e mail', 'mail'],
  attiva: ['attiva', 'attivo'],
  cantiere: ['cantiere'],
  dal: ['in cantiere dal', 'dal'],
  al: ['fino al', 'al'],
  note: ['note'],
};

export const normalizza = (t: string) =>
  t
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** Indice di ogni colonna riconosciuta nell'intestazione. */
function colonne(intestazione: readonly string[]): Partial<Record<Campo, number>> {
  const norm = intestazione.map(normalizza);
  const trovate: Partial<Record<Campo, number>> = {};
  for (const [campo, nomi] of Object.entries(NOMI_COLONNA) as [Campo, readonly string[]][]) {
    const i = norm.findIndex((h) => nomi.includes(h));
    if (i >= 0) {
      trovate[campo] = i;
    }
  }
  return trovate;
}

const TIPI: Record<string, TipoPersona> = {
  ditta: 'company',
  dipendente: 'company',
  company: 'company',
  subappalto: 'subcontract',
  subappaltatore: 'subcontract',
  subcontract: 'subcontract',
  cottimo: 'piecework',
  cottimista: 'piecework',
  piecework: 'piecework',
};

function siNo(v: string): boolean | null {
  const n = normalizza(v);
  if (['si', 's', 'x', '1', 'vero', 'true'].includes(n)) return true;
  if (['no', 'n', '0', 'falso', 'false'].includes(n)) return false;
  return null;
}

/** Da `gg/mm/aaaa` o `aaaa-mm-gg` (anche con l'ora) a `aaaa-mm-gg`; null se non è una data. */
function dataDaTesto(v: string): string | null {
  let m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(v);
  if (m) {
    const iso = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    return Number.isNaN(Date.parse(iso)) ? null : iso;
  }
  m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
  return m && !Number.isNaN(Date.parse(m[0])) ? m[0] : null;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Chiave per riconoscere una persona senza email: cognome, nome e ditta. */
export function chiavePersona(
  p: Pick<DatiPersona, 'lastName' | 'firstName' | 'companyName'>,
): string {
  return [p.lastName, p.firstName, p.companyName ?? ''].map(normalizza).join('|');
}

export interface ContestoImport {
  persone: readonly Persona[];
  /** Cantieri tra cui scegliere (etichetta «codice · nome»). */
  cantieri: readonly Opzione[];
  /** Come l'elenco scrive il cantiere di una persona: reimportato uguale, non cambia nulla. */
  nomeCantiere: (id: string) => string;
  oggi: string;
}

/** Cantiere da testo: etichetta intera, solo nome o solo codice. */
function cercaCantiere(testo: string, cantieri: readonly Opzione[]): Opzione | null {
  const n = normalizza(testo);
  const trovati = cantieri.filter((c) => {
    const [codice, ...nome] = c.etichetta.split(' · ');
    return [c.etichetta, codice, nome.join(' · ')].some((x) => x && normalizza(x) === n);
  });
  return trovati.length === 1 ? trovati[0] : null;
}

/**
 * Legge il foglio (prima riga = intestazione) e decide riga per riga: persona nuova, da aggiornare, invariata o
 * scartata con il motivo. Una persona già in elenco si riconosce dall'email o, senza email, da cognome, nome e ditta.
 * Una cella vuota non cancella il dato che c'è; «Disponibile» nella colonna Cantiere rilascia la persona.
 */
export function righeImport(tabella: Tabella, ctx: ContestoImport): RigaImportPersona[] {
  const [intestazione = [], ...corpo] = tabella;
  const col = colonne(intestazione);
  if (col.cognome === undefined || col.nome === undefined) {
    throw new Error('Mancano le colonne «Cognome» e «Nome»');
  }
  const perEmail = new Map<string, Persona>();
  const perChiave = new Map<string, Persona[]>();
  for (const p of ctx.persone) {
    if (p.email) perEmail.set(p.email.trim().toLowerCase(), p);
    const k = chiavePersona(p);
    perChiave.set(k, [...(perChiave.get(k) ?? []), p]);
  }
  // Righe valide già lette, per persona: la stessa persona due volte nel file è un errore.
  const giaNelFile = new Map<string, number>();

  return corpo.map((celle, i): RigaImportPersona => {
    const riga = i + 2;
    const v = (c: Campo) => (col[c] === undefined ? '' : (celle[col[c]!] ?? '').trim());
    const nome = `${v('cognome')} ${v('nome')}`.trim();
    const scarta = (errore: string): RigaImportPersona => ({
      riga,
      nome: nome || '—',
      esito: 'errore',
      errore,
    });

    if (!v('cognome') || !v('nome')) return scarta('mancano cognome o nome');
    if (v('cognome').length > 100 || v('nome').length > 100)
      return scarta('cognome o nome troppo lunghi');

    let kind: TipoPersona | undefined;
    if (v('tipo')) {
      kind = TIPI[normalizza(v('tipo'))];
      if (!kind) return scarta(`tipo «${v('tipo')}» sconosciuto (Ditta, Subappalto o Cottimo)`);
    }
    let hourlyCost: number | undefined;
    if (v('costo')) {
      const c = importoDaTesto(v('costo'));
      if (c == null || c < 0 || c > 9999.99)
        return scarta(`costo orario «${v('costo')}» non valido`);
      hourlyCost = Math.round(c * 100) / 100;
    }
    const email = v('email').toLowerCase();
    if (email && (!EMAIL.test(email) || email.length > 200))
      return scarta(`email «${v('email')}» non valida`);
    let active: boolean | undefined;
    if (v('attiva')) {
      const a = siNo(v('attiva'));
      if (a == null) return scarta(`«${v('attiva')}» nella colonna Attiva: scrivi Sì o No`);
      active = a;
    }
    let siteId: string | null | undefined;
    const testoCantiere = v('cantiere');
    if (testoCantiere) {
      if (normalizza(testoCantiere) === normalizza(DISPONIBILE)) {
        siteId = null;
      } else {
        siteId = cercaCantiere(testoCantiere, ctx.cantieri)?.id;
      }
    }
    const dal = v('dal') ? dataDaTesto(v('dal')) : undefined;
    const al = v('al') ? dataDaTesto(v('al')) : undefined;
    if (dal === null || al === null) return scarta('data del cantiere non valida (gg/mm/aaaa)');

    // Chi c'è già: prima l'email, poi cognome, nome e ditta (la ditta del file o, se manca, quella in elenco).
    const chiave = chiavePersona({
      lastName: v('cognome'),
      firstName: v('nome'),
      companyName: v('ditta') || null,
    });
    let esistente = email ? perEmail.get(email) : undefined;
    if (!esistente) {
      // Senza ditta nel file valgono tutti gli omonimi: se sono più di uno non si sa chi aggiornare.
      // Con la ditta: la persona di quella ditta o, se manca, una della propria impresa (che non ha ditta).
      const omonimi = v('ditta')
        ? (perChiave.get(chiave) ??
          perChiave.get(
            chiavePersona({ lastName: v('cognome'), firstName: v('nome'), companyName: null }),
          ) ??
          [])
        : ctx.persone.filter(
            (p) =>
              normalizza(p.lastName) === normalizza(v('cognome')) &&
              normalizza(p.firstName) === normalizza(v('nome')),
          );
      if (omonimi.length > 1)
        return scarta("più persone in elenco con questo nome: aggiungi l'email o la ditta");
      esistente = omonimi[0];
    }
    const chiaveFile = esistente?.id ?? (email || chiave);
    if (giaNelFile.has(chiaveFile))
      return scarta(`la stessa persona è già alla riga ${giaNelFile.get(chiaveFile)}`);

    const base: DatiPersona = esistente
      ? datiDi(esistente)
      : {
          kind: 'company',
          firstName: '',
          lastName: '',
          qualification: null,
          companyName: null,
          hourlyCost: 0,
          phone: null,
          email: null,
          active: true,
          siteId: null,
          siteFrom: null,
          siteUntil: null,
          teamLeader: false,
          teamLeaderId: null,
          userId: null,
          notes: null,
        };
    const dati: DatiPersona = {
      ...base,
      firstName: v('nome'),
      lastName: v('cognome'),
      kind: kind ?? base.kind,
      companyName: v('ditta') || base.companyName,
      qualification: v('qualifica') || base.qualification,
      hourlyCost: hourlyCost ?? base.hourlyCost,
      phone: v('telefono') || base.phone,
      email: email || base.email,
      active: active ?? base.active,
      notes: v('note') || base.notes,
    };
    // La ditta resta vuota per chi è della propria impresa (come nella scheda persona).
    if (dati.kind === 'company') dati.companyName = null;
    if (dati.kind !== 'company' && !dati.companyName)
      return scarta('indica la ditta per subappalto e cottimo');
    if ((dati.qualification ?? '').length > 100 || (dati.companyName ?? '').length > 200)
      return scarta('qualifica o ditta troppo lunghe');
    if ((dati.phone ?? '').length > 40) return scarta('telefono troppo lungo');
    if ((dati.notes ?? '').length > 2000) return scarta('note troppo lunghe');

    // Cantiere: chi è in squadra lo prende dalla squadra (si cambia da Gestione squadre).
    let avviso: string | undefined;
    const invariato =
      testoCantiere === '' ||
      (esistente?.siteId != null &&
        normalizza(testoCantiere) === normalizza(ctx.nomeCantiere(esistente.siteId)));
    if (!invariato && siteId === undefined)
      return scarta(`cantiere «${testoCantiere}» non trovato tra quelli aperti`);
    const nuovoSito = invariato ? base.siteId : siteId!;
    if (esistente?.squadId && nuovoSito !== base.siteId) {
      avviso = 'è in una squadra: il cantiere si cambia da Gestione squadre';
    } else if (base.active && base.siteId && nuovoSito && nuovoSito !== base.siteId) {
      // Un cantiere alla volta: per passare a un altro prima la si rilascia («Disponibile», voce 1.12w).
      avviso = 'è già su un altro cantiere: prima va rilasciata';
    } else if (nuovoSito !== base.siteId) {
      dati.siteId = nuovoSito;
      dati.siteFrom = nuovoSito ? ctx.oggi : null;
      dati.siteUntil = nuovoSito
        ? (ctx.cantieri.find((c) => c.id === nuovoSito)?.fine ?? null)
        : null;
    }
    if (dati.siteId && !esistente?.squadId) {
      dati.siteFrom = dal ?? dati.siteFrom;
      dati.siteUntil = al ?? dati.siteUntil;
    }
    if (!dati.active) {
      if (testoCantiere && siteId) avviso = 'non è attiva: non si impegna sul cantiere';
      dati.siteId = null;
      dati.siteFrom = null;
      dati.siteUntil = null;
    }
    if (dati.siteFrom && dati.siteUntil && dati.siteUntil < dati.siteFrom)
      return scarta('«Fino al» viene prima di «In cantiere dal»');

    giaNelFile.set(chiaveFile, riga);
    const esito: EsitoImport = !esistente
      ? 'nuova'
      : JSON.stringify(dati) === JSON.stringify(base)
        ? 'invariata'
        : 'aggiornata';
    return { riga, nome: nomeCompleto(dati), esito, avviso, esistente, dati };
  });
}
