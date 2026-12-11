import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { Referente, ReferenteInput } from './console-api.service';

/** Nuovo referente o modifica di uno esistente. Risolve con i dati inseriti. */
@Component({
  selector: 'app-console-referente',
  imports: [
    FormsModule,
    MatButtonModule,
    MatCheckboxModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
  ],
  template: `
    <h2 mat-dialog-title>{{ data.referente ? 'Modifica referente' : 'Nuovo referente' }}</h2>
    <form (ngSubmit)="ref.close(value())" #form="ngForm">
      <mat-dialog-content class="form">
        <div class="row">
          <mat-form-field>
            <mat-label>Nome</mat-label>
            <input matInput name="firstName" [(ngModel)]="firstName" required maxlength="100" />
          </mat-form-field>
          <mat-form-field>
            <mat-label>Cognome</mat-label>
            <input matInput name="lastName" [(ngModel)]="lastName" required maxlength="100" />
          </mat-form-field>
        </div>
        <mat-form-field>
          <mat-label>Email</mat-label>
          <input
            matInput
            autocomplete="off"
            spellcheck="false"
            type="email"
            name="email"
            [(ngModel)]="email"
            required
            maxlength="255"
          />
        </mat-form-field>
        <div class="row">
          <mat-form-field>
            <mat-label>Telefono</mat-label>
            <input
              matInput
              type="tel"
              autocomplete="off"
              name="phone"
              [(ngModel)]="phone"
              maxlength="40"
            />
          </mat-form-field>
          <mat-form-field>
            <mat-label>Ruolo in azienda</mat-label>
            <input matInput name="jobRole" [(ngModel)]="jobRole" maxlength="100" />
          </mat-form-field>
        </div>
        <mat-checkbox
          name="primary"
          [(ngModel)]="primary"
          [disabled]="data.referente?.primary ?? false"
        >
          Referente principale
        </mat-checkbox>
        <p class="muted">
          Il referente principale è uno solo: sceglierne un altro toglie il ruolo al precedente. Non
          modifica l'account amministratore già creato.
        </p>
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close>Annulla</button>
        <button mat-flat-button type="submit" [disabled]="form.invalid" data-testid="save-contact">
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
      min-width: min(480px, 80vw);
    }
    .row {
      display: flex;
      gap: 12px;
    }
    .row mat-form-field {
      flex: 1;
    }
  `,
})
export class ReferenteDialog {
  readonly data = inject<{ referente: Referente | null }>(MAT_DIALOG_DATA);
  readonly ref = inject(MatDialogRef<ReferenteDialog, ReferenteInput>);

  firstName = this.data.referente?.firstName ?? '';
  lastName = this.data.referente?.lastName ?? '';
  email = this.data.referente?.email ?? '';
  phone = this.data.referente?.phone ?? '';
  jobRole = this.data.referente?.jobRole ?? '';
  primary = this.data.referente?.primary ?? false;

  value(): ReferenteInput {
    return {
      firstName: this.firstName.trim(),
      lastName: this.lastName.trim(),
      email: this.email.trim(),
      phone: this.phone.trim() || null,
      jobRole: this.jobRole.trim() || null,
      primary: this.primary,
    };
  }
}

/** Eliminazione definitiva: il pulsante si abilita solo digitando la ragione sociale. */
@Component({
  selector: 'app-console-elimina-azienda',
  imports: [FormsModule, MatButtonModule, MatDialogModule, MatFormFieldModule, MatInputModule],
  template: `
    <h2 mat-dialog-title>Eliminare definitivamente l'azienda?</h2>
    <mat-dialog-content>
      <p>
        Vengono cancellati <strong>per sempre</strong> i dati di <strong>{{ data.name }}</strong>, i
        suoi utenti nel provider di identità e i suoi file. Resta solo una voce minima nel registro
        (ragione sociale, data e autore). Non si può annullare.
      </p>
      <mat-form-field class="full">
        <mat-label>Digita la ragione sociale per confermare</mat-label>
        <input matInput [(ngModel)]="typed" autocomplete="off" data-testid="confirm-name" />
      </mat-form-field>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button [mat-dialog-close]="false">Annulla</button>
      <button
        mat-flat-button
        class="danger"
        [mat-dialog-close]="true"
        [disabled]="typed.trim() !== data.name"
        data-testid="confirm-delete"
      >
        Elimina definitivamente
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .full {
      width: 100%;
    }
    .danger {
      --mat-button-filled-container-color: var(--mat-sys-error);
      --mat-button-filled-label-text-color: var(--mat-sys-on-error);
    }
  `,
})
export class EliminaAziendaDialog {
  readonly data = inject<{ name: string }>(MAT_DIALOG_DATA);
  typed = '';
}
