import { Type } from '@angular/core';
import { AccessiRapidiBlocco } from './blocchi/accessi-rapidi.blocco';
import { CostiOperativiBlocco } from './blocchi/costi-operativi.blocco';
import { NumeriBlocco } from './blocchi/numeri.blocco';
import { OperativaOggiBlocco } from './blocchi/operativa-oggi.blocco';
import { PresenzeBlocco } from './blocchi/presenze.blocco';
import { RapportinoOggiBlocco } from './blocchi/rapportino-oggi.blocco';
import { ScadenzeBlocco } from './blocchi/scadenze.blocco';
import { SegnalazioniBlocco } from './blocchi/segnalazioni.blocco';
import { SemaforoCantieriBlocco } from './blocchi/semaforo-cantieri.blocco';
import { LayoutDashboard } from '../../db/db-locale';
import {
  AnteprimaSegnaposto,
  IndicatoreSegnaposto,
  SegnapostoBlocco,
} from './blocchi/segnaposto.blocco';
import { SincronizzazioneBlocco } from './blocchi/sincronizzazione.blocco';
import { UtentiPianoBlocco } from './blocchi/utenti-piano.blocco';

export type DimensioneBlocco = 'piccolo' | 'medio' | 'grande';

/**
 * Un blocco della dashboard. La visibilità dipende solo da permesso e funzionalità di piano, mai dal
 * nome del ruolo. Un modulo nuovo aggiunge qui il proprio blocco: la pagina non cambia.
 */
export interface BloccoDashboard {
  id: string;
  titolo: string;
  icona: string;
  permesso?: string;
  /** Permessi aggiuntivi, tutti richiesti (es. il semaforo: elenco cantieri e area direzione). */
  permessiAnche?: string[];
  funzionalita?: string;
  dimensione: DimensioneBlocco;
  componente: Type<unknown>;
  /** Ingressi del componente (es. il modulo atteso di un segnaposto). */
  ingressi?: Record<string, unknown>;
  /** Presente solo sui blocchi il cui modulo non esiste ancora: il blocco è un segnaposto. */
  moduloAtteso?: string;
}

export interface VisibilitaBlocchi {
  permessi: ReadonlySet<string>;
  funzionalita: ReadonlySet<string>;
}

/** Vero se l'utente ha il permesso (e il piano la funzionalità) richiesti dal blocco. */
export function bloccoVisibile(b: BloccoDashboard, vis: VisibilitaBlocchi): boolean {
  return (
    (!b.permesso || vis.permessi.has(b.permesso)) &&
    (b.permessiAnche ?? []).every((p) => vis.permessi.has(p)) &&
    (!b.funzionalita || vis.funzionalita.has(b.funzionalita))
  );
}

/** Crea un blocco segnaposto per un modulo non ancora fatto (nessuno, oggi: restano per i moduli futuri). */
export const segnaposto = (
  id: string,
  titolo: string,
  icona: string,
  permesso: string,
  moduloAtteso: string,
  anteprima: AnteprimaSegnaposto,
  dimensione: DimensioneBlocco = 'medio',
  indicatori: IndicatoreSegnaposto[] = [],
): BloccoDashboard => ({
  id,
  titolo,
  icona,
  permesso,
  dimensione,
  moduloAtteso,
  componente: SegnapostoBlocco,
  ingressi: { modulo: moduloAtteso, anteprima, indicatori },
});

/**
 * Registro dei blocchi, nell'ordine predefinito. Permessi: quelli `<voce>:view` del menu, gli stessi che il server
 * controlla sull'endpoint del blocco (voce 1.8d). Composizione per ruolo (scheda, D5): Proprietà e Manager tutto;
 * capocantiere operativa, rapportino, ore e presenze, segnalazioni e scadenze; operaio e caposquadra l'operativa.
 */
