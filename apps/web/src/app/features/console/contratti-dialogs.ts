import { DatePipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { Contratto, ContrattoInput, VersioneContratto } from './console-api.service';

/** Nuovo contratto o modifica dei dati: le date sono facoltative e solo informative. */
@Component({
  selector: 'app-console-contratto',
  imports: [FormsModule, MatButtonModule, MatDialogModule, MatFormFieldModule, MatInputModule],
  template: `
    <h2 mat-dialog-title>{{ data.contratto ? 'Modifica contratto' : 'Nuovo contratto' }}</h2>
    <form (ngSubmit)="ref.close(value())" #form="ngForm">
      <mat-dialog-content class="form">
        <mat-form-field>
          <mat-label>Titolo</mat-label>
          <input matInput name="title" [(ngModel)]="title" required maxlength="200" data-testid="title" />
        </mat-form-field>
        <div class="row">
          <mat-form-field>
            <mat-label>Firma</mat-label>
            <input matInput type="date" name="signedOn" [(ngModel)]="signedOn" />
          </mat-form-field>
          <mat-form-field>
            <mat-label>Decorrenza</mat-label>
            <input matInput type="date" name="startsOn" [(ngModel)]="startsOn" />
          </mat-form-field>
          <mat-form-field>
            <mat-label>Scadenza</mat-label>
            <input matInput type="date" name="endsOn" [(ngModel)]="endsOn" [min]="startsOn" />
            <mat-hint>Vuota = a tempo indeterminato</mat-hint>
          </mat-form-field>
        </div>
        <mat-form-field>
          <mat-label>Note</mat-label>
          <textarea matInput name="notes" [(ngModel)]="notes" rows="3" maxlength="2000"></textarea>
        </mat-form-field>
        <p class="muted">
          Le date sono solo informative: nessun avviso di scadenza e nessun effetto sulla licenza. Il
          file si carica dopo aver salvato il contratto.
        </p>
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close>Annulla</button>
        <button
          mat-flat-button
          type="submit"
          [disabled]="form.invalid || !title.trim() || dateErrate()"
          data-testid="save-contract"
        >
          Salva
        </button>
      </mat-dialog-actions>
    </form>
  `,
  styles: `
    .form {
      display: flex;
      flex-direction: column;
      gap: 4px;
      min-width: min(560px, 80vw);
    }
    .row {
      display: flex;
      gap: 12px;
    }
    .row mat-form-field {
      flex: 1;
    }
    .muted {
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-small);
    }
  `,
})
export class ContrattoDialog {
  readonly data = inject<{ contratto: Contratto | null }>(MAT_DIALOG_DATA);
  readonly ref = inject<MatDialogRef<ContrattoDialog, ContrattoInput>>(MatDialogRef);

  title = this.data.contratto?.title ?? '';
  signedOn = this.data.contratto?.signedOn ?? '';
  startsOn = this.data.contratto?.startsOn ?? '';
  endsOn = this.data.contratto?.endsOn ?? '';
  notes = this.data.contratto?.notes ?? '';

  /** La scadenza non può precedere la decorrenza (lo controlla anche il server). */
  dateErrate(): boolean {
    return !!this.startsOn && !!this.endsOn && this.endsOn < this.startsOn;
  }

  value(): ContrattoInput {
    return {
      title: this.title.trim(),
      signedOn: this.signedOn || null,
      startsOn: this.startsOn || null,
      endsOn: this.endsOn || null,
      notes: this.notes.trim() || null,
    };
  }
}

/** Storico delle versioni del file di un contratto; risolve con la versione da scaricare. */
@Component({
  selector: 'app-console-versioni-contratto',
  imports: [DatePipe, MatButtonModule, MatDialogModule, MatIconModule],
  template: `
    <h2 mat-dialog-title>Versioni · {{ data.titolo }}</h2>
    <mat-dialog-content>
      @if (data.versioni.length === 0) {
        <p>Nessun file caricato.</p>
      }
      <ul class="versioni">
        @for (v of data.versioni; track v.id; let i = $index) {
          <li>
            <div>
              <strong>{{ v.fileName }}</strong>
              @if (i === 0) {
                <span class="chip">Corrente</span>
              }
              <div class="muted">
                {{ dimensione(v.sizeBytes) }} · {{ v.uploadedAt | date: 'd MMM y, HH:mm' }}
                @if (v.uploadedByName) {
                  · {{ v.uploadedByName }}
                }
              </div>
              <div class="muted sha">SHA-256 {{ v.sha256 }}</div>
            </div>
            <button mat-stroked-button [mat-dialog-close]="v" data-testid="download-version">
              <mat-icon>download</mat-icon> Scarica
            </button>
          </li>
        }
      </ul>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button mat-dialog-close>Chiudi</button>
    </mat-dialog-actions>
  `,
  styles: `
    .versioni {
      list-style: none;
      margin: 0;
      padding: 0;
      min-width: min(600px, 80vw);
    }
    li {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding: 8px 0;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .muted {
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-small);
    }
    .sha {
      font-family: monospace;
      word-break: break-all;
    }
    .chip {
      margin-left: 8px;
      padding: 2px 10px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
      font: var(--mat-sys-label-small);
    }
  `,
})
export class VersioniContrattoDialog {
  readonly data = inject<{ titolo: string; versioni: VersioneContratto[] }>(MAT_DIALOG_DATA);

  dimensione(bytes: number): string {
    return bytes >= 1024 * 1024
      ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
      : `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
}
