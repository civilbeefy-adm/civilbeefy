import type { Cell, Row } from 'write-excel-file/browser';
import {
  RigaAnteprima,
  dataDaTesto,
  normalizza,
  siNo,
  trovaColonne,
} from '../../shared/import-excel';
import { importoDaTesto } from '../contabilita/contabilita.model';
import type { Tabella } from '../utenti/importa-utenti.logica';
import {
  Attrezzatura,
  DatiAttrezzatura,
  ETICHETTE_STATO_MEZZO,
  NUOVA,
  StatoMezzo,
  datiDi,
  sulCantiere,
} from './attrezzature.model';

/**
 * Parco di proprietà in Excel (voce 1.16h, decisione 22 della scheda): modello da scaricare, export del parco e
 * import con anteprima che aggiorna l'attrezzatura già presente invece di duplicarla. Le colonne sono le stesse nei
 * due sensi: si esporta (o si scarica il modello), si compila in Excel e si reimporta.
 */
export const COLONNE = [
  'Nome',
  'Categoria',
  'Matricola o targa',
  'Marca e modello',
  'Quantità',
  'Con scheda',
  'Costo orario (€/h)',
  'Stato',
  'Scadenza revisione',
  'Scadenza assicurazione',
  'Scadenza manutenzione',
  'Note',
] as const;

const TESTATA = '#D9E2F3';
const LARGHEZZE = [28, 18, 18, 22, 10, 11, 14, 15, 15, 15, 15, 30];
const COSTO = COLONNE.indexOf('Costo orario (€/h)');

function data(iso: string | null): Cell {
  return iso ? { value: new Date(`${iso}T00:00:00`), type: Date, format: 'dd/mm/yyyy' } : null;
}

function testo(v: string | null | undefined): Cell {
  return v ? { value: v } : null;
}

/**
 * Le righe del foglio (separate dal download, per provarle). Senza `costi` la colonna del costo orario non c'è;
 * senza attrezzature resta l'intestazione: è il modello da compilare.
 */
export function righeExport(attrezzature: readonly Attrezzatura[], costi: boolean): Row[] {
  const righe: Row[] = [
    COLONNE.map((t) => ({ value: t, fontWeight: 'bold', backgroundColor: TESTATA })),
    ...attrezzature.map((a): Row => [
      { value: a.name },
      testo(a.category),
      testo(a.serial),
      testo(a.brandModel),
      { value: a.quantity, type: Number, format: '0' },
      { value: a.detailed ? 'Sì' : 'No' },
      a.hourlyCost == null ? null : { value: a.hourlyCost, type: Number, format: '#,##0.00' },
      { value: ETICHETTE_STATO_MEZZO[a.condition] },
      data(a.inspectionDue),
      data(a.insuranceDue),
      data(a.maintenanceDue),
      testo(a.notes),
    ]),
  ];
  return costi ? righe : righe.map((r) => r.filter((_, i) => i !== COSTO));
}

export async function esportaParco(
  attrezzature: readonly Attrezzatura[],
  costi: boolean,
  nomeFile: string,
): Promise<void> {
  const { default: writeXlsxFile } = await import('write-excel-file/browser');
  const larghezze = costi ? LARGHEZZE : LARGHEZZE.filter((_, i) => i !== COSTO);
  await writeXlsxFile([
    {
      data: righeExport(attrezzature, costi),
      sheet: 'Parco',
      columns: larghezze.map((width) => ({ width })),
    },
  ]).toFile(nomeFile);
}

// ---------------------------------------------------------------- import

export interface RigaImportAttrezzatura extends RigaAnteprima {
  /** L'attrezzatura del parco che la riga aggiorna. */
  esistente?: Attrezzatura;
  dati?: DatiAttrezzatura;
}

type Campo =
  | 'nome'
  | 'categoria'
  | 'matricola'
  | 'marca'
  | 'quantita'
  | 'scheda'
  | 'costo'
  | 'stato'
  | 'revisione'
  | 'assicurazione'
  | 'manutenzione'
  | 'note';

