import type { Table } from 'dexie';
import { SincronizzazioneService } from '../core/sincronizzazione/sincronizzazione.service';
import { OutboxEntry } from '../db/db-locale';
import { RITARDO_INVIO_ANNULLABILE } from './avvisi';

/** Rimozione ancora annullabile: la voce della outbox e la copia locale da rimettere. */
export interface Rimozione<R> {
  voce: OutboxEntry;
  riga: R | undefined;
}

/**
 * Toglie subito la copia locale e accoda la cancellazione con il ritardo per annullare
 * (`RITARDO_INVIO_ANNULLABILE`, voce 4.2 della roadmap).
 */
export async function rimuoviAnnullabile<R>(
  sync: SincronizzazioneService,
  tabella: Table<R, string>,
  entita: string,
  id: string,
): Promise<Rimozione<R>> {
  const riga = await tabella.get(id);
  await tabella.delete(id);
  const voce = await sync.enqueue(
    entita,
    'delete',
    { id },
    { ritardoMs: RITARDO_INVIO_ANNULLABILE },
  );
  return { voce, riga };
}

/** Annulla una rimozione non ancora inviata: `false` se la cancellazione è già partita. */
export async function annullaRimozione<R>(
  sync: SincronizzazioneService,
  tabella: Table<R, string>,
  { voce, riga }: Rimozione<R>,
): Promise<boolean> {
  if (!(await sync.ritira(voce.id))) {
    return false;
  }
  if (riga) {
    await tabella.put(riga);
  }
  return true;
}
