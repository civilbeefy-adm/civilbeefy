import { euro } from '../../shared/euro';
import { Ddt, VoceWbs } from '../materiali/materiali.service';
import { ETICHETTE_EVENTO, SalSubappalto, dataIt } from './contabilita.model';

const html = (t: string | number | null | undefined) =>
  String(t ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * «Scarica la stampa del SAL»: un documento semplice, in bianco e nero, stampato (o salvato in PDF) dalla stampa del
 * browser da un iframe nascosto. Nessuna libreria esterna.
 */
export function stampaSal(
  s: SalSubappalto,
  cantiere: string,
  wbs: readonly VoceWbs[],
  ddt: readonly Ddt[],
): void {
  const voce = (id: string) => {
    const v = wbs.find((x) => x.id === id);
    return v ? `${v.code} ${v.name}` : 'Attività';
  };
  const bolla = (id: string) => {
    const d = ddt.find((x) => x.id === id);
    return d
      ? `DDT ${d.number ? 'n. ' + d.number : ''} ${d.supplierName ?? ''} ${dataIt(d.noteDate)}`
      : 'DDT';
  };
  const righe = (titolo: string, voci: [string, string][]) =>
    voci.length
      ? `<h2>${titolo}</h2><table>${voci.map(([a, b]) => `<tr><td>${html(a)}</td><td class="n">${html(b)}</td></tr>`).join('')}</table>`
      : '';
  const corpo = `<!doctype html><html lang="it"><head><meta charset="utf-8"><title>SAL ${html(s.number)} ${html(s.companyName)}</title>
<style>
body{font:12pt/1.4 system-ui,sans-serif;margin:24mm 18mm}
h1{font-size:18pt;margin:0 0 4pt}h2{font-size:12pt;margin:18pt 0 6pt}
p{margin:0 0 4pt}table{width:100%;border-collapse:collapse}
td{padding:4pt 0;border-bottom:0.5pt solid}td.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.firme{display:flex;gap:40pt;margin-top:48pt}.firme div{flex:1;border-top:0.5pt solid;padding-top:4pt}
</style></head><body>
<h1>Stato di avanzamento lavori n. ${html(s.number)}</h1>
<p><strong>Ditta:</strong> ${html(s.companyName)}</p>
<p><strong>Cantiere:</strong> ${html(cantiere)}</p>
<p><strong>Data del SAL:</strong> ${dataIt(s.salDate)}</p>
<p><strong>Stato:</strong> ${s.status === 'confirmed' ? 'confermato' : 'da confermare'}${s.paidOn ? ', pagato il ' + dataIt(s.paidOn) : s.dueDate ? ', da pagare entro il ' + dataIt(s.dueDate) : ''}</p>
${s.description ? `<p><strong>Lavori:</strong> ${html(s.description)}</p>` : ''}
${righe('Importi', [
  [
    'Importo progressivo a tutto il SAL',
    s.progressiveAmount != null ? euro(s.progressiveAmount) : '—',
  ],
  ['Importo di questo SAL', euro(s.amount)],
  ['Ritenute', euro(s.retention)],
  ['Netto da pagare', euro(s.amount - s.retention)],
])}
${righe(
  'Ripartizione sulle attività',
  s.splits.map((r) => [voce(r.wbsTaskId), euro(r.amount)]),
)}
${righe(
  'Fornitura e posa',
  s.deliveryNotes.map((d) => [
    d.deliveryNoteId ? bolla(d.deliveryNoteId) : (d.description ?? ''),
    d.amount != null ? euro(d.amount) : '',
  ]),
)}
${righe(
  'Registro',
  s.log.map((e) => [
    ETICHETTE_EVENTO[e.action],
    `${e.byName ?? ''} ${new Date(e.at).toLocaleString('it-IT')}`,
  ]),
)}
<div class="firme"><div>Il subappaltatore</div><div>L'impresa</div></div>
</body></html>`;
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
