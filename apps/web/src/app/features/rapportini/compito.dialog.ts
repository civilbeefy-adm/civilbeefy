import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { CampoDataComponent } from '../../shared/campo-data.component';
import { uuidv7 } from '../../shared/uuid';
import { AllegatiComponent } from '../allegati/allegati.component';
import { Compito, DatiCompito, ENTITA_FOTO_COMPITI, FaseCompito } from './compiti.service';

export interface Opzione {
  id: string;
  etichetta: string;
  dettaglio?: string;
}

export interface DatiDialogoCompito {
  siteId: string;
  giorno: string;
  /** Modifica di un compito; con `gira` diventa un compito nuovo per le squadre, uguale o cambiato. */
  compito?: Compito;
  gira?: boolean;
  squadre: Opzione[];
  persone: Opzione[];
  attrezzature: Opzione[];
  /** Manager e Proprietà possono mandare il compito al capocantiere invece che alle squadre. */
  alCapocantiere: boolean;
}

export interface EsitoDialogoCompito {
  id: string;
  dati: DatiCompito;
}

/**
 * Nuovo compito, modifica o giro alle squadre (voce 1.13c): cosa fare, per quando, a chi (squadre e persone), con
 * quali attrezzature del cantiere, foto e posizione.
 */
@Component({
  selector: 'app-compito-dialog',
  imports: [
    AllegatiComponent,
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
    <h2 mat-dialog-title>{{ titolo }}</h2>
    <mat-dialog-content>
      @if (data.gira && data.compito?.createdByName) {
        <p class="da">
          <mat-icon aria-hidden="true">forward_to_inbox</mat-icon>Da
          {{ data.compito!.createdByName }}: gira il compito com'è o cambialo prima.
        </p>
      }
      <form id="form-compito" class="campi" (ngSubmit)="salva('assigned')">
        <mat-form-field subscriptSizing="dynamic">
          <mat-label>Cosa fare</mat-label>
          <input
            matInput
            name="title"
            required
            maxlength="300"
            [(ngModel)]="titoloCompito"
            placeholder="Es. pulire l'area di carico lato nord"
            data-testid="task-title"
          />
        </mat-form-field>
        <mat-form-field subscriptSizing="dynamic">
          <mat-label>Dettagli (facoltativi)</mat-label>
          <textarea
            matInput
            name="details"
            rows="3"
            maxlength="4000"
            [(ngModel)]="dettagli"
          ></textarea>
        </mat-form-field>
        <app-campo-data etichetta="Per il giorno" [(valore)]="giorno" [obbligatorio]="true" />

        @if (!soloCapocantiere()) {
          <mat-form-field subscriptSizing="dynamic">
            <mat-label>Squadre</mat-label>
            <mat-select name="teams" multiple [(ngModel)]="squadre" data-testid="task-teams">
              @for (s of data.squadre; track s.id) {
                <mat-option [value]="s.id">{{ s.etichetta }}</mat-option>
              } @empty {
                <mat-option disabled>Nessuna squadra attiva sul cantiere</mat-option>
              }
            </mat-select>
            <mat-hint>L'esito lo segna il caposquadra per tutta la squadra</mat-hint>
          </mat-form-field>
          <mat-form-field subscriptSizing="dynamic">
            <mat-label>Persone</mat-label>
            <mat-select name="workers" multiple [(ngModel)]="persone" data-testid="task-workers">
              @for (p of data.persone; track p.id) {
                <mat-option [value]="p.id"
                  >{{ p.etichetta }}
                  @if (p.dettaglio) {
                    <span class="sotto"> · {{ p.dettaglio }}</span>
                  }
                </mat-option>
              } @empty {
                <mat-option disabled>Nessuna persona sul cantiere</mat-option>
              }
            </mat-select>
          </mat-form-field>
        }
        <mat-form-field subscriptSizing="dynamic">
          <mat-label>Attrezzature</mat-label>
          <mat-select name="equipment" multiple [(ngModel)]="attrezzature">
            @for (a of data.attrezzature; track a.id) {
              <mat-option [value]="a.id">{{ a.etichetta }}</mat-option>
            } @empty {
              <mat-option disabled>Nessuna attrezzatura sul cantiere</mat-option>
            }
          </mat-select>
        </mat-form-field>

        <div class="posizione">
          @if (latitudine() != null) {
            <span class="punto">
              <mat-icon aria-hidden="true">location_on</mat-icon>Posizione salvata ({{
                latitudine()!.toFixed(5)
              }}, {{ longitudine()!.toFixed(5) }})
            </span>
            <button mat-button type="button" (click)="togliPosizione()">Togli</button>
          } @else {
            <button mat-stroked-button type="button" (click)="usaPosizione()" [disabled]="cerca()">
              <mat-icon>my_location</mat-icon
              >{{ cerca() ? 'Cerco la posizione…' : 'Usa la mia posizione' }}
            </button>
          }
          @if (erroreGps()) {
            <span class="errore" role="alert">{{ erroreGps() }}</span>
          }
        </div>
      </form>
      <app-attachments [entityType]="entitaFoto" [entityId]="id" />
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button mat-dialog-close>Annulla</button>
      @if (data.alCapocantiere && !data.gira) {
        <button
          mat-stroked-button
          type="button"
          [disabled]="!valido('to_site_manager')"
          (click)="salva('to_site_manager')"
          data-testid="task-to-manager"
        >
          <mat-icon>forward_to_inbox</mat-icon>Invia al capocantiere
        </button>
      }
      <button
        mat-flat-button
        type="submit"
        form="form-compito"
        [disabled]="!valido('assigned')"
        data-testid="task-save"
      >
        <mat-icon>{{ data.gira ? 'call_split' : 'send' }}</mat-icon>{{
          data.gira ? 'Gira alle squadre' : 'Assegna'
        }}
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .campi {
      display: flex;
      flex-direction: column;
      gap: 14px;
      padding-top: 6px;
    }
    .da {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 0 0 12px;
      padding: 10px 14px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
    }
    .sotto {
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-small);
    }
    .posizione {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 12px;
    }
    .punto {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font: var(--mat-sys-body-medium);
    }
    .punto mat-icon {
      color: var(--mat-sys-primary);
    }
    .errore {
      color: var(--mat-sys-error);
      font: var(--mat-sys-body-small);
    }
    app-attachments {
      display: block;
      margin-top: 16px;
    }
  `,
})
export class CompitoDialog {
  protected readonly data = inject<DatiDialogoCompito>(MAT_DIALOG_DATA);
  private readonly ref = inject(MatDialogRef<CompitoDialog, EsitoDialogoCompito>);

  protected readonly entitaFoto = ENTITA_FOTO_COMPITI;
  private readonly c = this.data.compito;
  /** Girare un compito crea un compito nuovo collegato a quello del Manager (le foto restano su quello). */
  protected readonly id = this.c && !this.data.gira ? this.c.id : uuidv7();
  protected readonly titolo = this.data.gira
    ? 'Gira alle squadre'
    : this.c
      ? 'Modifica compito'
      : 'Nuovo compito';

  protected titoloCompito = this.c?.title ?? '';
  protected dettagli = this.c?.details ?? '';
  protected readonly giorno = signal(this.c?.dueDate ?? this.data.giorno);
  protected squadre: string[] = this.c && !this.data.gira ? [...this.c.assigneeTeams] : [];
  protected persone: string[] = this.c && !this.data.gira ? [...this.c.assigneeWorkers] : [];
  protected attrezzature: string[] = [...(this.c?.equipmentIds ?? [])];
  protected readonly latitudine = signal<number | null>(this.c?.latitude ?? null);
  protected readonly longitudine = signal<number | null>(this.c?.longitude ?? null);
  protected readonly cerca = signal(false);
  protected readonly erroreGps = signal('');
  /** Un compito ancora del capocantiere si modifica senza scegliere le squadre. */
  protected readonly soloCapocantiere = computed(
    () => !this.data.gira && this.c?.stage === 'to_site_manager',
  );

  protected valido(fase: FaseCompito): boolean {
    if (!this.titoloCompito.trim() || !this.giorno()) {
      return false;
    }
    return (
      fase === 'to_site_manager' ||
      this.soloCapocantiere() ||
      this.squadre.length + this.persone.length > 0
    );
  }

  protected usaPosizione(): void {
    this.erroreGps.set('');
    if (!navigator.geolocation) {
      this.erroreGps.set('Posizione non disponibile su questo dispositivo');
      return;
    }
    this.cerca.set(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        this.latitudine.set(Math.round(p.coords.latitude * 1e6) / 1e6);
        this.longitudine.set(Math.round(p.coords.longitude * 1e6) / 1e6);
        this.cerca.set(false);
      },
      () => {
        this.erroreGps.set('Posizione non trovata: consenti la posizione all’app e riprova');
        this.cerca.set(false);
      },
      { enableHighAccuracy: true, timeout: 15000 },
    );
  }

  protected togliPosizione(): void {
    this.latitudine.set(null);
    this.longitudine.set(null);
  }

  protected salva(fase: FaseCompito): void {
    if (!this.valido(fase)) {
      return;
    }
    const resta = this.soloCapocantiere();
    this.ref.close({
      id: this.id,
      dati: {
        siteId: this.data.siteId,
        title: this.titoloCompito.trim(),
        details: this.dettagli.trim() || null,
        dueDate: this.giorno(),
        latitude: this.latitudine(),
        longitude: this.longitudine(),
        assigneeWorkers: fase === 'to_site_manager' || resta ? [] : this.persone,
        assigneeTeams: fase === 'to_site_manager' || resta ? [] : this.squadre,
        equipmentIds: this.attrezzature,
        stage: resta ? 'to_site_manager' : fase,
        status: this.c && !this.data.gira ? this.c.status : 'open',
        forwardedFrom: this.data.gira ? this.c!.id : (this.c?.forwardedFrom ?? null),
      },
    });
  }
}
