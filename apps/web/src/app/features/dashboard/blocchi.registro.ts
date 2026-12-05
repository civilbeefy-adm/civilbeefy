import { Type } from '@angular/core';
import { AccessiRapidiBlocco } from './blocchi/accessi-rapidi.blocco';
import { DaFareBlocco } from './blocchi/da-fare.blocco';
import { AnteprimaSegnaposto, IndicatoreSegnaposto, SegnapostoBlocco } from './blocchi/segnaposto.blocco';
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
  return (!b.permesso || vis.permessi.has(b.permesso)) && (!b.funzionalita || vis.funzionalita.has(b.funzionalita));
}

const segnaposto = (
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
 * Registro dei blocchi, nell'ordine in cui compaiono. Permessi: quelli `<voce>:view` del menu.
 * I segnaposto si sostituiscono con il blocco vero nella PR del modulo corrispondente.
 */
export const BLOCCHI: BloccoDashboard[] = [
  { id: 'da-fare', titolo: 'Da fare', icona: 'task_alt', dimensione: 'medio', componente: DaFareBlocco },
  { id: 'accessi-rapidi', titolo: 'Accessi rapidi', icona: 'bolt', dimensione: 'medio', componente: AccessiRapidiBlocco },
  {
    id: 'utenti-piano',
    titolo: 'Utenti e piano',
    icona: 'groups',
    permesso: 'users:manage',
    dimensione: 'medio',
    componente: UtentiPianoBlocco,
  },
  { id: 'sincronizzazione', titolo: 'Sincronizzazione', icona: 'sync', dimensione: 'piccolo', componente: SincronizzazioneBlocco },

  segnaposto('costi-margine', 'Ricavi, costi e margine', 'monitoring', 'home-numeri:view', 'Contabilità', 'indicatori', 'grande', [
    { etichetta: 'Ricavi', formato: 'euro' },
    { etichetta: 'Costi', formato: 'euro' },
    { etichetta: 'Margine', formato: 'percentuale' },
  ]),
  segnaposto('semaforo-cantieri', 'Cantieri', 'construction', 'cantieri-elenco:view', 'Cantieri', 'semaforo'),
  segnaposto('scadenze', 'Scadenze', 'event_upcoming', 'archivio-contratti:view', 'Archivio', 'elenco'),
  segnaposto('rapportino-oggi', 'Rapportino di oggi', 'assignment', 'rapportini-giorno:view', 'Rapportini', 'azione'),
  segnaposto('ore-squadra', 'Ore della squadra', 'schedule', 'maestranze-ore:view', 'Maestranze', 'indicatori', 'piccolo', [
    { etichetta: 'Oggi', formato: 'numero' },
    { etichetta: 'Settimana', formato: 'numero' },
  ]),
  segnaposto('segnalazioni', 'Segnalazioni aperte', 'report', 'attrezzature-segnalazioni:view', 'Attrezzature', 'elenco', 'piccolo'),
  segnaposto('costi-operativi', 'Costi operativi', 'receipt_long', 'home-costi:view', 'Contabilità', 'elenco'),
];
