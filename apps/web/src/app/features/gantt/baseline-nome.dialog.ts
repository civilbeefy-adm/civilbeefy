import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';

export interface DatiDialogoBaseline {
  /** Numero di attività che finiranno nella fotografia. */
  attivita: number;
  proposta: string;
}

/** Chiede il nome della baseline da salvare: fotografa il piano com'è adesso. */
@Component({
  selector: 'app-baseline-nome-dialog',
  imports: [FormsModule, MatButtonModule, MatDialogModule, MatFormFieldModule, MatInputModule],
  template: `
    <h2 mat-dialog-title>Salva baseline</h2>
    <mat-dialog-content>
      <p class="nota">
        Fotografa le date attuali di {{ data.attivita }}
        {{ data.attivita === 1 ? 'attività' : 'attività' }}: il confronto mostrerà di quanto il
        piano si è spostato da questo momento in poi.
      </p>
      <mat-form-field class="campo">
        <mat-label>Nome</mat-label>
        <input
          matInput
          [(ngModel)]="nome"
          maxlength="100"
          (keydown.enter)="salva()"
          data-testid="baseline-name"
        />
      </mat-form-field>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button mat-dialog-close>Annulla</button>
      <button
        mat-flat-button
        (click)="salva()"
        [disabled]="!nome.trim()"
        data-testid="baseline-save"
      >
        Salva baseline
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .nota {
      color: var(--mat-sys-on-surface-variant);
      margin: 0 0 16px;
    }
    .campo {
      width: 100%;
    }
  `,
})
export class BaselineNomeDialog {
  protected readonly data = inject<DatiDialogoBaseline>(MAT_DIALOG_DATA);
  private readonly ref = inject<MatDialogRef<BaselineNomeDialog, string>>(MatDialogRef);
  protected nome = this.data.proposta;

  protected salva(): void {
    if (this.nome.trim()) {
      this.ref.close(this.nome.trim());
    }
  }
}
