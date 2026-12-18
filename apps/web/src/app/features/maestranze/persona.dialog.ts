import { Component, inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { DatiSchedaPersona, EsitoSchedaPersona, PersonaScheda } from './persona-scheda.component';

/**
 * La scheda in una finestra: solo per «Aggiungi persona». Le persone esistenti si aprono nel pannello laterale
 * dell'elenco (voce 4.6b, ADR 0068).
 */
@Component({
  selector: 'app-persona-dialog',
  imports: [PersonaScheda],
  template: `<app-persona-scheda
    [dati]="dati"
    (esito)="ref.close($event)"
    (chiudi)="ref.close()"
  />`,
  styles: `
    :host {
      display: block;
      max-height: 90vh;
    }
    app-persona-scheda {
      max-height: 90vh;
    }
  `,
})
export class PersonaDialog {
  protected readonly dati = inject<DatiSchedaPersona>(MAT_DIALOG_DATA);
  protected readonly ref = inject<MatDialogRef<PersonaDialog, EsitoSchedaPersona>>(MatDialogRef);
}
