import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { CampoDataComponent } from '../../shared/campo-data.component';
import { euro } from '../../shared/euro';
import { VoceWbs } from '../materiali/materiali.service';
import {
  CATEGORIE,
  Categoria,
  CostoCantiere,
  DatiCosto,
  ETICHETTE_CATEGORIA,
  importoDaTesto,
  oggiIso,
  testoImporto,
} from './contabilita.model';

export interface DatiDialogoCosto {
  costo?: CostoCantiere;
  siteId: string;
  cantiere: string;
  categoria?: Categoria;
  wbs: VoceWbs[];
}

export type EsitoDialogoCosto = { azione: 'salva'; dati: DatiCosto } | { azione: 'elimina' };

/** «Aggiungi un costo» / «Modifica»: un costo scritto a mano nei costi industriali (voce 1.17a). */
@Component({
  selector: 'app-costo-dialog',
  imports: [
    CampoDataComponent,
    FormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
  ],
  template: `
    <h2 mat-dialog-title>{{ data.costo ? 'Modifica il costo' : 'Aggiungi un costo' }}</h2>
    <mat-dialog-content>
      <p class="dove"><mat-icon aria-hidden="true">location_on</mat-icon>{{ data.cantiere }}</p>
      <div class="griglia">
        <mat-form-field class="pieno">
          <mat-label>Descrizione</mat-label>
          <input
            matInput
            [(ngModel)]="descrizione"
            required
            maxlength="500"
            data-testid="cost-description"
          />
        </mat-form-field>
        <mat-form-field>
          <mat-label>Categoria</mat-label>
          <mat-select [(ngModel)]="categoria" data-testid="cost-category">
            @for (c of categorie; track c) {
              <mat-option [value]="c">{{ etichette[c] }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
        <app-campo-data
          etichetta="Data"
          [(valore)]="dataCosto"
          [obbligatorio]="true"
          testid="cost-date"
        />
        <mat-form-field>
          <mat-label>Importo (€)</mat-label>
          <input
            matInput
            inputmode="decimal"
            [ngModel]="testo()"
            (ngModelChange)="testo.set($event)"
            required
            data-testid="cost-amount"
          />
          @if (importo() === null && testo().trim()) {
            <mat-error>Scrivi un numero o un'operazione, es. 1200+350</mat-error>
          } @else if (operazione()) {
            <mat-hint>= {{ euro(importo()!) }}</mat-hint>
          } @else {
            <mat-hint>Puoi scrivere un'operazione, es. 1200+350</mat-hint>
          }
        </mat-form-field>
        @if (data.wbs.length) {
          <mat-form-field>
            <mat-label>Voce WBS (facoltativa)</mat-label>
            <mat-select [(ngModel)]="wbs">
              <mat-option [value]="null">Nessuna</mat-option>
              @for (v of data.wbs; track v.id) {
                <mat-option [value]="v.id">{{ v.code }} {{ v.name }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
        }
      </div>
    </mat-dialog-content>
    <mat-dialog-actions>
      @if (data.costo) {
        <button mat-button class="elimina" (click)="ref.close({ azione: 'elimina' })">
          <mat-icon>delete</mat-icon>Elimina
        </button>
      }
      <span class="spacer"></span>
      <button mat-button mat-dialog-close>Annulla</button>
      <button mat-flat-button [disabled]="!valido()" (click)="salva()" data-testid="cost-save">
        Salva
      </button>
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
    .griglia {
      display: grid;
      grid-template-columns: 1fr 1fr;
      column-gap: 16px;
    }
    .pieno {
      grid-column: 1 / -1;
    }
    .spacer {
      flex: 1;
    }
    .elimina {
      color: var(--mat-sys-error);
    }
    @media (max-width: 599px) {
      .griglia {
        grid-template-columns: 1fr;
      }
    }
  `,
})
export class CostoDialog {
  protected readonly data = inject<DatiDialogoCosto>(MAT_DIALOG_DATA);
  protected readonly ref = inject<MatDialogRef<CostoDialog, EsitoDialogoCosto>>(MatDialogRef);
  protected readonly euro = euro;
  protected readonly categorie = CATEGORIE;
  protected readonly etichette = ETICHETTE_CATEGORIA;

  protected descrizione = this.data.costo?.description ?? '';
  protected categoria: Categoria = this.data.costo?.category ?? this.data.categoria ?? 'other';
  protected dataCosto = this.data.costo?.costDate ?? oggiIso();
  protected wbs: string | null = this.data.costo?.wbsTaskId ?? null;
  protected readonly testo = signal(this.data.costo ? testoImporto(this.data.costo.amount) : '');
  protected readonly importo = computed(() => importoDaTesto(this.testo()));
  protected readonly operazione = computed(() => /[+*/×÷]|\d-/.test(this.testo()));

  protected valido(): boolean {
    return !!this.descrizione.trim() && !!this.dataCosto && this.importo() !== null;
  }

  protected salva(): void {
    if (!this.valido()) return;
    this.ref.close({
      azione: 'salva',
      dati: {
        siteId: this.data.siteId,
        category: this.categoria,
        description: this.descrizione.trim(),
        amount: this.importo()!,
        costDate: this.dataCosto,
        wbsTaskId: this.wbs,
      },
    });
  }
}
