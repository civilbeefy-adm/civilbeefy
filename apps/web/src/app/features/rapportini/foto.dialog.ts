import { Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { AllegatiComponent } from '../allegati/allegati.component';

export interface DatiDialogoFoto {
  titolo: string;
  sottotitolo?: string;
  entityType: string;
  entityId: string;
}

/**
 * Foto di un compito o di un esito (voce 1.13c). Una finestra a parte perché l'elenco degli allegati è uno per
 * pagina: chi la apre ricarica i propri allegati alla chiusura.
 */
@Component({
  selector: 'app-foto-dialog',
  imports: [AllegatiComponent, MatButtonModule, MatDialogModule],
  template: `
    <h2 mat-dialog-title>{{ data.titolo }}</h2>
    <mat-dialog-content>
      @if (data.sottotitolo) {
        <p class="sotto">{{ data.sottotitolo }}</p>
      }
      <app-attachments [entityType]="data.entityType" [entityId]="data.entityId" />
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button mat-dialog-close>Chiudi</button>
    </mat-dialog-actions>
  `,
  styles: `
    .sotto {
      margin: 0 0 8px;
      color: var(--mat-sys-on-surface-variant);
    }
  `,
})
export class FotoDialog {
  protected readonly data = inject<DatiDialogoFoto>(MAT_DIALOG_DATA);
}