export const BLOCCHI: BloccoDashboard[] = [
  {
    id: 'operativa-oggi',
    titolo: 'Operativa di oggi',
    icona: 'task_alt',
    dimensione: 'medio',
    componente: OperativaOggiBlocco,
  },
  {
    id: 'rapportino-oggi',
    titolo: 'Rapportino di oggi',
    icona: 'assignment',
    permesso: 'rapportini-giorno:view',
    dimensione: 'medio',
    componente: RapportinoOggiBlocco,
  },
  {
    id: 'numeri',
    titolo: 'Numeri',
    icona: 'monitoring',
    permesso: 'home-numeri:view',
    dimensione: 'grande',
    componente: NumeriBlocco,
  },
  {
    id: 'semaforo-cantieri',
    titolo: 'Semaforo cantieri',
    icona: 'traffic',
    permesso: 'cantieri-elenco:view',
    permessiAnche: ['home-numeri:view'],
    dimensione: 'medio',
    componente: SemaforoCantieriBlocco,
  },
  {
    id: 'presenze',
    titolo: 'Ore e presenze',
    icona: 'schedule',
    permesso: 'maestranze-personale:view',
    dimensione: 'medio',
    componente: PresenzeBlocco,
  },
  {
    id: 'costi-operativi',
    titolo: 'Costi operativi',
    icona: 'receipt_long',
    permesso: 'home-costi:view',
    dimensione: 'grande',
    componente: CostiOperativiBlocco,
  },
  {
    id: 'segnalazioni',
    titolo: 'Segnalazioni aperte',
    icona: 'report',
    permesso: 'attrezzature-segnalazioni:edit',
    dimensione: 'medio',
    componente: SegnalazioniBlocco,
  },
  {
    id: 'scadenze',
    titolo: 'Scadenze dei mezzi',
    icona: 'event_upcoming',
    permesso: 'attrezzature-inventario:view',
    dimensione: 'medio',
    componente: ScadenzeBlocco,
  },
  {
    id: 'accessi-rapidi',
    titolo: 'Accessi rapidi',
    icona: 'bolt',
    dimensione: 'medio',
    componente: AccessiRapidiBlocco,
  },
  {
    id: 'utenti-piano',
    titolo: 'Utenti e piano',
    icona: 'groups',
    permesso: 'users:manage',
    dimensione: 'medio',
    componente: UtentiPianoBlocco,
  },
  {
    id: 'sincronizzazione',
    titolo: 'Sincronizzazione',
    icona: 'sync',
    dimensione: 'piccolo',
    componente: SincronizzazioneBlocco,
  },
];

export const DIMENSIONI: DimensioneBlocco[] = ['piccolo', 'medio', 'grande'];
export const VERSIONE_LAYOUT = 1;

/** Un blocco con la disposizione scelta dall'utente. */
export interface BloccoDisposto {
  blocco: BloccoDashboard;
  visibile: boolean;
  dimensione: DimensioneBlocco;
}

/**
 * Applica la disposizione salvata ai blocchi visibili per permesso: ordine, visibilità, dimensione. I blocchi che la
 * disposizione non conosce (nuovi moduli) vanno in fondo, visibili; gli id salvati che non esistono più si ignorano.
 */
export function disponi(
  blocchi: BloccoDashboard[],
  layout: LayoutDashboard | null,
): BloccoDisposto[] {
  const salvati = new Map((layout?.blocchi ?? []).map((b) => [b.id, b]));
  const conosciuti = blocchi
    .filter((b) => salvati.has(b.id))
    .sort((a, b) => salvati.get(a.id)!.ordine - salvati.get(b.id)!.ordine);
  const nuovi = blocchi.filter((b) => !salvati.has(b.id));
  return [...conosciuti, ...nuovi].map((blocco) => {
    const s = salvati.get(blocco.id);
    const dimensione = DIMENSIONI.includes(s?.dimensione as DimensioneBlocco)
      ? (s!.dimensione as DimensioneBlocco)
      : blocco.dimensione;
    return { blocco, visibile: s?.visibile ?? true, dimensione };
  });
}

/**
 * Disposizione da salvare. Conserva le voci salvate dei blocchi che questo utente oggi non vede (un permesso tolto e
 * ridato non perde la scelta), dopo quelli visibili.
 */
export function layoutDa(
  disposti: BloccoDisposto[],
  precedente: LayoutDashboard | null,
): LayoutDashboard {
  const mostrati = new Set(disposti.map((d) => d.blocco.id));
  const altri = (precedente?.blocchi ?? []).filter((b) => !mostrati.has(b.id));
  return {
    versione: VERSIONE_LAYOUT,
    blocchi: [
      ...disposti.map((d, ordine) => ({
        id: d.blocco.id,
        visibile: d.visibile,
        ordine,
        dimensione: d.dimensione,
      })),
      ...altri.map((b, i) => ({ ...b, ordine: disposti.length + i })),
    ],
  };
}
