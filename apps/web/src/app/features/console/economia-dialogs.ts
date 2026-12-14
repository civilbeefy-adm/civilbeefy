import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { CampoDataComponent, dataInIso } from '../../shared/campo-data.component';
import { euro } from '../../shared/euro';
import {
  CondizioneEconomica,
  CondizioneInput,
  Incasso,
  IncassoInput,
  MetodoIncasso,
  Scadenza,
  ScadenzaInput,
} from './console-api.service';
import { dayLabel, monthLabel, PAYMENT_METHOD_LABELS } from './console-labels';

const FORM_STYLES = `
  .form {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: min(560px, 80vw);
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
  }
  .row > * {
    flex: 1 1 160px;
  }
  .hint {
    margin: 0 0 12px;
    color: var(--mat-sys-on-surface-variant);
    font: var(--mat-sys-body-small);
  }
  .preview {
    margin: 0 0 12px;
    padding: 12px 16px;
    border-radius: var(--mat-sys-corner-medium);
    background: var(--mat-sys-surface-container);
    font: var(--mat-sys-body-medium);
  }
  .error {
    color: var(--mat-sys-error);
    font: var(--mat-sys-body-small);
  }
`;

function oggiIso(): string {
  return dataInIso(new Date());
}

/** Arrotonda al centesimo (gli importi dell'API hanno due decimali). */
function cent(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Nuova condizione economica: le condizioni non si modificano, una variazione di prezzo è una nuova
 * riga con la sua decorrenza. Si parte dai valori della condizione vigente.
 */
@Component({
  selector: 'app-console-condizione',
  imports: [
    CampoDataComponent,
    FormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
  ],
  template: `
    <h2 mat-dialog-title>Nuova condizione economica</h2>
    <form (ngSubmit)="ref.close(value())" #form="ngForm">
      <mat-dialog-content class="form">
        <p class="hint">
          Vale dalla decorrenza in poi; le condizioni precedenti restano nello storico. Importi
          netti, IVA esclusa.
        </p>
        <div class="row">
          <app-campo-data
            etichetta="Decorrenza"
            [obbligatorio]="true"
            [(valore)]="validFrom"
            testid="valid-from"
          />
          <mat-form-field>
            <mat-label>Tariffa mensile per utente (€)</mat-label>
            <input
              matInput
              type="number"
              name="unitFee"
              [(ngModel)]="unitFee"
              required
              min="0"
              step="0.01"
              data-testid="unit-fee"
            />
          </mat-form-field>
        </div>
        <div class="row">
          <mat-form-field>
            <mat-label>Sconto (%)</mat-label>
            <input
              matInput
              type="number"
              name="discount"
              [(ngModel)]="discountPercent"
              min="0"
              max="100"
              step="0.01"
            />
          </mat-form-field>
          <mat-form-field>
            <mat-label>Mesi gratuiti</mat-label>
            <input
              matInput
              type="number"
              name="freeMonths"
              [(ngModel)]="freeMonths"
              min="0"
              max="120"
              step="1"
            />
            <mat-hint>Contati dalla decorrenza</mat-hint>
          </mat-form-field>
        </div>
        <div class="row">
          <mat-form-field>
            <mat-label>Aliquota IVA (%)</mat-label>
            <input
              matInput
              type="number"
              name="vatRate"
              [(ngModel)]="vatRate"
              min="0"
              max="100"
              step="0.01"
            />
          </mat-form-field>
          <mat-form-field>
            <mat-label>Giorno di scadenza</mat-label>
            <input
              matInput
              type="number"
              name="dueDay"
              [(ngModel)]="dueDay"
              min="1"
              max="28"
              step="1"
            />
            <mat-hint>Da 1 a 28 di ogni mese</mat-hint>
          </mat-form-field>
        </div>
        <mat-form-field>
          <mat-label>Prezzo di vendita una tantum (€)</mat-label>
          <input
            matInput
            type="number"
            name="salePrice"
            [(ngModel)]="salePrice"
            min="0"
            step="0.01"
          />
          <mat-hint>Facoltativo</mat-hint>
        </mat-form-field>
        <mat-form-field>
          <mat-label>Note</mat-label>
          <textarea matInput name="notes" [(ngModel)]="notes" rows="2" maxlength="2000"></textarea>
        </mat-form-field>
        @if (data.usersPurchased != null && unitFee != null) {
          <p class="preview" data-testid="pricing-preview">
            Con {{ data.usersPurchased }} utenti acquistati: {{ mensile() }} al mese più IVA.
          </p>
        }
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close>Annulla</button>
        <button
          mat-flat-button
          type="submit"
          [disabled]="form.invalid || !validFrom || !valido()"
          data-testid="save-pricing"
        >
          Registra condizione
        </button>
      </mat-dialog-actions>
    </form>
  `,
  styles: FORM_STYLES,
})
export class CondizioneDialog {
  readonly data = inject<{ current: CondizioneEconomica | null; usersPurchased: number | null }>(
    MAT_DIALOG_DATA,
  );
  readonly ref = inject<MatDialogRef<CondizioneDialog, CondizioneInput>>(MatDialogRef);

  validFrom = oggiIso();
  unitFee: number | null = this.data.current?.unitFee ?? null;
  discountPercent: number | null = this.data.current?.discountPercent ?? 0;
  freeMonths: number | null = 0;
  vatRate: number | null = this.data.current?.vatRate ?? 22;
  dueDay: number | null = this.data.current?.dueDay ?? 1;
  salePrice: number | null = null;
  notes = '';

  mensile(): string {
    const users = this.data.usersPurchased ?? 0;
    return euro(cent((this.unitFee ?? 0) * users * (1 - (this.discountPercent ?? 0) / 100)));
  }

  valido(): boolean {
    const day = this.dueDay ?? 1;
    return (this.unitFee ?? -1) >= 0 && day >= 1 && day <= 28;
  }

  value(): CondizioneInput {
    return {
      validFrom: this.validFrom,
      unitFee: cent(this.unitFee ?? 0),
      discountPercent: this.discountPercent ?? 0,
      freeMonths: this.freeMonths ?? 0,
      vatRate: this.vatRate ?? 22,
      dueDay: this.dueDay ?? 1,
      salePrice: this.salePrice == null ? null : cent(this.salePrice),
      notes: this.notes.trim() || null,
    };
  }
}

/** Correzione a mano di una scadenza (importo, data, utenti) o annullamento: resta nel registro. */
@Component({
  selector: 'app-console-scadenza',
  imports: [
    CampoDataComponent,
    FormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatSlideToggleModule,
  ],
  template: `
    <h2 mat-dialog-title>Scadenza di {{ mese }}</h2>
    <form (ngSubmit)="ref.close(value())" #form="ngForm">
      <mat-dialog-content class="form">
        <p class="hint">
          @if (data.due.generated) {
            Generata dal sistema dalla condizione vigente.
          }
          Una correzione non cambia le altre scadenze e resta nel registro dell'azienda.
        </p>
        <div class="row">
          <app-campo-data
            etichetta="Scade il"
            [obbligatorio]="true"
            [(valore)]="dueOn"
            testid="due-on"
          />
          <mat-form-field>
            <mat-label>Utenti fatturati</mat-label>
            <input
              matInput
              type="number"
              name="users"
              [(ngModel)]="usersBilled"
              required
              min="0"
              step="1"
            />
          </mat-form-field>
        </div>
        <div class="row">
          <mat-form-field>
            <mat-label>Importo netto (€)</mat-label>
            <input
              matInput
              type="number"
              name="net"
              [(ngModel)]="amountNet"
              required
              min="0"
              step="0.01"
              data-testid="amount-net"
            />
          </mat-form-field>
          <mat-form-field>
            <mat-label>Aliquota IVA (%)</mat-label>
            <input
              matInput
              type="number"
              name="vat"
              [(ngModel)]="vatRate"
              required
              min="0"
              max="100"
              step="0.01"
            />
          </mat-form-field>
        </div>
        <p class="preview">Totale con IVA: {{ lordo() }}</p>
        <mat-slide-toggle name="cancelled" [(ngModel)]="cancelled" data-testid="cancel-due">
          Annullata (non va incassata)
        </mat-slide-toggle>
        @if (cancelled && data.due.received > 0) {
          <p class="error">Ci sono incassi registrati: stornali prima di annullare la scadenza.</p>
        }
        <mat-form-field>
          <mat-label>Note</mat-label>
          <textarea matInput name="notes" [(ngModel)]="notes" rows="2" maxlength="2000"></textarea>
        </mat-form-field>
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close>Annulla</button>
        <button
          mat-flat-button
          type="submit"
          [disabled]="form.invalid || !dueOn"
          data-testid="save-due"
        >
          Salva scadenza
        </button>
      </mat-dialog-actions>
    </form>
  `,
  styles: FORM_STYLES,
})
export class ScadenzaDialog {
  readonly data = inject<{ due: Scadenza }>(MAT_DIALOG_DATA);
  readonly ref = inject<MatDialogRef<ScadenzaDialog, ScadenzaInput>>(MatDialogRef);

  readonly mese = monthLabel(this.data.due.periodMonth);
  dueOn = this.data.due.dueOn;
  usersBilled: number | null = this.data.due.usersBilled;
  amountNet: number | null = this.data.due.amountNet;
  vatRate: number | null = this.data.due.vatRate;
  cancelled = this.data.due.state === 'cancelled';
  notes = this.data.due.notes ?? '';

  lordo(): string {
    return euro(cent((this.amountNet ?? 0) * (1 + (this.vatRate ?? 0) / 100)));
  }

  value(): ScadenzaInput {
    return {
      periodMonth: this.data.due.periodMonth,
      dueOn: this.dueOn,
      usersBilled: this.usersBilled ?? 0,
      amountNet: cent(this.amountNet ?? 0),
      vatRate: this.vatRate ?? 0,
      status: this.cancelled ? 'cancelled' : 'open',
      notes: this.notes.trim() || null,
    };
  }
}

/** Incasso su una scadenza: proposto il residuo; il server rifiuta un importo oltre il dovuto. */
@Component({
  selector: 'app-console-incasso',
  imports: [
    CampoDataComponent,
    FormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
  ],
  template: `
    <h2 mat-dialog-title>Registra incasso · {{ mese }}</h2>
    <form (ngSubmit)="ref.close(value())" #form="ngForm">
      <mat-dialog-content class="form">
        <p class="hint">Restano da incassare {{ residuo }} (IVA inclusa).</p>
        <div class="row">
          <app-campo-data
            etichetta="Incassato il"
            [obbligatorio]="true"
            [(valore)]="receivedOn"
            testid="received-on"
          />
          <mat-form-field>
            <mat-label>Importo (€)</mat-label>
            <input
              matInput
              type="number"
              name="amount"
              [ngModel]="amount()"
              (ngModelChange)="amount.set($event)"
              required
              min="0.01"
              step="0.01"
              data-testid="amount"
            />
          </mat-form-field>
        </div>
        @if (eccesso()) {
          <p class="error" data-testid="excess">
            L'importo supera il residuo: correggi la scadenza se il dovuto è cambiato.
          </p>
        }
        <div class="row">
          <mat-form-field>
            <mat-label>Metodo</mat-label>
            <mat-select name="method" [(ngModel)]="method" required>
              @for (m of metodi; track m) {
                <mat-option [value]="m">{{ labels[m] }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field>
            <mat-label>Numero di fattura</mat-label>
            <input matInput name="invoiceRef" [(ngModel)]="invoiceRef" maxlength="100" />
            <mat-hint>Solo un riferimento</mat-hint>
          </mat-form-field>
        </div>
        <mat-form-field>
          <mat-label>Note</mat-label>
          <textarea matInput name="notes" [(ngModel)]="notes" rows="2" maxlength="2000"></textarea>
        </mat-form-field>
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close>Annulla</button>
        <button
          mat-flat-button
          type="submit"
          [disabled]="form.invalid || !receivedOn || eccesso() || (amount() ?? 0) <= 0"
          data-testid="save-receipt"
        >
          Registra incasso
        </button>
      </mat-dialog-actions>
    </form>
  `,
  styles: FORM_STYLES,
})
export class IncassoDialog {
  readonly data = inject<{ due: Scadenza }>(MAT_DIALOG_DATA);
  readonly ref = inject<MatDialogRef<IncassoDialog, IncassoInput>>(MatDialogRef);

  readonly mese = monthLabel(this.data.due.periodMonth);
  readonly residuo = euro(this.data.due.balance);
  readonly metodi: MetodoIncasso[] = ['transfer', 'card', 'cash', 'other'];
  readonly labels = PAYMENT_METHOD_LABELS;
  readonly amount = signal<number | null>(this.data.due.balance);
  readonly eccesso = computed(() => cent(this.amount() ?? 0) > this.data.due.balance);
  receivedOn = oggiIso();
  method: MetodoIncasso = 'transfer';
  invoiceRef = '';
  notes = '';

  value(): IncassoInput {
    return {
      receivedOn: this.receivedOn,
      amount: cent(this.amount() ?? 0),
      method: this.method,
      invoiceRef: this.invoiceRef.trim() || null,
      notes: this.notes.trim() || null,
    };
  }
}

/** Storno di un incasso sbagliato: lo annulla per intero, con il motivo (resta nello storico). */
@Component({
  selector: 'app-console-storno',
  imports: [
    CampoDataComponent,
    FormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
  ],
  template: `
    <h2 mat-dialog-title>Storna incasso di {{ importo }}</h2>
    <form (ngSubmit)="ref.close(value())" #form="ngForm">
      <mat-dialog-content class="form">
        <p class="hint">
          L'incasso del {{ giorno }} non si cancella: si registra un movimento di segno opposto, e
          la scadenza torna da incassare.
        </p>
        <app-campo-data
          etichetta="Data dello storno"
          [obbligatorio]="true"
          [(valore)]="receivedOn"
        />
        <mat-form-field>
          <mat-label>Motivo</mat-label>
          <textarea
            matInput
            name="notes"
            [(ngModel)]="notes"
            rows="2"
            required
            maxlength="2000"
            data-testid="reversal-reason"
          ></textarea>
        </mat-form-field>
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close>Annulla</button>
        <button
          mat-flat-button
          type="submit"
          [disabled]="form.invalid || !receivedOn || !notes.trim()"
          data-testid="save-reversal"
        >
          Storna incasso
        </button>
      </mat-dialog-actions>
    </form>
  `,
  styles: FORM_STYLES,
})
export class StornoDialog {
  readonly data = inject<{ receipt: Incasso }>(MAT_DIALOG_DATA);
  readonly ref =
    inject<MatDialogRef<StornoDialog, { receivedOn: string; notes: string }>>(MatDialogRef);

  readonly importo = euro(this.data.receipt.amount);
  readonly giorno = dayLabel(this.data.receipt.receivedOn);
  receivedOn = oggiIso();
  notes = '';

  value(): { receivedOn: string; notes: string } {
    return { receivedOn: this.receivedOn, notes: this.notes.trim() };
  }
}
