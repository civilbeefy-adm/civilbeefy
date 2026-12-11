/** Stili comuni agli elenchi dei blocchi (righe con icona di stato, testo e dettaglio). */
export const STILI_ELENCO = `
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: 2px 12px;
    min-height: 48px;
    padding: 6px 0;
    border-top: 1px solid var(--mat-sys-outline-variant);
  }
  li mat-icon {
    font-size: 20px;
    width: 20px;
    height: 20px;
    color: var(--mat-sys-on-surface-variant);
  }
  li .grave mat-icon,
  li mat-icon.grave {
    color: var(--mat-sys-error);
  }
  li mat-icon.attenzione {
    color: var(--app-warning);
  }
  .titolo {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font: var(--mat-sys-body-medium);
  }
  .sotto {
    display: block;
    font: var(--mat-sys-body-small);
    color: var(--mat-sys-on-surface-variant);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .quando {
    font: var(--mat-sys-label-large);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    text-align: right;
  }
  .quando.grave {
    color: var(--mat-sys-error);
  }
  .vuoto,
  .nota {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0;
    font: var(--mat-sys-body-medium);
    color: var(--mat-sys-on-surface-variant);
  }
  .nota {
    margin-top: 8px;
    font: var(--mat-sys-body-small);
  }
`;
