/** Risposte di `GET /api/dashboard/...` (vedi `CruscottoDto` nell'API). */
export interface Oggi {
  date: string;
  hoursToConfirm: number | null;
  deliveryNotesToReview: number | null;
  openReports: number | null;
  tasksOpen: number | null;
  myTasksOpen: number | null;
  myHoursToSend: boolean | null;
  reportsNotClosed: number | null;
}

export interface RapportinoOggi {
  siteId: string;
  siteCode: string;
  siteName: string;
  people: number;
  hours: number;
  status: 'missing' | 'open' | 'closed';
}

export interface Settimana {
  weekStart: string;
  hours: number;
  people: number;
}

export interface Presenze {
  date: string;
  peopleToday: number;
  hoursToday: number;
  weeks: Settimana[];
}

export interface Scadenza {
  equipmentId: string;
  equipmentName: string;
  kind: 'inspection' | 'insurance' | 'maintenance' | 'rental_end';
  date: string;
  days: number;
  siteName: string | null;
}

export interface Segnalazioni {
  open: number;
  faults: number;
  latest: {
    id: string;
    equipmentName: string;
    kind: 'fault' | 'maintenance' | 'request';
    status: 'open' | 'taken';
    description: string;
    siteName: string | null;
    createdAt: string;
  }[];
}

export type Livello = 'ok' | 'attenzione' | 'critico' | 'chiuso';

export interface StatoCantieri {
  costSource: 'manual' | 'industrial';
  sites: {
    id: string;
    code: string;
    name: string;
    status: string;
    progress: number;
    endDate: string | null;
    delayDays: number;
    costLevel: Livello | null;
    timeLevel: Livello;
    level: Livello;
    costDeviation: number | null;
    bidCost: number | null;
    costs: number | null;
  }[];
}

export interface Numeri {
  amount: number;
  invoiced: number;
  portfolio: number;
  progress: number;
  peopleToday: number;
  weeks: Settimana[];
  invoicedSource: 'manual' | 'accounting';
  sites: {
    id: string;
    code: string;
    name: string;
    amount: number;
    invoiced: number;
    portfolio: number;
    progress: number;
  }[];
}

export interface CostiOperativi {
  from: string;
  to: string;
  total: number;
  categories: {
    key: string;
    label: string;
    available: boolean;
    total: number | null;
    pending: string | null;
  }[];
  months: {
    month: string;
    personale: number;
    subappalti: number;
    materiali: number;
    noleggi: number;
    total: number;
  }[];
  sites: { id: string; code: string; name: string; total: number }[];
}
