import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { euro } from '../../shared/euro';
import { uuidv7 } from '../../shared/uuid';
import { AllegatiComponent } from '../allegati/allegati.component';
import { Opzione } from './attrezzatura.dialog';
import {
  Attrezzatura,
  DatiSegnalazione,
  ETICHETTE_STATO_MEZZO,
  ETICHETTE_STATO_SEGNALAZIONE,
  ETICHETTE_TIPO_SEGNALAZIONE,
  Segnalazione,
  StatoMezzo,
  TipoSegnalazione,
  dataIt,
  dismessa,
  sulCantiere,
} from './attrezzature.model';
import { ENTITA_FOTO_SEGNALAZIONI } from './attrezzature.service';

export interface DatiDialogoSegnalazione {
  /** Assente per una nuova («Segnala un problema»). */
  segnalazione?: Segnalazione;
  /** `chiudi` apre direttamente l'esito dell'intervento. */
  modo: 'nuova' | 'vedi' | 'chiudi';
  attrezzature: Attrezzatura[];
  cantieri: Opzione[];
  cantiere: string | null;
  /** Prende in carico e chiude (capocantiere, manager). */
  gestore: boolean;
  /** Può modificare la descrizione (chi l'ha aperta, finché nessuno l'ha presa in carico). */
  autore: boolean;
  costi: boolean;
}

export type EsitoDialogoSegnalazione =
  | { azione: 'nuova'; id: string; dati: DatiSegnalazione }
  | { azione: 'aggiorna'; dati: DatiSegnalazione }
  | { azione: 'elimina' };

