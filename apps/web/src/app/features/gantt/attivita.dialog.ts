import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { CampoDataComponent } from '../../shared/campo-data.component';
import { chiudeUnCiclo, padriPossibili } from './gantt.piano';
import {
  Attivita,
  ColoreAttivita,
  Collegamento,
  DatiAttivita,
  TipoCollegamento,
} from './gantt.service';

export interface DatiDialogoAttivita {
  /** Attività da modificare; assente per una nuova. */
  attivita?: Attivita;
  /** Tutte le attività del cantiere (per «dentro a» e per le precedenti). */
  tutte: Attivita[];
  /** Date proposte per una nuova attività e raggruppamento in cui crearla. */
  inizio: string;
  fine: string;
  parentId?: string | null;
  puoModificare: boolean;
}

/** Esito: i dati da salvare, oppure `'elimina'`. */
export type EsitoDialogoAttivita = DatiAttivita | 'elimina';

export const TIPI_COLLEGAMENTO: readonly { valore: TipoCollegamento; etichetta: string }[] = [
  { valore: 'FS', etichetta: 'Fine → inizio' },
  { valore: 'SS', etichetta: 'Inizio → inizio' },
  { valore: 'FF', etichetta: 'Fine → fine' },
  { valore: 'SF', etichetta: 'Inizio → fine' },
];

export const COLORI: readonly { valore: ColoreAttivita | null; etichetta: string }[] = [
  { valore: null, etichetta: 'Predefinito' },
  { valore: 'secondary', etichetta: 'Blu-grigio' },
  { valore: 'tertiary', etichetta: 'Giallo' },
  { valore: 'error', etichetta: 'Rosso' },
];

