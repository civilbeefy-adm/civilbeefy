import type { Cell, Row } from 'write-excel-file/browser';
import { DocumentoAttivo, accordoDi } from './attiva.model';
import {
  CalcoloSituazione,
  ETICHETTE_STIMA,
  FigureSituazione,
  SEZIONI,
  SezioneRiga,
  Situazione,
  codiceRiga,
  codiceVoce,
  importoStima,
} from './situazione.model';

/**
 * File Excel veri (.xlsx) della Contabilità (domanda C12): riserve della contabilità attiva e situazione del cantiere con
 * l'impianto del foglio «Sintesi». Libreria `write-excel-file` (MIT, dello stesso autore di `read-excel-file`, già
 * usata), caricata solo quando serve. I colori sono quelli del file, non dell'interfaccia: Excel non conosce il tema.
 */
const EURO = '#,##0.00 €;[Red]-#,##0.00 €';
const PCT = '0.0%';
const GRIGIO = '#EDEDED';
const STIMA = '#FFF2CC';
const TESTATA = '#D9E2F3';

async function scrivi(
  righe: Row[],
  foglio: string,
  colonne: number[],
  nome: string,
): Promise<void> {
  const { default: writeXlsxFile } = await import('write-excel-file/browser');
  await writeXlsxFile(righe, {
    sheet: foglio,
    columns: colonne.map((width) => ({ width })),
  }).toFile(nome);
}

function data(iso: string | null | undefined): Cell {
  return iso ? { value: new Date(`${iso}T00:00:00`), type: Date, format: 'dd/mm/yyyy' } : null;
}

function euro(
  v: number | null | undefined,
  stile: Partial<Exclude<Cell, null | undefined>> = {},
): Cell {
  return v == null ? null : { value: v, type: Number, format: EURO, ...(stile as object) };
}

function intestazione(testi: string[]): Row {
  return testi.map((t) => ({ value: t, fontWeight: 'bold', backgroundColor: TESTATA }));
}

/** «Esporta le riserve in Excel»: una riga per riserva, con l'accordo bonario che la chiude. */
export async function esportaRiserve(
  documenti: readonly DocumentoAttivo[],
  cantiere: string,
  nomeFile: string,
): Promise<void> {
  const riserve = documenti
    .filter((d) => d.kind === 'reserve')
    .sort((a, b) => a.docDate.localeCompare(b.docDate));
  const righe: Row[] = [
    [{ value: `Riserve · ${cantiere}`, fontWeight: 'bold', fontSize: 14 }],
    [],
    intestazione([
      'N.',
      'Data',
      'Descrizione',
      'Richiesto',
      'Stato',
      'Accordo bonario',
      'Data accordo',
    ]),
  ];
  for (const r of riserve) {
    const a = accordoDi(r, documenti);
    righe.push([
      r.number,
      data(r.docDate),
      r.description ?? '',
      euro(r.requestedAmount ?? 0),
      a ? 'Chiusa' : 'Aperta',
      a ? `n. ${a.number}` : '',
      data(a?.docDate),
    ]);
  }
  const accordi = documenti.filter((d) => d.kind === 'settlement');
  righe.push(
    [],
    [
      { value: 'Totale richiesto', fontWeight: 'bold' },
      null,
      null,
      euro(
        riserve.reduce((t, r) => t + (r.requestedAmount ?? 0), 0),
        { fontWeight: 'bold' },
      ),
    ],
    [
      { value: 'Riconosciuto dagli accordi bonari', fontWeight: 'bold' },
      null,
      null,
      euro(
        accordi.reduce((t, a) => t + a.amount, 0),
        { fontWeight: 'bold' },
      ),
    ],
  );
  await scrivi(righe, 'Riserve', [10, 12, 48, 16, 12, 16, 14], nomeFile);
}

/**
 * Situazione del cantiere con l'impianto del foglio «Sintesi»: contratto e avanzamento, A, P, C, risultato, con le
 * colonne Contabile e Rettificata e il codice degli allegati. Automatici su fondo grigio, stime su fondo giallo (e la
 * parola «Stima» nella colonna dello stato).
 */