/** Intestazioni riconosciute (senza accenti né maiuscole), comprese quelle esportate. */
const NOMI_COLONNA: Record<Campo, readonly string[]> = {
  nome: ['nome', 'attrezzatura', 'descrizione', 'mezzo'],
  categoria: ['categoria', 'tipo', 'tipologia'],
  matricola: ['matricola o targa', 'matricola', 'targa', 'numero di serie', 'seriale'],
  marca: ['marca e modello', 'marca', 'modello'],
  quantita: ['quantita', 'qta', 'q ta', 'pezzi', 'numero'],
  scheda: ['con scheda', 'scheda'],
  costo: ['costo orario h', 'costo orario', 'costo h', 'costo'],
  stato: ['stato', 'condizione'],
  revisione: ['scadenza revisione', 'revisione'],
  assicurazione: ['scadenza assicurazione', 'assicurazione'],
  manutenzione: ['scadenza manutenzione', 'manutenzione'],
  note: ['note'],
};

const STATI: Record<string, StatoMezzo> = {
  'in ordine': 'ok',
  ok: 'ok',
  funzionante: 'ok',
  guasta: 'fault',
  guasto: 'fault',
  fault: 'fault',
  'in manutenzione': 'maintenance',
  manutenzione: 'maintenance',
  maintenance: 'maintenance',
};

