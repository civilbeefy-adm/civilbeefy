import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { Attrezzatura, libere, sulCantiere } from './attrezzature.model';

export interface DatiDialogoCarica {
  /** Attrezzature del parco non vendute. */
  parco: Attrezzatura[];
  siteId: string;
  cantiere: string;
  /** Attrezzatura già scelta (cambio di quantità o rilascio dalla riga). */
  scelta?: Attrezzatura;
}

export interface EsitoDialogoCarica {
  attrezzatura: Attrezzatura;
  quantita: number;
}

/** «Carica dal parco» su un cantiere, o cambia la quantità caricata (0 = rilascia tutto). */
@Component({
  selector: 'app-carica-dialog',
  imports: [
    FormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
  ],
  template: `
    <h2 mat-dialog-title>{{ data.scelta ? data.scelta.name : 'Carica dal parco' }}</h2>
    <mat-dialog-content>
      <p class="dove"><mat-icon aria-hidden="true">location_on</mat-icon>{{ data.cantiere }}</p>
      @if (!data.scelta) {
        <mat-form-field class="pieno">
          <mat-label>Attrezzatura</mat-label>
          <mat-select
            [ngModel]="id()"
            (ngModelChange)="scegli($event)"
            data-testid="load-equipment"
          >
            @for (a of disponibili(); track a.id) {
              <mat-option [value]="a.id">
                {{ a.name }}{{ a.serial ? ' · ' + a.serial : '' }}
                <span class="libere">
                  — {{ a.detailed ? 'disponibile' : libere(a) + ' libere' }}</span
                >
              </mat-option>
            }
          </mat-select>
          @if (disponibili().length === 0) {
            <mat-hint>Nel parco non c'è niente di libero da caricare</mat-hint>
          }
        </mat-form-field>
      }
      @if (attrezzatura(); as a) {
        @if (a.detailed) {
          <p>
            {{ quiOra() > 0 ? 'È su questo cantiere.' : 'Verrà caricata su questo cantiere.' }}
          </p>
        } @else {
          <mat-form-field class="corto">
            <mat-label>Quantità su questo cantiere</mat-label>
            <input
              matInput
              type="number"
              name="quantita"
              [(ngModel)]="quantita"
              min="0"
              [max]="massimo()"
              step="1"
              data-testid="load-quantity"
            />
            <mat-hint>Al massimo {{ massimo() }} (0 = rilascia tutto)</mat-hint>
          </mat-form-field>
        }
      }
    </mat-dialog-content>
    <mat-dialog-actions>
      @if (data.scelta && quiOra() > 0) {
        <button mat-button (click)="rilascia()">
          <mat-icon>logout</mat-icon>Rilascia dal cantiere
        </button>
      }
      <span class="spacer"></span>
      <button mat-button mat-dialog-close>Annulla</button>
      @if (!attrezzatura()?.detailed || quiOra() === 0) {
        <button
          mat-flat-button
          [disabled]="!valido()"
          (click)="conferma()"
          data-testid="load-confirm"
        >
          Carica su questo cantiere
        </button>
      }
    </mat-dialog-actions>
  `,
  styles: `
    .dove {
      display: flex;
      align-items: center;
      gap: 6px;
      margin: 0 0 16px;
      color: var(--mat-sys-on-surface-variant);
    }
    .pieno {
      width: 100%;
    }
    .corto {
      width: 260px;
      max-width: 100%;
    }
    .libere {
      color: var(--mat-sys-on-surface-variant);
    }
    .spacer {
      flex: 1;
    }
  `,
})
export class CaricaDialog {
  protected readonly data = inject<DatiDialogoCarica>(MAT_DIALOG_DATA);
  private readonly ref = inject<MatDialogRef<CaricaDialog, EsitoDialogoCarica>>(MatDialogRef);
  protected readonly libere = libere;

  protected readonly id = signal(this.data.scelta?.id ?? '');
  protected readonly attrezzatura = computed(() => this.data.parco.find((a) => a.id === this.id()));
  protected readonly quiOra = computed(() => {
    const a = this.attrezzatura();
    return a ? sulCantiere(a, this.data.siteId) : 0;
  });
  protected readonly massimo = computed(() => {
    const a = this.attrezzatura();
    return a ? libere(a) + this.quiOra() : 0;
  });
  protected quantita = this.data.scelta ? sulCantiere(this.data.scelta, this.data.siteId) : 1;

  /** Quelle con qualcosa di libero (o già qui, per cambiarne la quantità). */
  protected readonly disponibili = computed(() =>
    this.data.parco.filter((a) => libere(a) > 0 || sulCantiere(a, this.data.siteId) > 0),
  );

  protected scegli(id: string): void {
    this.id.set(id);
    const a = this.attrezzatura();
    this.quantita = a ? Math.max(1, sulCantiere(a, this.data.siteId)) : 1;
  }

  protected valido(): boolean {
    const a = this.attrezzatura();
    if (!a) return false;
    if (a.detailed) return this.massimo() >= 1;
    const q = Number(this.quantita);
    return Number.isInteger(q) && q >= 0 && q <= this.massimo();
  }

  protected conferma(): void {
    const a = this.attrezzatura();
    if (!a || !this.valido()) return;
    this.ref.close({ attrezzatura: a, quantita: a.detailed ? 1 : Number(this.quantita) });
  }

  protected rilascia(): void {
    const a = this.attrezzatura();
    if (a) this.ref.close({ attrezzatura: a, quantita: 0 });
  }
}
