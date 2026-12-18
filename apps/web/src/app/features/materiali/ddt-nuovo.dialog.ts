import { Component, inject, viewChild } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialog, MatDialogRef } from '@angular/material/dialog';
import { openConfirm } from '../../shared/dialogo-conferma';
import { DatiSchedaDdt, DdtScheda, EsitoSchedaDdt } from './ddt-scheda.component';

/**
 * «DDT senza foto» (voce 4.6c): la scheda del DDT in una finestra, perché un DDT nuovo non ha ancora un indirizzo.
 * Salvato, la finestra si chiude e il DDT si apre nel pannello della pagina. Chiudere con dati scritti chiede conferma.
 */
@Component({
  selector: 'app-ddt-nuovo-dialog',
  host: { '(keydown.escape)': 'chiudi()' },
  imports: [DdtScheda],
  template: `<app-ddt-scheda
    pannello
    [dati]="data"
    (esito)="ref.close($event)"
    (chiudi)="chiudi()"
  />`,
  styles: `
    :host {
      display: block;
      height: 100%;
    }
  `,
})
export class DdtNuovoDialog {
  protected readonly data = inject<DatiSchedaDdt>(MAT_DIALOG_DATA);
  protected readonly ref = inject(MatDialogRef<DdtNuovoDialog, EsitoSchedaDdt>);
  private readonly dialog = inject(MatDialog);
  private readonly scheda = viewChild(DdtScheda);

  protected async chiudi(): Promise<void> {
    if (this.scheda()?.inModifica()) {
      const ok = await openConfirm(this.dialog, {
        title: 'Chiudere senza salvare?',
        message: 'I dati e le righe scritti in questo DDT andranno persi.',
        confirm: 'Chiudi senza salvare',
      });
      if (!ok) return;
    }
    this.ref.close();
  }
}
