import { MatPaginatorIntl } from '@angular/material/paginator';

/** Testi italiani del paginatore Material: `providers: [{ provide: MatPaginatorIntl, useFactory: paginatoreItaliano }]`. */
export function paginatoreItaliano(): MatPaginatorIntl {
  const intl = new MatPaginatorIntl();
  intl.itemsPerPageLabel = 'Per pagina';
  intl.nextPageLabel = 'Pagina successiva';
  intl.previousPageLabel = 'Pagina precedente';
  intl.firstPageLabel = 'Prima pagina';
  intl.lastPageLabel = 'Ultima pagina';
  intl.getRangeLabel = (pagina, dimensione, totale) => {
    if (totale === 0) return '0 di 0';
    const da = pagina * dimensione + 1;
    return `${da}–${Math.min(da + dimensione - 1, totale)} di ${totale}`;
  };
  return intl;
}
