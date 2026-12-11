import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { CampoDataComponent } from '../../shared/campo-data.component';
import { Calendario, Chiusura } from './gantt.calendario';

export interface DatiDialogoCalendario {
  calendario: Calendario;
  puoModificare: boolean;
}

const GIORNI = [
  { valore: 1, etichetta: 'Lun' },
  { valore: 2, etichetta: 'Mar' },
  { valore: 3, etichetta: 'Mer' },
  { valore: 4, etichetta: 'Gio' },
  { valore: 5, etichetta: 'Ven' },
  { valore: 6, etichetta: 'Sab' },
  { valore: 7, etichetta: 'Dom' },
];

/** Calendario lavorativo del cantiere: giorni della settimana, festivi nazionali e chiusure (ferie, maltempo). */
@Component({
  selector: 'app-calendario-dialog',
  imports: [
    FormsModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatCheckboxModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    CampoDataComponent,
  ],
  template: `
    <h2 mat-dialog-title>Calendario del cantiere</h2>
    <mat-dialog-content>
      <p class="nota">Le durate e il ricalcolo delle attività contano solo i giorni lavorativi.</p>
      <p class="etichetta" id="giorni-lav">Giorni lavorativi</p>
      <mat-button-toggle-group
        multiple
        aria-labelledby="giorni-lav"
        [disabled]="!data.puoModificare"
        [ngModel]="giorni"
        (ngModelChange)="giorni = $event"
      >
        @for (g of tuttiIGiorni; track g.valore) {
          <mat-button-toggle [value]="g.valore">{{ g.etichetta }}</mat-button-toggle>
        }
      </mat-button-toggle-group>
      <mat-checkbox class="festivi" [(ngModel)]="festivi" [disabled]="!data.puoModificare"
        >Escludi i festivi nazionali italiani</mat-checkbox
      >

      <p class="etichetta">Chiusure</p>
      @for (c of chiusure; track $index; let i = $index) {
        <div class="chiusura">
          <mat-form-field class="motivo" subscriptSizing="dynamic">
            <mat-label>Motivo</mat-label>
            <input
              matInput
              [(ngModel)]="c.label"
              maxlength="100"
              [disabled]="!data.puoModificare"
              placeholder="Ferie, maltempo…"
            />
          </mat-form-field>
          <app-campo-data
            etichetta="Dal"
            [(valore)]="c.from"
            [disabilitato]="!data.puoModificare"
            [obbligatorio]="true"
          />
          <app-campo-data
            etichetta="Al"
            [(valore)]="c.to"
            [disabilitato]="!data.puoModificare"
            [obbligatorio]="true"
          />
          @if (data.puoModificare) {
            <button
              mat-icon-button
              type="button"
              aria-label="Rimuovi chiusura"
              (click)="rimuovi(i)"
            >
              <mat-icon>delete</mat-icon>
            </button>
          }
        </div>
      } @empty {
        <p class="nota">Nessuna chiusura: ferie, maltempo o fermi di cantiere si aggiungono qui.</p>
      }
      @if (data.puoModificare) {
        <button mat-button type="button" (click)="aggiungi()">
          <mat-icon>add</mat-icon>Aggiungi chiusura
        </button>
      }
      @if (errore()) {
        <p class="errore" role="alert">{{ errore() }}</p>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button mat-dialog-close>{{ data.puoModificare ? 'Annulla' : 'Chiudi' }}</button>
      @if (data.puoModificare) {
        <button mat-flat-button (click)="salva()" [disabled]="!!errore()">Salva</button>
      }
    </mat-dialog-actions>
  `,
  styles: `
    .nota {
      color: var(--mat-sys-on-surface-variant);
      margin: 0 0 16px;
    }
    .etichetta {
      font: var(--mat-sys-label-large);
      margin: 16px 0 8px;
    }
    .festivi {
      display: block;
      margin-top: 8px;
    }
    .chiusura {
      display: grid;
      grid-template-columns: 1fr 1fr auto;
      gap: 12px;
      align-items: start;
    }
    .errore {
      color: var(--mat-sys-error);
    }
  `,
})
export class CalendarioDialog {
  protected readonly data = inject<DatiDialogoCalendario>(MAT_DIALOG_DATA);
  private readonly ref = inject<MatDialogRef<CalendarioDialog, Calendario>>(MatDialogRef);
  protected readonly tuttiIGiorni = GIORNI;
  protected giorni: number[] = [...this.data.calendario.workDays];
  protected festivi = this.data.calendario.nationalHolidays;
  protected chiusure: Chiusura[] = this.data.calendario.closures.map((c) => ({ ...c }));

  protected errore(): string | null {
    if (this.giorni.length === 0) {
      return 'Almeno un giorno della settimana deve essere lavorativo.';
    }
    if (this.chiusure.some((c) => !c.from || !c.to || !c.label.trim())) {
      return 'Ogni chiusura ha bisogno di un motivo, di una data di inizio e di una di fine.';
    }
    if (this.chiusure.some((c) => c.to < c.from)) {
      return 'La fine di una chiusura non può precedere il suo inizio.';
    }
    return null;
  }

  protected aggiungi(): void {
    this.chiusure = [...this.chiusure, { from: '', to: '', label: '' }];
  }

  protected rimuovi(i: number): void {
    this.chiusure = this.chiusure.filter((_, k) => k !== i);
  }

  protected salva(): void {
    if (this.errore()) {
      return;
    }
    this.ref.close({
      workDays: [...this.giorni].sort((a, b) => a - b),
      nationalHolidays: this.festivi,
      closures: this.chiusure.map((c) => ({ from: c.from, to: c.to, label: c.label.trim() })),
    });
  }
}
