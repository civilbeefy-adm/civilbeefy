import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';

/**
 * Su schermi stretti le tabelle Material diventano elenchi di schede (CSS in styles.scss).
 * Perché ogni valore resti riconoscibile, qui si copia il testo di ogni intestazione
 * nell'attributo `data-label` delle celle della stessa colonna. Vale per tutte le tabelle
 * `mat-table`, anche nelle finestre di dialogo, senza toccare i singoli componenti.
 */
@Injectable({ providedIn: 'root' })
export class TabelleResponsiveService {
  private readonly document = inject(DOCUMENT);
  private frame = 0;

  start(): void {
    const view = this.document.defaultView;
    if (!view || typeof MutationObserver === 'undefined') {
      return;
    }
    new MutationObserver(() => {
      view.cancelAnimationFrame(this.frame);
      this.frame = view.requestAnimationFrame(() => this.etichetta());
    }).observe(this.document.body, { childList: true, subtree: true });
  }

  private etichetta(): void {
    for (const table of Array.from(this.document.querySelectorAll('table.mat-mdc-table'))) {
      const labels = Array.from(table.querySelectorAll('tr.mat-mdc-header-row > th')).map(
        (th) => th.textContent?.trim() ?? '',
      );
      if (labels.length === 0) {
        continue;
      }
      for (const row of Array.from(table.querySelectorAll('tr.mat-mdc-row'))) {
        Array.from(row.children).forEach((cell, i) => {
          const label = labels[i];
          if (label && cell.getAttribute('data-label') !== label) {
            cell.setAttribute('data-label', label);
          } else if (!label && cell.hasAttribute('data-label')) {
            cell.removeAttribute('data-label');
          }
        });
      }
    }
  }
}
