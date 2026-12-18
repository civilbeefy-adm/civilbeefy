import { Component, inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import {
  AttrezzaturaScheda,
  DatiSchedaAttrezzatura,
  EsitoSchedaAttrezzatura,
} from './attrezzatura-scheda.component';

/**
 * La scheda in una finestra: per le nuove attrezzature e per inventario e noleggi, che non hanno ancora il
 * pannello laterale (voce 4.6a: il parco apre il dettaglio nel pannello).
 */
@Component({
  selector: 'app-attrezzatura-dialog',
  imports: [AttrezzaturaScheda],
  template: `<app-attrezzatura-scheda
    [dati]="dati"
    (esito)="ref.close($event)"
    (chiudi)="ref.close()"
  />`,
  styles: `
    :host {
      display: block;
      max-height: 90vh;
    }
    app-attrezzatura-scheda {
      max-height: 90vh;
    }
  `,
})
export class AttrezzaturaDialog {
  protected readonly dati = inject<DatiSchedaAttrezzatura>(MAT_DIALOG_DATA);
  protected readonly ref =
    inject<MatDialogRef<AttrezzaturaDialog, EsitoSchedaAttrezzatura>>(MatDialogRef);
}
