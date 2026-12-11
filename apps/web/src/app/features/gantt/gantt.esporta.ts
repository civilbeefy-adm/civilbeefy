import { RigaWbs } from './gantt.controllo';

/** Scarica un file generato nel browser (nessun invio al server). */
export function scarica(nome: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Nome di file sicuro: lettere, numeri, trattini. */
export function nomeFile(...parti: string[]): string {
  return (
    parti
      .join('-')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^A-Za-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .toLowerCase() || 'gantt'
  );
}

const ESCAPE: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};
export const escapaHtml = (s: string): string => s.replace(/[&<>"']/g, (c) => ESCAPE[c]);

const data = (g: string) => g.split('-').reverse().join('/');

/** Documento HTML della WBS pronto per la stampa (tutto il testo è escapato). */
export function htmlWbs(titolo: string, righe: readonly RigaWbs[]): string {
  const corpo = righe
    .map(
      (r) =>
        `<tr${r.eGruppo ? ' class="gruppo"' : ''}><td>${escapaHtml(r.codice)}</td>` +
        `<td style="padding-left:${8 + r.livello * 16}px">${escapaHtml(r.attivita.name)}</td>` +
        `<td>${data(r.attivita.startDate)}</td><td>${data(r.attivita.endDate)}</td>` +
        `<td class="n">${r.attivita.milestone ? '—' : r.giorniLavorativi}</td>` +
        `<td class="n">${r.attivita.milestone ? '—' : r.attivita.progress + '%'}</td>` +
        `<td>${escapaHtml(r.attivita.assignee ?? '')}</td></tr>`,
    )
    .join('');
  return (
    `<!doctype html><html lang="it"><head><meta charset="utf-8"><title>${escapaHtml(titolo)}</title><style>` +
    'body{font:12px system-ui,sans-serif;margin:16px}h1{font-size:16px}table{border-collapse:collapse;width:100%}' +
    'th,td{border-bottom:1px solid #bbb;padding:4px 8px;text-align:left}th{border-bottom:2px solid #333}' +
    '.n{text-align:right}.gruppo td{font-weight:600}</style></head><body>' +
    `<h1>${escapaHtml(titolo)}</h1><table><thead><tr><th>WBS</th><th>Attività</th><th>Inizio</th><th>Fine</th>` +
    `<th class="n">Giorni lav.</th><th class="n">Avanz.</th><th>Responsabile</th></tr></thead><tbody>${corpo}</tbody></table>` +
    '</body></html>'
  );
}

/** Stampa un documento HTML in un iframe nascosto, così il resto dell'app (menu, barre) non finisce sul foglio. */
export function stampaHtml(html: string): void {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  document.body.appendChild(frame);
  const doc = frame.contentDocument!;
  doc.open();
  doc.write(html);
  doc.close();
  const pulisci = () => setTimeout(() => frame.remove(), 1000);
  const stampa = () => {
    frame.contentWindow!.focus();
    frame.contentWindow!.print();
    pulisci();
  };
  // Le immagini (il Gantt catturato) vanno caricate prima di stampare.
  const img = doc.querySelector('img');
  if (img && !img.complete) {
    img.onload = stampa;
  } else {
    setTimeout(stampa, 50);
  }
}

/** Documento HTML con la sola immagine del Gantt catturato, adattata alla larghezza del foglio. */
export function htmlImmagine(titolo: string, dataUrl: string): string {
  return (
    `<!doctype html><html lang="it"><head><meta charset="utf-8"><title>${escapaHtml(titolo)}</title>` +
    '<style>@page{size:landscape;margin:10mm}body{margin:0}h1{font:600 14px system-ui,sans-serif;margin:0 0 8px}' +
    'img{width:100%;height:auto;display:block}</style></head><body>' +
    `<h1>${escapaHtml(titolo)}</h1><img alt="Gantt" src="${dataUrl}"></body></html>`
  );
}
