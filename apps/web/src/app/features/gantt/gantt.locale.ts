import { GANTT_GLOBAL_CONFIG, GANTT_I18N_LOCALE_TOKEN, GanttGlobalConfig, GanttViewType, enUsLocale } from '@worktile/gantt';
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

const configurazione: GanttGlobalConfig = {
  locale: 'it-it',
  dateOptions: { weekStartsOn: 1 },
};

/** Provider della pagina Gantt: lingua e settimana che inizia di lunedì. */
export const GANTT_ITALIANO: Provider[] = [
  { provide: GANTT_I18N_LOCALE_TOKEN, useValue: [itIt], multi: true },
  { provide: GANTT_GLOBAL_CONFIG, useValue: configurazione },
];