export async function esportaSituazione(
  s: Situazione,
  f: FigureSituazione,
  c: CalcoloSituazione,
  nomeFile: string,
): Promise<void> {
  const cod = f.site.code || f.site.name;
  const auto = { backgroundColor: GRIGIO };
  const grassetto = { fontWeight: 'bold' as const };
  const righe: Row[] = [
    [{ value: `Situazione a tutto il ${it(s.asOf)}`, fontWeight: 'bold', fontSize: 14 }],
    [`Commessa ${cod} · ${f.site.name}`],
    [`Committente: ${f.site.client ?? '—'}`],
    [
      s.status === 'confirmed'
        ? 'Confermata e bloccata'
        : 'Bozza, numeri automatici al ' + it(f.computedAt.slice(0, 10)),
    ],
    [],
    intestazione(['Contratto e avanzamento', '', 'Importo', '']),
    ['Importo contratto generale', null, euro(c.contratto, auto)],
    ['Perizie e varianti', null, euro(c.perizie)],
    ['Totale importo appalto', null, euro(c.totaleAppalto, grassetto)],
    [`Quota impresa (${c.quotaPct} %)`, null, euro(c.quotaImpresa)],
    ['Anticipazione', null, euro(c.anticipazione)],
    ['Lavori eseguiti (A1 + A2)', null, euro(c.lavoriEseguiti)],
    ['Avanzamento', null, { value: c.avanzamento, type: Number, format: PCT }],
    ['Lavori da eseguire', null, euro(c.daEseguire)],
    [],
    intestazione(['Voce', 'Allegati', 'Contabile', 'Rettificata']),
  ];
  const voce = (
    titolo: string,
    codice: string,
    contabile: number,
    rettificata = contabile,
    stile = {},
  ): Row => [
    { value: titolo, ...stile },
    codice ? codiceVoce(cod, codice) : null,
    euro(contabile, stile),
    euro(rettificata, stile),
  ];
  const dettaglio = (sezione: SezioneRiga) =>
    s.rows
      .filter((r) => r.section === sezione)
      .map((r, i): Row => {
        const stima = r.estimateState === 'estimate';
        const stile = stima ? { backgroundColor: STIMA } : {};
        const testo = [
          r.description,
          r.supplier,
          r.invoiceNumber ? `fatt. ${r.invoiceNumber}` : null,
          r.estimateState ? ETICHETTE_STIMA[r.estimateState] : null,
        ]
          .filter(Boolean)
          .join(' · ');
        const v = importoStima(r);
        return [
          { value: `    ${testo}`, ...stile },
          codiceRiga(cod, sezione, i),
          euro(v, stile),
          euro(v, stile),
        ];
      });

  righe.push([{ value: 'A · Attività e ricavi', fontWeight: 'bold' }]);
  righe.push(voce('A1 Lavori eseguiti e contabilizzati (SAL)', 'a1', c.a1, c.a1, auto));
  for (const r of f.a1Rows) {
    righe.push([
      {
        value: `    SAL n. ${r.number} del ${it(r.date)}${r.economyLists ? ' con liste in economia' : ''}`,
        ...auto,
      },
      null,
      euro(r.total, auto),
      euro(r.total, auto),
    ]);
  }
  for (const sez of ['a2', 'a3'] as const) {
    righe.push(voce(SEZIONI[sez].titolo, sez, c[sez]), ...dettaglio(sez));
  }
  righe.push(voce('A4 Riserve, maggiori oneri, caro prezzi', 'a4', c.a4));
  for (const a of f.a4Rows) {
    righe.push([
      { value: `    Accordo bonario n. ${a.number} del ${it(a.date)}`, ...auto },
      null,
      euro(a.amount, auto),
      euro(a.amount, auto),
    ]);
  }
  righe.push(...dettaglio('a4'), voce(SEZIONI.a5.titolo, 'a5', c.a5), ...dettaglio('a5'));
  righe.push(voce('TOT A', '', c.contabile.totA, c.rettificata.totA, grassetto), []);

  righe.push([{ value: 'P · Passività e costi', fontWeight: 'bold' }]);
  righe.push(voce('P1 Costi industriali', 'p1', c.p1, c.p1, auto));
  righe.push(voce(SEZIONI.p1e1.titolo, 'p1e1', 0, c.rettificaE1), ...dettaglio('p1e1'));
  righe.push(voce(SEZIONI.p1e2.titolo, 'p1e2', 0, c.rettificaE2), ...dettaglio('p1e2'));
  for (const sez of ['p2', 'p3', 'p4'] as const) {
    righe.push(voce(SEZIONI[sez].titolo, sez, c[sez]), ...dettaglio(sez));
  }
  righe.push(voce('TOT P', '', c.contabile.totP, c.rettificata.totP, grassetto), []);

  const pct = (v: number | null): Cell =>
    v == null ? null : { value: v / 100, type: Number, format: PCT };
  righe.push(
    [
      { value: `C Spese generali (media ${c.contabile.sgPct.toFixed(2)} %)` },
      codiceVoce(cod, 'c'),
      euro(c.contabile.sg),
      euro(c.rettificata.sg),
    ],
    voce('TOT D Totale costi', '', c.contabile.totD, c.rettificata.totD, grassetto),
    voce('TOT E Utile o perdita', '', c.contabile.utile, c.rettificata.utile, grassetto),
    [
      'Utile o perdita in % sui ricavi',
      null,
      pct(c.contabile.utilePct),
      pct(c.rettificata.utilePct),
    ],
    voce('Margine industriale (A − P)', '', c.contabile.margine, c.rettificata.margine),
    ['Margine industriale in %', null, pct(c.contabile.marginePct), pct(c.rettificata.marginePct)],
    ['Utile di gara', null, euro(c.utileGara), euro(c.utileGara)],
  );
  await scrivi(righe, 'Sintesi', [58, 16, 18, 18], nomeFile);
}

function it(iso: string): string {
  const [a, m, g] = iso.split('-');
  return `${g}/${m}/${a}`;
}
