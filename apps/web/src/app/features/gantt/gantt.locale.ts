import {
  GANTT_GLOBAL_CONFIG,
  GANTT_I18N_LOCALE_TOKEN,
  GanttGlobalConfig,
  GanttViewType,
  enUsLocale,
} from '@worktile/gantt';
import { it } from 'date-fns/locale';
import { Provider } from '@angular/core';

/** Italiano per le intestazioni del calendario: struttura di `enUsLocale`, etichette e mesi in italiano. */
const itIt = {
  ...enUsLocale,
  id: 'it-it',
  dateLocale: it,
  views: {
    [GanttViewType.hour]: { ...enUsLocale.views.hour, label: 'Ore' },
    [GanttViewType.day]: { ...enUsLocale.views.day, label: 'Giorni' },
    [GanttViewType.week]: { ...enUsLocale.views.week, label: 'Settimane' },
    [GanttViewType.month]: { ...enUsLocale.views.month, label: 'Mesi' },
    [GanttViewType.quarter]: { ...enUsLocale.views.quarter, label: 'Trimestri' },
    [GanttViewType.year]: { ...enUsLocale.views.year, label: 'Anni' },
  },
};

/**
 * Tema della libreria sulle variabili di sistema: tema chiaro e scuro e marchio del cliente si applicano da soli.
 * La libreria scrive questi valori come proprietà CSS sul proprio elemento, quindi non bastano variabili ereditate.
 */
const tema = {
  primary: 'var(--mat-sys-primary)',
  danger: 'var(--mat-sys-error)',
  highlight: 'var(--mat-sys-tertiary)',
  background: 'var(--mat-sys-surface)',
  text: {
    main: 'var(--mat-sys-on-surface)',
    muted: 'var(--mat-sys-on-surface-variant)',
    light: 'var(--mat-sys-outline)',
    inverse: 'var(--mat-sys-on-primary)',
  },
  gray: {
    100: 'var(--mat-sys-surface-container-lowest)',
    200: 'var(--mat-sys-surface-container-low)',
    300: 'var(--mat-sys-surface-container)',
    400: 'var(--mat-sys-outline-variant)',
    500: 'var(--mat-sys-outline-variant)',
    600: 'var(--mat-sys-outline)',
  },
};

const configurazione: GanttGlobalConfig = {
  locale: 'it-it',
  dateOptions: { weekStartsOn: 1 },
  styleOptions: { defaultTheme: 'default', themes: { default: tema } },
};

/** Provider della pagina Gantt: lingua e settimana che inizia di lunedì. */
export const GANTT_ITALIANO: Provider[] = [
  { provide: GANTT_I18N_LOCALE_TOKEN, useValue: itIt, multi: true },
  { provide: GANTT_GLOBAL_CONFIG, useValue: configurazione },
];