/** Creazione, modifica ed eliminazione di un'attività, di un raggruppamento o di una milestone del Gantt. */
@Component({
  selector: 'app-attivita-dialog',
  imports: [
    CampoDataComponent,
    FormsModule,
    MatButtonModule,
    MatCheckboxModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
  ],
  template: `
    <h2 mat-dialog-title>{{ titolo() }}</h2>
    <mat-dialog-content>
      <form class="modulo" id="attivita-form" (ngSubmit)="salva()">
        <mat-form-field>
          <mat-label>Nome</mat-label>
          <input
            matInput
            name="name"
            required
            maxlength="200"
            [(ngModel)]="nome"
            [readonly]="!modificabile"
            data-testid="task-name"
          />
        </mat-form-field>

        @if (!eGruppo) {
          <mat-checkbox
            name="milestone"
            [(ngModel)]="milestone"
            [disabled]="!modificabile"
            (ngModelChange)="allineaMilestone()"
          >
            Milestone (scadenza di un solo giorno)
          </mat-checkbox>
        }

        @if (eGruppo) {
          <p class="nota">
            Raggruppa le sue sottoattività: date e avanzamento si calcolano da loro.
          </p>
          <div class="coppia">
            <app-campo-data etichetta="Inizio" [valore]="inizio" [disabilitato]="true" />
            <app-campo-data etichetta="Fine" [valore]="fine" [disabilitato]="true" />
          </div>
        } @else if (milestone) {
          <app-campo-data
            etichetta="Giorno"
            [(valore)]="inizio"
            (valoreChange)="fine = $event"
            [disabilitato]="!modificabile"
            [obbligatorio]="true"
            testid="task-start"
          />
        } @else {
          <div class="coppia">
            <app-campo-data
              etichetta="Inizio"
              [(valore)]="inizio"
              [disabilitato]="!modificabile"
              [obbligatorio]="true"
              testid="task-start"
            />
            <app-campo-data
              etichetta="Fine"
              [(valore)]="fine"
              [disabilitato]="!modificabile"
              [obbligatorio]="true"
              testid="task-end"
            />
          </div>
        }
        @if (periodoNonValido()) {
          <p class="errore" role="alert">La fine non può precedere l'inizio</p>
        }

        @if (!eGruppo && !milestone) {
          <mat-form-field>
            <mat-label>Avanzamento (%)</mat-label>
            <input
              matInput
              type="number"
              name="progress"
              min="0"
              max="100"
              step="5"
              [(ngModel)]="avanzamento"
              [readonly]="!modificabile"
            />
          </mat-form-field>
        }

        <mat-form-field>
          <mat-label>Dentro a</mat-label>
          <mat-select name="parentId" [(ngModel)]="padre" [disabled]="!modificabile">
            <mat-option [value]="null">Nessuno (livello principale)</mat-option>
            @for (p of padri; track p.id) {
              <mat-option [value]="p.id">{{ p.name }}</mat-option>
            }
          </mat-select>
        </mat-form-field>

        <div class="coppia">
          <mat-form-field>
            <mat-label>Responsabile</mat-label>
            <input
              matInput
              name="assignee"
              maxlength="100"
              [(ngModel)]="responsabile"
              [readonly]="!modificabile"
            />
          </mat-form-field>
          <mat-form-field>
            <mat-label>Colore</mat-label>
            <mat-select name="color" [(ngModel)]="colore" [disabled]="!modificabile">
              @for (c of colori; track c.etichetta) {
                <mat-option [value]="c.valore">{{ c.etichetta }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
        </div>

        <fieldset class="collegamenti">
          <legend>Collegamenti: questa attività dipende da</legend>
          @for (c of collegamenti; track $index) {
            <div class="collegamento">
              <mat-form-field subscriptSizing="dynamic" class="c-attivita">
                <mat-label>Precedente</mat-label>
                <mat-select [name]="'l-id-' + $index" [(ngModel)]="c.id" [disabled]="!modificabile">
                  @for (a of possibiliPrecedenti(c.id); track a.id) {
                    <mat-option [value]="a.id">{{ a.name }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>
              <mat-form-field subscriptSizing="dynamic" class="c-tipo">
                <mat-label>Tipo</mat-label>
                <mat-select
                  [name]="'l-tipo-' + $index"
                  [(ngModel)]="c.type"
                  [disabled]="!modificabile"
                >
                  @for (t of tipi; track t.valore) {
                    <mat-option [value]="t.valore">{{ t.etichetta }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>
              <mat-form-field subscriptSizing="dynamic" class="c-ritardo">
                <mat-label>Ritardo (giorni)</mat-label>
                <input
                  matInput
                  type="number"
                  [name]="'l-lag-' + $index"
                  min="-365"
                  max="365"
                  [(ngModel)]="c.lag"
                  [readonly]="!modificabile"
                />
              </mat-form-field>
              @if (modificabile) {
                <button
                  mat-icon-button
                  type="button"
                  aria-label="Rimuovi collegamento"
                  (click)="rimuoviCollegamento($index)"
                >
                  <mat-icon>close</mat-icon>
                </button>
              }
            </div>
          }
          @if (collegamenti.length === 0) {
            <p class="nota">
              Nessun collegamento. Si possono creare anche trascinando dal bordo di una barra a
              un'altra.
            </p>
          }
          @if (modificabile && possibiliPrecedenti(null).length > 0 && collegamenti.length < 50) {
            <button
              mat-button
              type="button"
              (click)="aggiungiCollegamento()"
              data-testid="task-add-link"
            >
              <mat-icon>add</mat-icon>Aggiungi collegamento
            </button>
          }
          @if (cicloRilevato()) {
            <p class="errore" role="alert">
              Questi collegamenti creerebbero un giro chiuso tra le attività
            </p>
          }
        </fieldset>

        <mat-form-field>
          <mat-label>Note</mat-label>
          <textarea
            matInput
            name="notes"
            rows="3"
            maxlength="2000"
            [(ngModel)]="note"
            [readonly]="!modificabile"
          ></textarea>
        </mat-form-field>
      </form>
    </mat-dialog-content>
    <mat-dialog-actions>
      @if (data.attivita && modificabile) {
        <button
          mat-button
          class="elimina"
          type="button"
          (click)="ref.close('elimina')"
          data-testid="task-delete"
        >
          <mat-icon>delete</mat-icon>Elimina
        </button>
      }
      <span class="spacer"></span>
      <button mat-button type="button" mat-dialog-close>
        {{ modificabile ? 'Annulla' : 'Chiudi' }}
      </button>
      @if (modificabile) {
        <button
          mat-flat-button
          type="submit"
          form="attivita-form"
          [disabled]="!valido()"
          data-testid="task-save"
        >
          Salva
        </button>
      }
    </mat-dialog-actions>
  `,
  styles: `
    .modulo {
      display: flex;
      flex-direction: column;
      gap: 4px;
      width: 100%;
      box-sizing: border-box;
    }
    .coppia {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
    }
    .nota {
      margin: 0 0 8px;
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-small);
    }
    .errore {
      margin: 0 0 8px;
      color: var(--mat-sys-error);
      font: var(--mat-sys-body-small);
    }
    .collegamenti {
      margin: 4px 0 12px;
      padding: 12px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-medium);
    }
    .collegamenti legend {
      padding-inline: 4px;
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-label-large);
    }
    .collegamento {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      margin-bottom: 8px;
    }
    .c-attivita {
      flex: 2 1 180px;
    }
    .c-tipo {
      flex: 1 1 140px;
    }
    .c-ritardo {
      flex: 0 1 120px;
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
  protected readonly tipi = TIPI_COLLEGAMENTO;
  protected readonly colori = COLORI;

  protected readonly modificabile = this.data.puoModificare;
  /** Ha sottoattività: date e avanzamento non si scelgono. */
  protected readonly eGruppo =
    !!this.data.attivita && this.data.tutte.some((a) => a.parentId === this.data.attivita!.id);
  protected readonly padri = padriPossibili(this.data.tutte, this.data.attivita?.id ?? null);

  nome = this.data.attivita?.name ?? '';
  milestone = this.data.attivita?.milestone ?? false;
  inizio = this.data.attivita?.startDate ?? this.data.inizio;
  fine = this.data.attivita?.endDate ?? this.data.fine;
  avanzamento = this.data.attivita?.progress ?? 0;
  padre: string | null = this.data.attivita
    ? this.data.attivita.parentId
    : (this.data.parentId ?? null);
  responsabile = this.data.attivita?.assignee ?? '';
  colore: ColoreAttivita | null = this.data.attivita?.color ?? null;
  collegamenti: Collegamento[] = (this.data.attivita?.links ?? []).map((l) => ({ ...l }));
  note = this.data.attivita?.notes ?? '';

  protected titolo(): string {
    if (!this.data.attivita) {
      return 'Nuova attività';
    }
    return this.eGruppo ? 'Raggruppamento' : this.milestone ? 'Milestone' : 'Attività';
  }

  protected allineaMilestone(): void {
    if (this.milestone) {
      this.fine = this.inizio;
      this.avanzamento = this.avanzamento === 100 ? 100 : 0;
    }
  }

  protected periodoNonValido(): boolean {
    return !!this.inizio && !!this.fine && this.fine < this.inizio;
  }

  /** Le altre attività del cantiere, meno le già scelte negli altri collegamenti (`corrente` resta selezionabile). */
  protected possibiliPrecedenti(corrente: string | null): Attivita[] {
    const usate = new Set(this.collegamenti.map((c) => c.id).filter((id) => id && id !== corrente));
    return this.data.tutte.filter((a) => a.id !== this.data.attivita?.id && !usate.has(a.id));
  }

  protected aggiungiCollegamento(): void {
    const prima = this.possibiliPrecedenti(null)[0];
    if (prima) {
      this.collegamenti = [...this.collegamenti, { id: prima.id, type: 'FS', lag: 0 }];
    }
  }

  protected rimuoviCollegamento(i: number): void {
    this.collegamenti = this.collegamenti.filter((_, k) => k !== i);
  }

  protected cicloRilevato(): boolean {
    const id = this.data.attivita?.id;
    return !!id && chiudeUnCiclo(this.data.tutte, id, this.collegamenti);
  }

  protected valido(): boolean {
    return (
      this.nome.trim().length > 0 &&
      !!this.inizio &&
      !!this.fine &&
      !this.periodoNonValido() &&
      !this.cicloRilevato()
    );
  }

  salva(): void {
    if (!this.valido() || !this.modificabile) {
      return;
    }
    const progress = Math.min(100, Math.max(0, Math.round(Number(this.avanzamento) || 0)));
    const ultimo = Math.max(0, ...this.data.tutte.map((a) => a.sortOrder ?? 0));
    this.ref.close({
      sortOrder: this.data.attivita ? this.data.attivita.sortOrder : ultimo + 10,
      parentId: this.padre,
      name: this.nome.trim(),
      startDate: this.inizio,
      endDate: this.milestone ? this.inizio : this.fine,
      progress,
      milestone: this.milestone && !this.eGruppo,
      color: this.colore,
      assignee: this.responsabile.trim() || null,
      links: this.collegamenti
        .filter((c) => !!c.id)
        .map((c) => ({
          id: c.id,
          type: c.type,
          lag: Math.min(365, Math.max(-365, Math.round(Number(c.lag) || 0))),
        })),
      notes: this.note.trim() || null,
    });
  }
}
