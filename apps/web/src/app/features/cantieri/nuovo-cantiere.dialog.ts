import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';

/** Anagrafica minima di un nuovo cantiere: basta il nome, il resto si completa dalla scheda. */
@Component({
  selector: 'app-nuovo-cantiere-dialog',
  imports: [
    FormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
  ],
  template: `
    <h2 mat-dialog-title>Nuovo cantiere</h2>
    <form (ngSubmit)="conferma()">
      <mat-dialog-content>
        <mat-form-field class="pieno">
          <mat-label>Nome del cantiere</mat-label>
          <input
            matInput
            name="nome"
            [ngModel]="nome()"
            (ngModelChange)="nome.set($event)"
            required
            maxlength="200"
            cdkFocusInitial
            data-testid="new-site-name"
          />
        </mat-form-field>
        <p class="nota">
          <mat-icon aria-hidden="true">info</mat-icon>
          Il cantiere nasce con il solo nome. Committente, indirizzo, importi, date e nomine si
          aggiungono dopo, dalla sua scheda.
        </p>
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close>Annulla</button>
        <button
          mat-flat-button
          type="submit"
          [disabled]="!nome().trim()"
          data-testid="new-site-confirm"
        >
          Crea cantiere
        </button>
      </mat-dialog-actions>
    </form>
  `,
  styles: `
    .pieno {
      width: 100%;
      min-width: min(420px, 80vw);
    }
    .nota {
      display: flex;
      gap: 8px;
      align-items: flex-start;
      margin: 0;
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-medium);
    }
    .nota mat-icon {
      flex: none;
      font-size: 20px;
      width: 20px;
      height: 20px;
    }
  `,
})
export class NuovoCantiereDialog {
  readonly nome = signal('');

  private readonly ref = inject<MatDialogRef<NuovoCantiereDialog, string>>(MatDialogRef);

  conferma(): void {
    const nome = this.nome().trim();
    if (nome) this.ref.close(nome);
  }
}
