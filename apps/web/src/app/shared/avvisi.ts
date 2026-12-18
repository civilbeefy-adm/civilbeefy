import { Injectable, inject } from '@angular/core';
import {
  MatSnackBar,
  MatSnackBarConfig,
  MatSnackBarRef,
  TextOnlySnackBar,
} from '@angular/material/snack-bar';
import { firstValueFrom } from 'rxjs';

/**
 * Durata predefinita dei messaggi senza azione (voce 4.2 della roadmap, WCAG 2.2.1): 6 secondi
 * bastano a leggere una frase breve anche a chi è distratto dal cantiere. Un messaggio con un'azione
 * («OK», «Chiudi», «Riprova») resta finché non lo si chiude, salvo durata indicata da chi lo apre.
 */
export const DURATA_AVVISO = 6000;

/** Tempo in cui un'azione si può annullare dal messaggio. */
export const TEMPO_PER_ANNULLARE = 10_000;

/**
 * Margine fra la chiusura del messaggio e l'invio dell'operazione al server: un «Annulla» premuto
 * all'ultimo istante arriva comunque prima che la voce della outbox parta.
 */
export const RITARDO_INVIO_ANNULLABILE = TEMPO_PER_ANNULLARE + 2_000;

/**
 * Messaggi brevi in basso: un solo posto per durata e «Annulla». Le pagine usano questo servizio e
 * non `MatSnackBar`; non si passa da `MAT_SNACK_BAR_DEFAULT_OPTIONS` in `app.config.ts` perché il
 * token porterebbe tutto il modulo dei messaggi nel caricamento iniziale (circa 150 kB).
 */
@Injectable({ providedIn: 'root' })
export class AvvisiService {
  private readonly snack = inject(MatSnackBar);

  /** Apre un messaggio; senza `duration` vale `DURATA_AVVISO`, o nessuna scadenza se c'è un'azione. */
  avvisa(
    testo: string,
    azione?: string,
    config: MatSnackBarConfig = {},
  ): MatSnackBarRef<TextOnlySnackBar> {
    return this.snack.open(testo, azione, { duration: azione ? 0 : DURATA_AVVISO, ...config });
  }

  /**
   * Messaggio con il pulsante «Annulla», visibile per `TEMPO_PER_ANNULLARE`.
   * Risolve a `true` se l'utente ha premuto «Annulla».
   */
  async conAnnulla(testo: string): Promise<boolean> {
    const ref = this.avvisa(testo, 'Annulla', { duration: TEMPO_PER_ANNULLARE });
    return (await firstValueFrom(ref.afterDismissed())).dismissedByAction;
  }

  /**
   * Messaggio con «Annulla» per un'azione già eseguita in locale. Se l'utente annulla chiama `annulla`
   * (che dice se la cancellazione era ancora ritirabile) e conferma l'esito con un secondo messaggio.
   * Risolve a `true` se l'azione è stata annullata, così la pagina può rimettere a posto la vista.
   */
  async annullabile(
    testo: string,
    annulla: () => Promise<boolean>,
    rimessa: string,
  ): Promise<boolean> {
    if (!(await this.conAnnulla(testo))) {
      return false;
    }
    const fatto = await annulla();
    this.avvisa(fatto ? rimessa : 'Non più annullabile: la modifica è già stata inviata');
    return fatto;
  }
}