/** Segnalazione di un guasto o di una manutenzione: apertura dal telefono, presa in carico, chiusura (voce 1.16b). */
@Component({
  selector: 'app-segnalazione-dialog',
  imports: [
    AllegatiComponent,
    FormsModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
  ],
  template: `
    <h2 mat-dialog-title>{{ titolo() }}</h2>
    <mat-dialog-content>
      @if (fase() === 'nuova') {
        <form class="modulo" id="modulo-segnalazione" (ngSubmit)="invia()">
          <mat-form-field>
            <mat-label>Cantiere</mat-label>
            <mat-select
              name="siteId"
              [ngModel]="cantiere()"
              (ngModelChange)="cantiere.set($event); d.equipmentId = ''"
            >
              @for (c of data.cantieri; track c.id) {
                <mat-option [value]="c.id">{{ c.etichetta }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field>
            <mat-label>Attrezzatura o mezzo</mat-label>
            <mat-select
              name="equipmentId"
              [(ngModel)]="d.equipmentId"
              required
              data-testid="report-equipment"
            >
              @for (a of sulCantiere(); track a.id) {
                <mat-option [value]="a.id"
                  >{{ a.name }}{{ a.serial ? ' · ' + a.serial : '' }}</mat-option
                >
              }
              @if (altre().length > 0) {
                <mat-optgroup label="Altre attrezzature dell'impresa">
                  @for (a of altre(); track a.id) {
                    <mat-option [value]="a.id"
                      >{{ a.name }}{{ a.serial ? ' · ' + a.serial : '' }}</mat-option
                    >
                  }
                </mat-optgroup>
              }
            </mat-select>
          </mat-form-field>
          <mat-button-toggle-group
            class="tipo"
            name="kind"
            aria-label="Tipo di segnalazione"
            hideSingleSelectionIndicator
            [(ngModel)]="d.kind"
          >
            @for (t of tipiChiavi; track t) {
              <mat-button-toggle [value]="t">{{ tipi[t] }}</mat-button-toggle>
            }
          </mat-button-toggle-group>
          <mat-form-field>
            <mat-label>Cosa succede?</mat-label>
            <textarea
              matInput
              name="description"
              [(ngModel)]="d.description"
              required
              maxlength="2000"
              rows="3"
              placeholder="Es. perde olio dal braccio, non parte, spia rossa accesa"
              data-testid="report-description"
            ></textarea>
          </mat-form-field>
          <app-attachments [entityType]="entitaFoto" [entityId]="id" />
        </form>
      } @else if (s) {
        <div class="testa">
          <span class="chip" [class.errore]="s.kind === 'fault'">{{ tipi[s.kind] }}</span>
          <span class="chip neutro">{{ statiSegnalazione[s.status] }}</span>
        </div>
        <dl class="lettura">
          <dt>Attrezzatura</dt>
          <dd>{{ nomeAttrezzatura() }}</dd>
          <dt>Cantiere</dt>
          <dd>{{ nomeCantiere(s.siteId) }}</dd>
          <dt>Segnalata</dt>
          <dd>{{ dataIt(s.createdAt) }}{{ s.reportedByName ? ' da ' + s.reportedByName : '' }}</dd>
        </dl>
        @if (modificaTesto()) {
          <mat-form-field class="pieno">
            <mat-label>Cosa succede?</mat-label>
            <textarea
              matInput
              name="description"
              [(ngModel)]="d.description"
              required
              maxlength="2000"
              rows="3"
            ></textarea>
          </mat-form-field>
        } @else {
          <p class="descrizione">{{ s.description }}</p>
        }
        @if (s.status === 'closed' && fase() !== 'chiudi') {
          <section class="esito">
            <h3><mat-icon aria-hidden="true">task_alt</mat-icon>Intervento</h3>
            <p>{{ s.outcome || "Nessuna nota sull'esito" }}</p>
            <p class="sotto">
              Chiusa il {{ dataIt(s.closedAt) }} · mezzo
              {{ statiMezzo[s.conditionAfter ?? 'ok'].toLowerCase() }}
              @if (data.costi && s.cost != null) {
                · costo <span class="num">{{ euro(s.cost) }}</span>
              }
            </p>
          </section>
        }
        @if (fase() === 'chiudi') {
          <form class="modulo" id="modulo-chiusura" (ngSubmit)="chiudi()">
            <mat-form-field>
              <mat-label>Esito dell'intervento</mat-label>
              <textarea
                matInput
                name="outcome"
                [(ngModel)]="d.outcome"
                maxlength="2000"
                rows="3"
                placeholder="Es. sostituito il tubo idraulico dall'officina Rossi"
                data-testid="report-outcome"
              ></textarea>
            </mat-form-field>
            <div class="due">
              @if (data.costi) {
                <mat-form-field>
                  <mat-label>Costo dell'intervento</mat-label>
                  <input
                    matInput
                    type="number"
                    name="cost"
                    [(ngModel)]="d.cost"
                    min="0"
                    step="0.01"
                  />
                  <span matTextSuffix>€</span>
                </mat-form-field>
              }
              <mat-form-field>
                <mat-label>Il mezzo adesso è</mat-label>
                <mat-select name="conditionAfter" [(ngModel)]="d.conditionAfter">
                  @for (m of statiMezzoChiavi; track m) {
                    <mat-option [value]="m">{{ statiMezzo[m] }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>
            </div>
          </form>
        }
        <app-attachments [entityType]="entitaFoto" [entityId]="s.id" />
      }
    </mat-dialog-content>
    <mat-dialog-actions>
      @if (fase() === 'nuova') {
        <span class="spacer"></span>
        <button mat-button mat-dialog-close>Annulla</button>
        <button
          mat-flat-button
          type="submit"
          form="modulo-segnalazione"
          [disabled]="!valida()"
          data-testid="report-send"
        >
          <mat-icon>send</mat-icon>Invia la segnalazione
        </button>
      } @else if (fase() === 'chiudi') {
        <span class="spacer"></span>
        <button mat-button (click)="fase.set('vedi')">Indietro</button>
        <button
          mat-flat-button
          type="submit"
          form="modulo-chiusura"
          data-testid="report-close-confirm"
        >
          Registra l'intervento
        </button>
      } @else if (s) {
        @if (data.gestore) {
          <button mat-button class="elimina" (click)="elimina()">
            <mat-icon>delete</mat-icon>Elimina
          </button>
        }
        <span class="spacer"></span>
        @if (modificaTesto()) {
          <button mat-button mat-dialog-close>Annulla</button>
          <button mat-flat-button [disabled]="!d.description.trim()" (click)="aggiorna(s.status)">
            Salva
          </button>
        } @else {
          <button mat-button mat-dialog-close>Chiudi</button>
          @if (data.gestore) {
            @if (s.status === 'open') {
              <button mat-stroked-button (click)="aggiorna('taken')">
                <mat-icon>pan_tool</mat-icon>Prendi in carico
              </button>
            }
            @if (s.status === 'closed') {
              <button mat-stroked-button (click)="aggiorna('open')">Riapri</button>
            } @else {
              <button mat-flat-button (click)="fase.set('chiudi')" data-testid="report-close">
                <mat-icon>task_alt</mat-icon>Chiudi con intervento
              </button>
            }
          } @else if (data.autore && s.status === 'open') {
            <button mat-stroked-button (click)="modificaTesto.set(true)">
              <mat-icon>edit</mat-icon>Modifica
            </button>
          }
        }
      }
    </mat-dialog-actions>
  `,
  styles: `
    .modulo {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding-top: 4px;
    }
    .tipo {
      width: fit-content;
      max-width: 100%;
      margin-bottom: 16px;
    }
    .pieno {
      width: 100%;
    }
    .due {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
    }
    .testa {
      display: flex;
      gap: 8px;
      margin-bottom: 12px;
    }
    .chip {
      display: inline-flex;
      align-items: center;
      padding: 2px 10px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-tertiary);
      color: var(--mat-sys-on-tertiary);
      font: var(--mat-sys-label-medium);
    }
    .chip.errore {
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
    .chip.neutro {
      background: var(--mat-sys-surface-container-high);
      color: var(--mat-sys-on-surface);
    }
    .lettura {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: 8px 24px;
      margin: 0 0 12px;
    }
    .lettura dt {
      font: var(--mat-sys-label-large);
      color: var(--mat-sys-on-surface-variant);
    }
    .lettura dd {
      margin: 0;
    }
    .descrizione {
      margin: 0 0 16px;
      padding: 12px 16px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface-container);
      white-space: pre-line;
      font: var(--mat-sys-body-large);
    }
    .esito {
      margin-bottom: 16px;
    }
    .esito h3 {
      display: flex;
      align-items: center;
      gap: 6px;
      margin: 0 0 4px;
      font: var(--mat-sys-title-small);
      color: var(--mat-sys-primary);
    }
    .esito p {
      margin: 0 0 4px;
    }
    .sotto {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .num {
      font-variant-numeric: tabular-nums;
    }
    .spacer {
      flex: 1;
    }
    .elimina {
      color: var(--mat-sys-error);
    }
    @media (max-width: 600px) {
      .due {
        grid-template-columns: 1fr;
        gap: 0;
      }
    }
  `,
})
export class SegnalazioneDialog {
  protected readonly data = inject<DatiDialogoSegnalazione>(MAT_DIALOG_DATA);
  private readonly ref =
    inject<MatDialogRef<SegnalazioneDialog, EsitoDialogoSegnalazione>>(MatDialogRef);

