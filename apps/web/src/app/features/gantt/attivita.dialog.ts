import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { CampoDataComponent } from '../../shared/campo-data.component';
import { Attivita, DatiAttivita } from './gantt.service';

export interface DatiDialogoAttivita {
  /** Attività da modificare; assente per una nuova. */
  attivita?: Attivita;
  /** Le altre attività del cantiere, tra cui scegliere le precedenti. */
  altre: Attivita[];
  /** Date proposte per una nuova attività. */
  inizio: string;
  fine: string;
  puoModificare: boolean;
}

/** Esito: i dati da salvare, oppure `'elimina'`. */
export type EsitoDialogoAttivita = DatiAttivita | 'elimina';

/** Creazione, modifica ed eliminazione di un'attività del Gantt. */
@Component({
  selector: 'app-attivita-dialog',
  imports: [CampoDataComponent, FormsModule, MatButtonModule, MatDialogModule, MatFormFieldModule, MatIconModule, MatInputModule, MatSelectModule],
  template: `
    <h2 mat-dialog-title>{{ data.attivita ? 'Attività' : 'Nuova attività' }}</h2>
    <mat-dialog-content>
      <form class="modulo" id="attivita-form" (ngSubmit)="salva()">
        <mat-form-field>
          <mat-label>Nome</mat-label>
          <input matInput name="name" required maxlength="200" [(ngModel)]="nome" [readonly]="!data.puoModificare" data-testid="task-name" />
        </mat-form-field>
        <div class="coppia">
          <app-campo-data etichetta="Inizio" [(valore)]="inizio" [disabilitato]="!data.puoModificare" [obbligatorio]="true" testid="task-start" />
          <app-campo-data etichetta="Fine" [(valore)]="fine" [disabilitato]="!data.puoModificare" [obbligatorio]="true" testid="task-end" />
        </div>
        @if (periodoNonValido()) {
          <p class="errore" role="alert">La fine non può precedere l'inizio</p>
        }
        <mat-form-field>
          <mat-label>Avanzamento (%)</mat-label>
          <input matInput type="number" name="progress" min="0" max="100" step="5" [(ngModel)]="avanzamento" [readonly]="!data.puoModificare" />
        </mat-form-field>
        <mat-form-field>
          <mat-label>Inizia dopo</mat-label>
          <mat-select name="dependsOn" multiple [(ngModel)]="precedenti" [disabled]="!data.puoModificare">
            @for (a of data.altre; track a.id) {
              <mat-option [value]="a.id">{{ a.name }}</mat-option>
            }
          </mat-select>
          <mat-hint>Le attività che devono finire prima di questa</mat-hint>
        </mat-form-field>
        <mat-form-field>
          <mat-label>Note</mat-label>
          <textarea matInput name="notes" rows="3" maxlength="2000" [(ngModel)]="note" [readonly]="!data.puoModificare"></textarea>
        </mat-form-field>
      </form>
    </mat-dialog-content>
    <mat-dialog-actions>
      @if (data.attivita && data.puoModificare) {
        <button mat-button class="elimina" type="button" (click)="ref.close('elimina')" data-testid="task-delete">
          <mat-icon>delete</mat-icon>Elimina
        </button>
      }
      <span class="spacer"></span>
      <button mat-button type="button" mat-dialog-close>{{ data.puoModificare ? 'Annulla' : 'Chiudi' }}</button>
      @if (data.puoModificare) {
        <button mat-flat-button type="submit" form="attivita-form" [disabled]="!valido()" data-testid="task-save">Salva</button>
      }
    </mat-dialog-actions>
  `,
  styles: `
    .modulo {
      display: flex;
      flex-direction: column;
      gap: 4px;
      min-width: min(480px, 80vw);
    }
    .coppia {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
    }
    .errore {
      margin: 0 0 8px;
      color: var(--mat-sys-error);
      font: var(--mat-sys-body-small);
    }
    .spacer {
      flex: 1;
    }
    .elimina {
      color: var(--mat-sys-error);
    }
    mat-dialog-actions {
      padding-inline: 24px;
    }
  `,
})
export class AttivitaDialog {
  protected readonly data = inject<DatiDialogoAttivita>(MAT_DIALOG_DATA);
  protected readonly ref = inject<MatDialogRef<AttivitaDialog, EsitoDialogoAttivita>>(MatDialogRef);

  nome = this.data.attivita?.name ?? '';
  inizio = this.data.attivita?.startDate ?? this.data.inizio;
  fine = this.data.attivita?.endDate ?? this.data.fine;
  avanzamento = this.data.attivita?.progress ?? 0;
  precedenti: string[] = this.data.attivita?.dependsOn ?? [];
  note = this.data.attivita?.notes ?? '';

  protected periodoNonValido(): boolean {
    return !!this.inizio && !!this.fine && this.fine < this.inizio;
  }

  protected valido(): boolean {
    return this.nome.trim().length > 0 && !!this.inizio && !!this.fine && !this.periodoNonValido();
  }

  salva(): void {
    if (!this.valido() || !this.data.puoModificare) {
      return;
    }
    const progress = Math.min(100, Math.max(0, Math.round(Number(this.avanzamento) || 0)));
    this.ref.close({
      name: this.nome.trim(),
      startDate: this.inizio,
      endDate: this.fine,
      progress,
      dependsOn: this.precedenti,
      notes: this.note.trim() || null,
    });
  }
}
