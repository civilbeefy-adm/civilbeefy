import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { DatiContratto } from './contabilita.model';

export interface DatiDialogoContratto {
  dati: DatiContratto;
  cantiere: string;
}

/**
 * «Dati del contratto» della Contabilità: spese generali %, utile % e giorni di pagamento dei SAL dei subappaltatori.
 * Committente, importo e costo da gara restano nella scheda cantiere.
 */
@Component({
  selector: 'app-dati-contratto-dialog',
  imports: [
    FormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
  ],
  template: `
    <h2 mat-dialog-title>Dati del contratto</h2>
    <mat-dialog-content>
      <p class="dove"><mat-icon aria-hidden="true">location_on</mat-icon>{{ data.cantiere }}</p>
      <p class="nota">
        Committente, importo e costo da gara si modificano nella scheda del cantiere.
      </p>
      <div class="griglia">
        <mat-form-field>
          <mat-label>Spese generali</mat-label>
          <input
            matInput
            type="number"
            min="0"
            max="100"
            step="0.5"
            [(ngModel)]="sg"
            data-testid="contract-overhead"
          />
          <span matTextSuffix>%</span>
          <mat-hint>Sul totale dei costi industriali</mat-hint>
        </mat-form-field>
        <mat-form-field>
          <mat-label>Utile</mat-label>
          <input
            matInput
            type="number"
            min="0"
            max="100"
            step="0.5"
            [(ngModel)]="utile"
            data-testid="contract-profit"
          />
          <span matTextSuffix>%</span>
          <mat-hint>Su costi più spese generali</mat-hint>
        </mat-form-field>
        <mat-form-field>
          <mat-label>Pagamento dei SAL dei subappaltatori</mat-label>
          <input
            matInput
            type="number"
            min="0"
            max="3650"
            step="1"
            [(ngModel)]="giorni"
            data-testid="contract-days"
          />
          <span matTextSuffix>giorni</span>
          <mat-hint>Dalla data del SAL: è la scadenza del pagamento</mat-hint>
        </mat-form-field>
      </div>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button mat-dialog-close>Annulla</button>
      <button mat-flat-button [disabled]="!valido()" (click)="salva()" data-testid="contract-save">
        Salva
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .dove {
      display: flex;
      align-items: center;
      gap: 6px;
      margin: 0 0 4px;
      color: var(--mat-sys-on-surface-variant);
    }
    .nota {
      margin: 0 0 16px;
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .griglia {
      display: grid;
      gap: 12px;
    }
  `,
})
export class DatiContrattoDialog {
  protected readonly data = inject<DatiDialogoContratto>(MAT_DIALOG_DATA);
  private readonly ref = inject<MatDialogRef<DatiContrattoDialog, DatiContratto>>(MatDialogRef);

  protected sg: number | null = this.data.dati.overheadPct;
  protected utile: number | null = this.data.dati.profitPct;
  protected giorni: number | null = this.data.dati.paymentDays;

  private static ok(v: number | null, max: number): boolean {
    return v === null || (typeof v === 'number' && v >= 0 && v <= max);
  }

  protected valido(): boolean {
    return (
      DatiContrattoDialog.ok(this.sg, 100) &&
      DatiContrattoDialog.ok(this.utile, 100) &&
      DatiContrattoDialog.ok(this.giorni, 3650) &&
      (this.giorni === null || Number.isInteger(this.giorni))
    );
  }

  protected salva(): void {
    const vuoto = (v: number | null) => (v === null || (v as unknown) === '' ? null : Number(v));
    this.ref.close({
      ...this.data.dati,
      overheadPct: vuoto(this.sg),
      profitPct: vuoto(this.utile),
      paymentDays: vuoto(this.giorni),
    });
  }
}
