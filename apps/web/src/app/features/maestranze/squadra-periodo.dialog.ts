import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { CampoDataComponent } from '../../shared/campo-data.component';
import { MembroSquadra, dataItaliana, sovrapposto, spostaGiorno } from './squadre.model';

export type ModoPeriodo = 'aggiungi' | 'chiudi' | 'cambia';

export interface DatiDialogoPeriodo {
  modo: ModoPeriodo;
  oggi: string;
  /** Squadra in cui si lavora (aggiungi) o da cui la persona esce (chiudi, cambia). */
  squadraId: string;
  squadraNome: string;
  /** Periodo da chiudere o da cui si cambia (chiudi, cambia). */
  periodo?: MembroSquadra;
  nomePersona?: string;
  /** Persone della ditta tra cui scegliere (aggiungi). */
  persone: { id: string; etichetta: string }[];
  /** Altre squadre attive in cui spostare la persona (cambia). */
  altreSquadre: { id: string; etichetta: string }[];
  /** Tutti i periodi, per avvisare delle sovrapposizioni prima del server. */
  membri: MembroSquadra[];
}

export type EsitoPeriodo =
  | { modo: 'aggiungi'; workerId: string; dal: string; al: string | null }
  | { modo: 'chiudi'; ultimoGiorno: string }
  | { modo: 'cambia'; ultimoGiorno: string; squadraId: string };

/** Aggiunge una persona in squadra, chiude un periodo o cambia squadra, con le date dal–al. */
@Component({
  selector: 'app-squadra-periodo-dialog',
  imports: [
    CampoDataComponent,
    FormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatSelectModule,
  ],
  styles: `
    .modulo {
      display: flex;
      flex-direction: column;
      gap: 4px;
      min-width: min(440px, 100%);
    }
    .due {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
    }
    .errore {
      margin: 0 0 8px;
      color: var(--mat-sys-error);
      font: var(--mat-sys-body-medium);
    }
    .guida {
      margin: 0 0 12px;
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-medium);
    }
    @media (max-width: 600px) {
      .due {
        grid-template-columns: 1fr;
      }
    }
  `,
  template: `
    <h2 mat-dialog-title>{{ titolo() }}</h2>
    <mat-dialog-content>
      <form class="modulo" id="modulo-periodo" (ngSubmit)="conferma()">
        @switch (data.modo) {
          @case ('aggiungi') {
            <mat-form-field>
              <mat-label>Persona</mat-label>
              <mat-select name="worker" required [(ngModel)]="workerId" data-testid="member-worker">
                @for (p of data.persone; track p.id) {
                  <mat-option [value]="p.id">{{ p.etichetta }}</mat-option>
                }
              </mat-select>
              @if (data.persone.length === 0) {
                <mat-hint>Nessuna persona libera: chi è già in una squadra non compare.</mat-hint>
              }
            </mat-form-field>
            <div class="due">
              <app-campo-data
                etichetta="In squadra dal"
                [obbligatorio]="true"
                [(valore)]="dal"
                testid="member-from"
              />
              <app-campo-data
                etichetta="Fino al (facoltativo)"
                [(valore)]="al"
                testid="member-until"
              />
            </div>
          }
          @case ('chiudi') {
            <p class="guida">
              {{ data.nomePersona }} resta in {{ data.squadraNome }} fino all'ultimo giorno
              indicato.
            </p>
            <app-campo-data
              etichetta="Ultimo giorno in squadra"
              [obbligatorio]="true"
              [(valore)]="ultimo"
              testid="member-last"
            />
          }
          @case ('cambia') {
            <p class="guida">
              {{ data.nomePersona }} lascia {{ data.squadraNome }} dopo l'ultimo giorno indicato ed
              entra nella nuova squadra il giorno dopo{{
                dalNuova() ? ' (' + dalNuova() + ')' : ''
              }}.
            </p>
            <app-campo-data
              etichetta="Ultimo giorno nella squadra attuale"
              [obbligatorio]="true"
              [(valore)]="ultimo"
              testid="member-last"
            />
            <mat-form-field>
              <mat-label>Nuova squadra</mat-label>
              <mat-select
                name="nuova"
                required
                [(ngModel)]="nuovaId"
                data-testid="member-new-squad"
              >
                @for (s of data.altreSquadre; track s.id) {
                  <mat-option [value]="s.id">{{ s.etichetta }}</mat-option>
                }
              </mat-select>
              @if (data.altreSquadre.length === 0) {
                <mat-hint>Non ci sono altre squadre attive: creane una.</mat-hint>
              }
            </mat-form-field>
          }
        }
        @if (errore()) {
          <p class="errore" role="alert">{{ errore() }}</p>
        }
      </form>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" mat-dialog-close>Annulla</button>
      <button mat-flat-button type="submit" form="modulo-periodo" data-testid="member-save">
        {{ azione() }}
      </button>
    </mat-dialog-actions>
  `,
})
export class SquadraPeriodoDialog {
  readonly data = inject<DatiDialogoPeriodo>(MAT_DIALOG_DATA);
  private readonly ref = inject<MatDialogRef<SquadraPeriodoDialog, EsitoPeriodo>>(MatDialogRef);

  workerId = '';
  nuovaId = '';
  dal = this.data.oggi;
  al = '';
  ultimo = this.data.oggi;
  readonly errore = signal('');

  readonly titolo = computed(
    () =>
      ({
        aggiungi: `Aggiungi una persona a ${this.data.squadraNome}`,
        chiudi: 'Chiudi il periodo',
        cambia: 'Cambia squadra',
      })[this.data.modo],
  );
  readonly azione = computed(
    () =>
      ({ aggiungi: 'Aggiungi', chiudi: 'Chiudi il periodo', cambia: 'Cambia squadra' })[
        this.data.modo
      ],
  );

  dalNuova(): string {
    return this.ultimo ? dataItaliana(spostaGiorno(this.ultimo, 1)) : '';
  }

  conferma(): void {
    this.errore.set('');
    const { modo, periodo, membri } = this.data;
    if (modo === 'aggiungi') {
      if (!this.workerId || !this.dal)
        return this.errore.set('Scegli la persona e la data di inizio.');
      if (this.al && this.al < this.dal)
        return this.errore.set("La data di fine non può precedere l'inizio.");
      const altro = sovrapposto(membri, this.workerId, this.dal, this.al || null);
      if (altro) {
        return this.errore.set(
          altro.squadId === this.data.squadraId
            ? 'La persona è già in questa squadra in quel periodo.'
            : "La persona è già in un'altra squadra in quel periodo: chiudi prima quel periodo.",
        );
      }
      this.ref.close({ modo, workerId: this.workerId, dal: this.dal, al: this.al || null });
      return;
    }
    if (!this.ultimo) return this.errore.set("Indica l'ultimo giorno.");
    if (periodo && this.ultimo < periodo.validFrom) {
      return this.errore.set("L'ultimo giorno non può precedere l'ingresso in squadra.");
    }
    if (modo === 'chiudi') {
      this.ref.close({ modo, ultimoGiorno: this.ultimo });
      return;
    }
    if (!this.nuovaId) return this.errore.set('Scegli la nuova squadra.');
    const altro = sovrapposto(membri, periodo!.workerId, spostaGiorno(this.ultimo, 1), null, [
      periodo!.id,
    ]);
    if (altro)
      return this.errore.set('La persona ha già un altro periodo in squadra da quel giorno.');
    this.ref.close({ modo, ultimoGiorno: this.ultimo, squadraId: this.nuovaId });
  }
}
