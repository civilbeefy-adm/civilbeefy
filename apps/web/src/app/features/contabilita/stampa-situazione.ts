import { euro } from '../../shared/euro';
import { dataIt } from './contabilita.model';
import {
  CalcoloSituazione,
  ETICHETTE_STIMA,
  FigureSituazione,
  SEZIONI,
  SezioneRiga,
  Situazione,
  codiceRiga,
  importoStima,
  percentuale,
} from './situazione.model';

const html = (t: string | number | null | undefined) =>
  String(t ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * PDF della situazione dalla stampa del browser (come la stampa del SAL): l'impianto del foglio «Sintesi» in bianco e
 * nero, con le colonne Contabile e Rettificata. Nessuna libreria esterna.
 */
export function stampaSituazione(s: Situazione, f: FigureSituazione, c: CalcoloSituazione): void {
  const riga = (voce: string, a: number | null, b: number | null = a, cls = '') =>
    `<tr class="${cls}"><td>${html(voce)}</td><td class="n">${a == null ? '' : euro(a)}</td><td class="n">${b == null ? '' : euro(b)}</td></tr>`;
  const dettaglio = (sez: SezioneRiga) =>
    s.rows
      .filter((r) => r.section === sez)
      .map((r, i) => {
        const v = importoStima(r);
        const extra = [r.supplier, r.estimateState ? ETICHETTE_STIMA[r.estimateState] : null]
          .filter(Boolean)
          .join(' · ');
        return riga(
          `${codiceRiga(f.site.code, sez, i)}  ${r.description}${extra ? ' · ' + extra : ''}`,
          v,
          v,
          'det',
        );
      })
      .join('');
  const corpo = `<!doctype html><html lang="it"><head><meta charset="utf-8"><title>Situazione ${html(f.site.code)} al ${html(dataIt(s.asOf))}</title>
<style>
body{font:10.5pt/1.35 system-ui,sans-serif;margin:16mm 14mm}
h1{font-size:16pt;margin:0 0 4pt}h2{font-size:11pt;margin:14pt 0 4pt}
p{margin:0 0 2pt}table{width:100%;border-collapse:collapse}
th{text-align:right;font-weight:600;border-bottom:1pt solid;padding:3pt 0}th:first-child{text-align:left}
td{padding:3pt 0;border-bottom:0.5pt solid}td.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap;padding-left:12pt}
tr.det td{padding-left:12pt;font-size:9.5pt;border-bottom-style:dotted}tr.tot td{font-weight:700;border-bottom:1pt solid}
</style></head><body>
<h1>Situazione a tutto il ${html(dataIt(s.asOf))}</h1>
<p>Commessa ${html(f.site.code)} · ${html(f.site.name)}</p>
<p>Committente: ${html(f.site.client ?? '—')}</p>
<p>${s.status === 'confirmed' ? 'Confermata e bloccata' : 'Bozza: numeri automatici calcolati il ' + html(new Date(f.computedAt).toLocaleString('it-IT'))}</p>
<h2>Contratto e avanzamento</h2><table>
${riga('Importo contratto generale', c.contratto, null)}${riga('Perizie e varianti', c.perizie, null)}
${riga('Totale importo appalto', c.totaleAppalto, null)}${riga(`Quota impresa (${c.quotaPct} %)`, c.quotaImpresa, null)}
${riga('Anticipazione', c.anticipazione, null)}${riga('Lavori eseguiti', c.lavoriEseguiti, null)}
<tr><td>Avanzamento</td><td class="n">${percentuale(c.avanzamento * 100)}</td><td></td></tr>
${riga('Lavori da eseguire', c.daEseguire, null)}</table>
<h2>Sintesi</h2><table><tr><th>Voce</th><th>Contabile</th><th>Rettificata</th></tr>
${riga('A1 Lavori eseguiti e contabilizzati (SAL)', c.a1)}
${riga(SEZIONI.a2.titolo, c.a2)}${dettaglio('a2')}${riga(SEZIONI.a3.titolo, c.a3)}${dettaglio('a3')}
${riga('A4 Riserve, maggiori oneri, caro prezzi', c.a4)}${dettaglio('a4')}${riga(SEZIONI.a5.titolo, c.a5)}${dettaglio('a5')}
${riga('TOT A', c.contabile.totA, c.rettificata.totA, 'tot')}
${riga('P1 Costi industriali', c.p1)}${riga(SEZIONI.p1e1.titolo, null, c.rettificaE1)}${riga(SEZIONI.p1e2.titolo, null, c.rettificaE2)}
${riga(SEZIONI.p2.titolo, c.p2)}${dettaglio('p2')}${riga(SEZIONI.p3.titolo, c.p3)}${dettaglio('p3')}${riga(SEZIONI.p4.titolo, c.p4)}${dettaglio('p4')}
${riga('TOT P', c.contabile.totP, c.rettificata.totP, 'tot')}
${riga(`C Spese generali (media ${percentuale(c.contabile.sgPct, 2)})`, c.contabile.sg, c.rettificata.sg)}
${riga('TOT D Totale costi', c.contabile.totD, c.rettificata.totD, 'tot')}
${riga('TOT E Utile o perdita', c.contabile.utile, c.rettificata.utile, 'tot')}
<tr><td>Utile o perdita in %</td><td class="n">${percentuale(c.contabile.utilePct)}</td><td class="n">${percentuale(c.rettificata.utilePct)}</td></tr>
${riga('Margine industriale (A − P)', c.contabile.margine, c.rettificata.margine)}
<tr><td>Margine industriale in %</td><td class="n">${percentuale(c.contabile.marginePct)}</td><td class="n">${percentuale(c.rettificata.marginePct)}</td></tr>
${riga('Utile di gara', c.utileGara, c.utileGara)}
</table></body></html>`;
  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.position = 'fixed';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);
  const doc = iframe.contentDocument!;
  doc.open();
  doc.write(corpo);
  doc.close();
  setTimeout(() => {
    iframe.contentWindow?.focus();
    iframe.contentWindow?.print();
    setTimeout(() => iframe.remove(), 1000);
  }, 50);
}