  protected readonly euro = euro;
  protected readonly dataIt = dataIt;
  protected readonly entitaFoto = ENTITA_FOTO_SEGNALAZIONI;
  protected readonly tipi = ETICHETTE_TIPO_SEGNALAZIONE;
  protected readonly tipiChiavi = Object.keys(ETICHETTE_TIPO_SEGNALAZIONE) as TipoSegnalazione[];
  protected readonly statiSegnalazione = ETICHETTE_STATO_SEGNALAZIONE;
  protected readonly statiMezzo = ETICHETTE_STATO_MEZZO;
  protected readonly statiMezzoChiavi = Object.keys(ETICHETTE_STATO_MEZZO) as StatoMezzo[];

  protected readonly s = this.data.segnalazione;
  /** Id della nuova segnalazione, creato subito: le foto scattate prima dell'invio vi restano agganciate. */
  protected readonly id = this.s?.id ?? uuidv7();
  protected readonly fase = signal<'nuova' | 'vedi' | 'chiudi'>(this.data.modo);
  protected readonly modificaTesto = signal(false);
  protected readonly cantiere = signal(
    this.s?.siteId ?? this.data.cantiere ?? this.data.cantieri[0]?.id ?? '',
  );
  protected readonly d: DatiSegnalazione = this.s
    ? {
        equipmentId: this.s.equipmentId,
        siteId: this.s.siteId,
        kind: this.s.kind,
        description: this.s.description,
        status: this.s.status,
        outcome: this.s.outcome,
        cost: this.s.cost,
        conditionAfter: this.s.conditionAfter ?? 'ok',
      }
    : {
        equipmentId: '',
        siteId: null,
        kind: 'fault',
        description: '',
        status: 'open',
        outcome: null,
        cost: null,
        conditionAfter: null,
      };

  /** Le attrezzature del cantiere scelto (parco caricato, noleggi e acquisti in corso) e, a parte, le altre. */
  protected readonly sulCantiere = computed(() =>
    this.data.attrezzature.filter((a) => this.presente(a, this.cantiere())),
  );
  protected readonly altre = computed(() =>
    this.data.attrezzature.filter((a) => !this.presente(a, this.cantiere()) && !dismessa(a)),
  );

  private presente(a: Attrezzatura, sito: string): boolean {
    if (!sito || dismessa(a)) return false;
    return a.origin === 'owned' ? sulCantiere(a, sito) > 0 : a.siteId === sito;
  }

  protected titolo(): string {
    if (this.fase() === 'nuova') return 'Segnala un problema';
    if (this.fase() === 'chiudi') return 'Chiudi con intervento';
    return 'Segnalazione';
  }

  protected nomeAttrezzatura(): string {
    const a = this.data.attrezzature.find((x) => x.id === this.s?.equipmentId);
    return a ? `${a.name}${a.serial ? ' · ' + a.serial : ''}` : 'Attrezzatura non più in elenco';
  }

  protected nomeCantiere(id: string | null): string {
    return this.data.cantieri.find((c) => c.id === id)?.etichetta ?? '—';
  }

  protected valida(): boolean {
    return !!this.d.equipmentId && !!this.d.description.trim();
  }

  protected invia(): void {
    if (!this.valida()) return;
    this.ref.close({
      azione: 'nuova',
      id: this.id,
      dati: { ...this.d, description: this.d.description.trim(), siteId: this.cantiere() || null },
    });
  }

  protected aggiorna(status: Segnalazione['status']): void {
    this.ref.close({ azione: 'aggiorna', dati: { ...this.d, status } });
  }

  protected chiudi(): void {
    const costo = this.d.cost as unknown;
    this.ref.close({
      azione: 'aggiorna',
      dati: {
        ...this.d,
        status: 'closed',
        outcome: this.d.outcome?.trim() || null,
        cost: costo === null || costo === '' ? null : Number(costo),
        conditionAfter: this.d.conditionAfter ?? 'ok',
      },
    });
  }

  protected elimina(): void {
    this.ref.close({ azione: 'elimina' });
  }
}