/** Matricola o targa confrontabile: «AB 123-CD» e «ab123cd» sono la stessa. */
export function chiaveMatricola(v: string): string {
  return v.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/**
 * Legge il foglio (prima riga = intestazione) e decide riga per riga: attrezzatura nuova del parco, da aggiornare,
 * invariata o scartata con il motivo. Un'attrezzatura già presente si riconosce dalla matricola o targa; senza
 * matricola (o con una matricola nuova su un'attrezzatura che ancora non l'ha) dal nome. Una cella vuota non cancella
 * il dato che c'è. `attrezzature` sono tutte quelle visibili: una matricola di un noleggio non entra nel parco.
 */
export function righeImport(
  tabella: Tabella,
  attrezzature: readonly Attrezzatura[],
): RigaImportAttrezzatura[] {
  const [intestazione = [], ...corpo] = tabella;
  const col = trovaColonne(intestazione, NOMI_COLONNA);
  if (col.nome === undefined) {
    throw new Error('Manca la colonna «Nome»');
  }
  const parco = attrezzature.filter((a) => a.origin === 'owned' && !a.soldOn);
  // Righe valide già lette, per attrezzatura: la stessa due volte nel file è un errore.
  const giaNelFile = new Map<string, number>();

  return corpo.map((celle, i): RigaImportAttrezzatura => {
    const riga = i + 2;
    const v = (c: Campo) => (col[c] === undefined ? '' : (celle[col[c]!] ?? '').trim());
    const nome = v('nome');
    const scarta = (errore: string): RigaImportAttrezzatura => ({
      riga,
      nome: nome || v('matricola') || '—',
      esito: 'errore',
      errore,
    });

    if (!nome) return scarta('manca il nome');
    if (nome.length > 200) return scarta('nome troppo lungo');
    const matricola = v('matricola');
    const chiave = chiaveMatricola(matricola);
    if (matricola.length > 100) return scarta('matricola troppo lunga');

    let quantita: number | undefined;
    if (v('quantita')) {
      const q = importoDaTesto(v('quantita'));
      if (q == null || !Number.isInteger(q) || q < 1 || q > 1_000_000)
        return scarta(`quantità «${v('quantita')}» non valida (un numero intero da 1)`);
      quantita = q;
    }
    let detailed: boolean | undefined;
    if (v('scheda')) {
      const s = siNo(v('scheda'));
      if (s == null) return scarta(`«${v('scheda')}» nella colonna Con scheda: scrivi Sì o No`);
      detailed = s;
    }
    let hourlyCost: number | undefined;
    if (v('costo')) {
      const c = importoDaTesto(v('costo'));
      if (c == null || c < 0 || c > 99999.99)
        return scarta(`costo orario «${v('costo')}» non valido`);
      hourlyCost = Math.round(c * 100) / 100;
    }
    let condition: StatoMezzo | undefined;
    if (v('stato')) {
      condition = STATI[normalizza(v('stato'))];
      if (!condition)
        return scarta(`stato «${v('stato')}» sconosciuto (In ordine, Guasta o In manutenzione)`);
    }
    const scadenze: Partial<Record<Campo, string | null>> = {};
    for (const c of ['revisione', 'assicurazione', 'manutenzione'] as const) {
      if (v(c)) scadenze[c] = dataDaTesto(v(c));
      if (scadenze[c] === null) return scarta(`scadenza ${c} non valida (gg/mm/aaaa)`);
    }

    // Chi c'è già: prima la matricola, poi il nome (tra quelle senza matricola, se il file ne porta una).
    let esistente: Attrezzatura | undefined;
    if (chiave) {
      const stessa = attrezzature.filter((a) => a.serial && chiaveMatricola(a.serial) === chiave);
      const altrove = stessa.find((a) => a.origin !== 'owned' || a.soldOn);
      if (altrove)
        return scarta(
          altrove.soldOn
            ? `la matricola è di «${altrove.name}», venduta`
            : `la matricola è di «${altrove.name}», a noleggio o acquistata per un cantiere`,
        );
      if (stessa.length > 1) return scarta('più attrezzature in elenco con questa matricola');
      esistente = stessa[0];
    }
    if (!esistente) {
      const omonimi = parco.filter(
        (a) => normalizza(a.name) === normalizza(nome) && (!chiave || !a.serial),
      );
      if (omonimi.length > 1)
        return scarta('più attrezzature in elenco con questo nome: aggiungi la matricola');
      esistente = omonimi[0];
    }
    const chiaveFile = esistente?.id ?? (chiave || `nome:${normalizza(nome)}`);
    if (giaNelFile.has(chiaveFile))
      return scarta(`la stessa attrezzatura è già alla riga ${giaNelFile.get(chiaveFile)}`);

    const base: DatiAttrezzatura = esistente ? datiDi(esistente) : { ...NUOVA };
    const dati: DatiAttrezzatura = {
      ...base,
      name: nome,
      category: v('categoria') || base.category,
      // La stessa matricola scritta in un altro modo non cambia quella salvata.
      serial:
        base.serial && chiaveMatricola(base.serial) === chiave
          ? base.serial
          : matricola || base.serial,
      brandModel: v('marca') || base.brandModel,
      // Un'attrezzatura nuova con la matricola ha la sua scheda; senza è una riga a quantità.
      detailed: detailed ?? (esistente ? base.detailed : !!matricola),
      quantity: quantita ?? base.quantity,
      hourlyCost: hourlyCost ?? base.hourlyCost,
      condition: condition ?? base.condition,
      inspectionDue: scadenze.revisione ?? base.inspectionDue,
      insuranceDue: scadenze.assicurazione ?? base.insuranceDue,
      maintenanceDue: scadenze.manutenzione ?? base.maintenanceDue,
      notes: v('note') || base.notes,
    };
    if (dati.detailed) {
      if (quantita !== undefined && quantita > 1)
        return scarta('un mezzo con scheda ha quantità 1: scrivi No in Con scheda');
      dati.quantity = 1;
    }
    if ((dati.category ?? '').length > 100) return scarta('categoria troppo lunga');
    if ((dati.brandModel ?? '').length > 200) return scarta('marca e modello troppo lunghi');
    if ((dati.notes ?? '').length > 2000) return scarta('note troppo lunghe');
    const caricate = esistente ? sulCantiere(esistente) : 0;
    if (dati.quantity < caricate)
      return scarta(`sui cantieri ne sono caricate ${caricate}: rilasciale prima di ridurre`);

    giaNelFile.set(chiaveFile, riga);
    const esito = !esistente
      ? 'nuova'
      : JSON.stringify(dati) === JSON.stringify(base)
        ? 'invariata'
        : 'aggiornata';
    return { riga, nome: dati.serial ? `${nome} · ${dati.serial}` : nome, esito, esistente, dati };
  });
}
