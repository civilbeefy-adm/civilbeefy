import { Component, computed, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { DatiSquadra, Squadra } from './squadre.model';

export interface OpzioneSquadra {
  id: string;
  etichetta: string;
}

export interface DatiDialogoSquadra {
  /** Assente per una squadra nuova. */
  squadra?: Squadra;
  cantieri: OpzioneSquadra[];
  capisquadra: OpzioneSquadra[];
  /** Cantiere proposto per una squadra nuova (quello su cui l'elenco è filtrato). */
  siteId?: string;
  /** Persone ancora in squadra oggi: avvisa che disattivare le fa uscire. */
  membriAttivi: number;
}

/** Nome, cantiere, caposquadra e stato di una squadra. Il cantiere si sceglie solo alla creazione (ADR 0060). */
@Component({
  selector: 'app-squadra-form-dialog',
  imports: [
    FormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
    MatSlideToggleModule,
  ],
  styles: `
    .modulo {
      display: flex;
      flex-direction: column;
      gap: 4px;
      min-width: min(480px, 100%);
    }
    .nota {
      display: flex;
      gap: 8px;
      align-items: flex-start;
      margin: 0 0 8px;
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-medium);
    }
    .nota mat-icon {
      flex: none;
      font-size: 20px;
      width: 20px;
      height: 20px;
    }
    .avviso {
      padding: 12px 16px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
      font: var(--mat-sys-body-medium);
    }
  `,
  template: `
    <h2 mat-dialog-title>{{ data.squadra ? 'Modifica squadra' : 'Nuova squadra' }}</h2>
    <mat-dialog-content>
      <form class="modulo" id="modulo-squadra" (ngSubmit)="salva()">
        <mat-form-field>
          <mat-label>Nome della squadra</mat-label>
          <input
            matInput
            name="name"
            autocomplete="off"
            required
            maxlength="100"
            [(ngModel)]="nome"
            data-testid="squad-name"
          />
        </mat-form-field>

        <mat-form-field>
          <mat-label>Cantiere</mat-label>
          <mat-select
            name="siteId"
            required
            [(ngModel)]="siteId"
            [disabled]="!!data.squadra"
            data-testid="squad-site"
          >
            @for (c of data.cantieri; track c.id) {
              <mat-option [value]="c.id">{{ c.etichetta }}</mat-option>
            }
          </mat-select>
          @if (data.squadra) {
            <mat-hint>Una squadra non cambia cantiere: creane una nuova.</mat-hint>
          }
        </mat-form-field>

        <mat-form-field>
          <mat-label>Caposquadra</mat-label>
          <mat-select name="leaderId" required [(ngModel)]="leaderId" data-testid="squad-leader">
            @for (c of data.capisquadra; track c.id) {
              <mat-option [value]="c.id">{{ c.etichetta }}</mat-option>
            }
          </mat-select>
          @if (data.capisquadra.length === 0) {
            <mat-hint>Nessun caposquadra attivo della ditta in elenco personale.</mat-hint>
          }
        </mat-form-field>

        <mat-form-field>
          <mat-label>Note</mat-label>
          <textarea
            matInput
            name="notes"
            autocomplete="off"
            rows="2"
            maxlength="2000"
            [(ngModel)]="note"
          ></textarea>
        </mat-form-field>

        @if (data.squadra) {
          <mat-slide-toggle name="active" [(ngModel)]="attiva">Squadra attiva</mat-slide-toggle>
          @if (chiude()) {
            <p class="avviso" role="status">
              Disattivando la squadra
              {{
                data.membriAttivi === 1
                  ? 'esce 1 persona'
                  : 'escono ' + data.membriAttivi + ' persone'
              }}: i loro periodi si chiudono ieri e potranno entrare in un'altra squadra da subito.
            </p>
          }
        } @else {
          <p class="nota">
            <mat-icon aria-hidden="true">info</mat-icon>
            Il caposquadra entra in squadra da oggi. Le altre persone si aggiungono dopo, dalla
            squadra.
          </p>
        }
      </form>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" mat-dialog-close>Annulla</button>
      <button
        mat-flat-button
        type="submit"
        form="modulo-squadra"
        [disabled]="!valida()"
        data-testid="squad-save"
      >
        Salva
      </button>
    </mat-dialog-actions>
  `,
})
export class SquadraFormDialog {
  readonly data = inject<DatiDialogoSquadra>(MAT_DIALOG_DATA);
  private readonly ref = inject<MatDialogRef<SquadraFormDialog, DatiSquadra>>(MatDialogRef);

  nome = this.data.squadra?.name ?? '';
  siteId = this.data.squadra?.siteId ?? this.data.siteId ?? '';
  leaderId = this.data.squadra?.leaderId ?? '';
  note = this.data.squadra?.notes ?? '';
  attiva = this.data.squadra?.active ?? true;

  readonly chiude = computed(
    () => !!this.data.squadra?.active && !this.attiva && this.data.membriAttivi > 0,
  );

  valida(): boolean {
    return this.nome.trim() !== '' && this.siteId !== '' && this.leaderId !== '';
  }

  salva(): void {
    if (!this.valida()) return;
    this.ref.close({
      siteId: this.siteId,
      name: this.nome.trim(),
      leaderId: this.leaderId,
      active: this.attiva,
      notes: this.note.trim() || null,
    });
  }
}
