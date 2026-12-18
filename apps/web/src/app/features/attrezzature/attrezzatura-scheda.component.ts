import {
  Component,
  ElementRef,
  Injector,
  OnInit,
  afterNextRender,
  booleanAttribute,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatTooltipModule } from '@angular/material/tooltip';
import { CampoDataComponent } from '../../shared/campo-data.component';
import { euro } from '../../shared/euro';
import { CALENDARIO_PREDEFINITO, Calendario } from '../gantt/gantt.calendario';
import { GanttService } from '../gantt/gantt.service';
import { VoceManutenzione, etichettaTipo } from '../fornitori/fatture.model';
import { FattureManutenzioneService } from '../fornitori/fatture.service';
import {
  Attrezzatura,
  DatiAttrezzatura,
  ETICHETTE_ORIGINE,
  ETICHETTE_STATO_MEZZO,
  ETICHETTE_TIPO_SEGNALAZIONE,
  ETICHETTE_UNITA_NOLEGGIO,
  NUOVA,
  Origine,
  Segnalazione,
  StatoMezzo,
  dataIt,
  datiDi,
  libere,
  maturato,
  oggiIso,
  scadenze,
  testoScadenza,
} from './attrezzature.model';

export interface Opzione {
  id: string;
  etichetta: string;
}

export interface DatiSchedaAttrezzatura {
  /** Assente per una nuova. */
  attrezzatura?: Attrezzatura;
  /** Origine di una nuova (parco, noleggio o acquisto). */
  origine?: Origine;
  /** Cantiere proposto per un nuovo noleggio o acquisto. */
  cantiere?: string | null;
  cantieri: Opzione[];
  categorie: string[];
  puoModificare: boolean;
  /** Le segnalazioni della scheda (storia degli interventi). */
  segnalazioni: Segnalazione[];
}

export type EsitoSchedaAttrezzatura =
  { azione: 'salva'; dati: DatiAttrezzatura } | { azione: 'elimina' };

/**
 * Scheda di un'attrezzatura: si apre in sola lettura, «Modifica» la rende modificabile (voce 1.16a).
 * La stessa scheda vive nel pannello laterale del parco (`pannello`, voce 4.6a) e nella finestra di
 * `AttrezzaturaDialog` (nuove, inventario, noleggi). Non salva da sé: emette `esito` e la pagina scrive in outbox.
 */
@Component({
  selector: 'app-attrezzatura-scheda',
  host: { '[class.pannello]': 'pannello()', '(keydown.escape)': 'esc($event)' },
  imports: [
    FormsModule,
    MatAutocompleteModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
    MatTooltipModule,
    CampoDataComponent,
  ],
  template: `
    <header class="testata">
      <h2 class="titolo" tabindex="-1">
        {{ titolo() }}
        @if (a && !modifica()) {
          <span class="sottotitolo"
            >{{ origini[a.origin] }}{{ a.category ? ' · ' + a.category : '' }}</span
          >
        }
      </h2>
      @if (pannello()) {
        <button
          mat-icon-button
          class="chiudi"
          (click)="chiudi.emit()"
          aria-label="Chiudi il dettaglio (Esc)"
          matTooltip="Chiudi (Esc)"
        >
          <mat-icon>close</mat-icon>
        </button>
      }
    </header>
    <div class="corpo">
      @if (a && !modifica()) {
        @if (avvisi().length > 0 || a.condition !== 'ok') {
          <div class="avvisi" role="status">
            @if (a.condition !== 'ok') {
              <span class="chip errore"
                ><mat-icon aria-hidden="true">{{
                  a.condition === 'fault' ? 'build_circle' : 'engineering'
                }}</mat-icon
                >{{ stati[a.condition] }}</span
              >
            }
            @for (s of avvisi(); track s.cosa) {
              <span class="chip" [class.errore]="s.livello === 'scaduta'"
                ><mat-icon aria-hidden="true">event</mat-icon>{{ testo(s) }}</span
              >
            }
          </div>
        }
        <dl class="lettura">
          @if (a.serial) {
            <dt>Targa o matricola</dt>
            <dd>{{ a.serial }}</dd>
          }
          @if (a.brandModel) {
            <dt>Marca e modello</dt>
            <dd>{{ a.brandModel }}</dd>
          }
          @if (!a.detailed) {
            <dt>Quantità</dt>
            <dd class="num">{{ a.quantity }}</dd>
          }
          @if (a.origin === 'owned') {
            <dt>Dove si trova</dt>
            <dd>
              @for (c of a.assignments; track c.id) {
                <div>{{ a.detailed ? '' : c.quantity + ' su ' }}{{ cantiere(c.siteId) }}</div>
              }
              @if (libereA() > 0) {
                <div class="libero">
                  {{
                    a.detailed ? 'In deposito, disponibile' : libereA() + ' disponibili in deposito'
                  }}
                </div>
              }
            </dd>
          } @else {
            <dt>Cantiere</dt>
            <dd>{{ cantiere(a.siteId) }}</dd>
            <dt>Fornitore</dt>
            <dd>{{ a.supplier || '—' }}</dd>
          }
          @if (a.origin === 'rented') {
            <dt>Noleggio</dt>
            <dd>
              dal {{ data(a.rentalFrom) }} al {{ data(a.rentalTo) }}
              @if (a.returnedOn) {
                <div class="sotto">Restituita il {{ data(a.returnedOn) }}</div>
              }
            </dd>
            @if (a.costsVisible && a.rentalRate != null) {
              <dt>Tariffa</dt>
              <dd class="num">
                {{ euro(a.rentalRate) }}
                {{ unita[a.rentalRateUnit ?? 'day'] }}
                @if (costoMaturato() != null) {
                  <div class="sotto">
                    Maturato finora: {{ euro(costoMaturato()!) }}, a giorni lavorativi del cantiere
                  </div>
                }
              </dd>
            }
          }
          @if (a.origin === 'purchased') {
            <dt>Acquisto</dt>
            <dd>
              {{ data(a.purchaseDate) }}
              @if (a.costsVisible && a.purchasePrice != null) {
                · <span class="num">{{ euro(a.purchasePrice) }}</span>
              }
            </dd>
          }
          @if (a.detailed) {
            <dt>Revisione</dt>
            <dd>{{ data(a.inspectionDue) }}</dd>
            <dt>Assicurazione</dt>
            <dd>{{ data(a.insuranceDue) }}</dd>
            <dt>Prossima manutenzione</dt>
            <dd>{{ data(a.maintenanceDue) }}</dd>
          }
          @if (a.costsVisible) {
            <dt>Costo orario</dt>
            <dd class="num">{{ euro(a.hourlyCost ?? 0) }}/h</dd>
          }
          @if (a.soldOn) {
            <dt>Venduta</dt>
            <dd>
              il {{ data(a.soldOn) }}
              @if (a.costsVisible && a.salePrice != null) {
                a <span class="num">{{ euro(a.salePrice) }}</span>
              }
              @if (a.saleNote) {
                <div class="sotto">{{ a.saleNote }}</div>
              }
            </dd>
          }
          @if (a.notes) {
            <dt>Note</dt>
            <dd class="note">{{ a.notes }}</dd>
          }
        </dl>

        <section class="storia" aria-label="Interventi e segnalazioni">
          <h3>
            <mat-icon aria-hidden="true">history</mat-icon>Interventi e segnalazioni
            <span class="conta">{{ data_.segnalazioni.length }}</span>
          </h3>
          @if (data_.segnalazioni.length === 0) {
            <p class="sotto">Nessuna segnalazione per questa attrezzatura.</p>
          } @else {
            <ul>
              @for (s of data_.segnalazioni; track s.id) {
                <li>
                  <span class="quando">{{ data(s.createdAt) }}</span>
                  <span class="cosa">
                    <strong>{{ tipiSegnalazione[s.kind] }}</strong> · {{ s.description }}
                    @if (s.outcome) {
                      <span class="sotto">Esito: {{ s.outcome }}</span>
                    }
                  </span>
                  <span class="num">
                    @if (s.status !== 'closed') {
                      <span class="chip">Aperta</span>
                    } @else if (s.cost != null) {
                      {{ euro(s.cost) }}
                    }
                  </span>
                </li>
              }
            </ul>
            @if (spesaInterventi() > 0) {
              <p class="totale">
                Spesa per interventi: <strong class="num">{{ euro(spesaInterventi()) }}</strong>
              </p>
            }
          }
        </section>

        <section class="storia" aria-label="Manutenzioni">
          <h3>
            <mat-icon aria-hidden="true">build_circle</mat-icon>Manutenzioni
            @if (manutenzioni(); as m) {
              <span class="conta">{{ m.length }}</span>
            }
          </h3>
          @if (manutenzioni() === undefined) {
            <p class="sotto">Caricamento delle fatture di manutenzione…</p>
          } @else if (manutenzioni() === null) {
            <p class="sotto">
              Manutenzioni non disponibili senza connessione: riapri la scheda quando c'è campo.
            </p>
          } @else if (manutenzioni()!.length === 0) {
            <p class="sotto">Nessuna fattura di manutenzione per questo mezzo.</p>
          } @else {
            <ul>
              @for (m of manutenzioni(); track m.invoiceId + m.description) {
                <li>
                  <span class="quando">{{ data(m.invoiceDate) }}</span>
                  <span class="cosa">
                    <strong>{{ tipoManutenzione(m.kind) }}</strong> · {{ m.description }}
                    <span class="sotto"
                      >{{ m.supplierName
                      }}{{ m.invoiceNumber ? ' · fattura ' + m.invoiceNumber : '' }}</span
                    >
                  </span>
                  <span class="num">
                    @if (m.taxableAmount != null) {
                      {{ euro(m.taxableAmount) }}
                    }
                  </span>
                </li>
              }
            </ul>
            @if (spesaManutenzioni(); as t) {
              <p class="totale">
                Spesa per manutenzioni: <strong class="num">{{ euro(t) }}</strong>
              </p>
            }
          }
        </section>
      } @else {
        <form class="modulo" (ngSubmit)="salva()" id="modulo-attrezzatura">
          @if (!a) {
            <mat-button-toggle-group
              class="origine"
              name="origin"
              aria-label="Di proprietà, a noleggio o acquistata"
              hideSingleSelectionIndicator
              [(ngModel)]="d.origin"
            >
              @for (o of origiNuove(); track o) {
                <mat-button-toggle [value]="o">{{ origini[o] }}</mat-button-toggle>
              }
            </mat-button-toggle-group>
          }
          <div class="due">
            <mat-form-field>
              <mat-label>Nome</mat-label>
              <input
                matInput
                name="name"
                [(ngModel)]="d.name"
                required
                maxlength="200"
                placeholder="Es. Escavatore 14 t, Puntelli 3 m"
                data-testid="equipment-name"
              />
            </mat-form-field>
            <mat-form-field>
              <mat-label>Categoria</mat-label>
              <input
                matInput
                name="category"
                [(ngModel)]="d.category"
                maxlength="100"
                [matAutocomplete]="auto"
              />
              <mat-autocomplete #auto="matAutocomplete">
                @for (c of categorieFiltrate(); track c) {
                  <mat-option [value]="c">{{ c }}</mat-option>
                }
              </mat-autocomplete>
              <mat-hint>Scegli una categoria già usata o scrivine una nuova</mat-hint>
            </mat-form-field>
          </div>
          <mat-checkbox name="detailed" [(ngModel)]="d.detailed"
            >Attrezzatura importante, con scheda (targa o matricola e scadenze)</mat-checkbox
          >
          @if (d.detailed) {
            <div class="due">
              <mat-form-field>
                <mat-label>Targa o matricola</mat-label>
                <input matInput name="serial" [(ngModel)]="d.serial" maxlength="100" />
              </mat-form-field>
              <mat-form-field>
                <mat-label>Marca e modello</mat-label>
                <input matInput name="brandModel" [(ngModel)]="d.brandModel" maxlength="200" />
              </mat-form-field>
            </div>
            <div class="tre">
              <app-campo-data etichetta="Revisione" [(valore)]="date.inspectionDue" />
              <app-campo-data etichetta="Assicurazione" [(valore)]="date.insuranceDue" />
              <app-campo-data etichetta="Prossima manutenzione" [(valore)]="date.maintenanceDue" />
            </div>
          } @else {
            <mat-form-field class="corto">
              <mat-label>Quantità</mat-label>
              <input
                matInput
                type="number"
                name="quantity"
                [(ngModel)]="d.quantity"
                min="1"
                step="1"
                required
              />
              @if (a && a.origin === 'owned' && a.assignments.length > 0) {
                <mat-hint>Sui cantieri ce ne sono {{ a.quantity - libereA() }}</mat-hint>
              }
            </mat-form-field>
          }

          @if (d.origin !== 'owned') {
            <div class="due">
              <mat-form-field>
                <mat-label>Cantiere</mat-label>
                <mat-select name="siteId" [(ngModel)]="d.siteId" required>
                  @for (c of data_.cantieri; track c.id) {
                    <mat-option [value]="c.id">{{ c.etichetta }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>
              <mat-form-field>
                <mat-label>Fornitore</mat-label>
                <input matInput name="supplier" [(ngModel)]="d.supplier" maxlength="200" />
              </mat-form-field>
            </div>
          }
          @if (d.origin === 'rented') {
            <div class="due">
              <app-campo-data etichetta="Inizio noleggio" [(valore)]="date.rentalFrom" />
              <app-campo-data etichetta="Fine noleggio (scadenza)" [(valore)]="date.rentalTo" />
            </div>
            @if (costi()) {
              <div class="tariffa">
                <mat-form-field>
                  <mat-label>Tariffa</mat-label>
                  <input
                    matInput
                    type="number"
                    name="rentalRate"
                    [(ngModel)]="d.rentalRate"
                    min="0"
                    step="0.01"
                  />
                  <span matTextSuffix>€</span>
                </mat-form-field>
                <mat-button-toggle-group
                  name="rentalRateUnit"
                  aria-label="Tariffa al giorno, a settimana o al mese"
                  hideSingleSelectionIndicator
                  [(ngModel)]="d.rentalRateUnit"
                >
                  <mat-button-toggle value="day">al giorno</mat-button-toggle>
                  <mat-button-toggle value="week">a settimana</mat-button-toggle>
                  <mat-button-toggle value="month">al mese</mat-button-toggle>
                </mat-button-toggle-group>
              </div>
            }
            @if (a) {
              <app-campo-data etichetta="Restituita il" [(valore)]="date.returnedOn" />
            }
          }
          @if (d.origin === 'purchased') {
            <div class="due">
              <app-campo-data etichetta="Data di acquisto" [(valore)]="date.purchaseDate" />
              @if (costi()) {
                <mat-form-field>
                  <mat-label>Prezzo di acquisto</mat-label>
                  <input
                    matInput
                    type="number"
                    name="purchasePrice"
                    [(ngModel)]="d.purchasePrice"
                    min="0"
                    step="0.01"
                  />
                  <span matTextSuffix>€</span>
                </mat-form-field>
              }
            </div>
          }
          <div class="due">
            @if (costi()) {
              <mat-form-field>
                <mat-label>Costo orario</mat-label>
                <input
                  matInput
                  type="number"
                  name="hourlyCost"
                  [(ngModel)]="d.hourlyCost"
                  min="0"
                  step="0.01"
                />
                <span matTextSuffix>€/h</span>
                <mat-hint>Servirà a calcolare il costo delle ore</mat-hint>
              </mat-form-field>
            }
            <mat-form-field>
              <mat-label>Stato</mat-label>
              <mat-select name="condition" [(ngModel)]="d.condition">
                @for (s of chiaviStato; track s) {
                  <mat-option [value]="s">{{ stati[s] }}</mat-option>
                }
              </mat-select>
            </mat-form-field>
          </div>
          @if (a && d.origin === 'owned') {
            <mat-checkbox name="venduta" [ngModel]="venduta()" (ngModelChange)="vendi($event)"
              >Venduta (resta nello storico, esce dal parco)</mat-checkbox
            >
            @if (venduta()) {
              <div class="due">
                <app-campo-data etichetta="Data di vendita" [(valore)]="date.soldOn" />
                @if (costi()) {
                  <mat-form-field>
                    <mat-label>Prezzo di vendita</mat-label>
                    <input
                      matInput
                      type="number"
                      name="salePrice"
                      [(ngModel)]="d.salePrice"
                      min="0"
                      step="0.01"
                    />
                    <span matTextSuffix>€</span>
                  </mat-form-field>
                }
              </div>
              <mat-form-field>
                <mat-label>Nota sulla vendita</mat-label>
                <input matInput name="saleNote" [(ngModel)]="d.saleNote" maxlength="1000" />
              </mat-form-field>
            }
          }
          <mat-form-field>
            <mat-label>Note</mat-label>
            <textarea
              matInput
              name="notes"
              [(ngModel)]="d.notes"
              maxlength="2000"
              rows="2"
            ></textarea>
          </mat-form-field>
        </form>
      }
    </div>
    <footer class="azioni">
      @if (modifica()) {
        @if (a) {
          <button mat-button class="elimina" (click)="elimina()">
            <mat-icon>delete</mat-icon>Togli dall'inventario
          </button>
        }
        <span class="spacer"></span>
        <button mat-button (click)="annulla()">Annulla</button>
        <button
          mat-flat-button
          type="submit"
          form="modulo-attrezzatura"
          [disabled]="!valido()"
          data-testid="equipment-save"
        >
          Salva
        </button>
      } @else {
        @if (a && data_.puoModificare && a.origin === 'rented') {
          @if (a.returnedOn) {
            <button mat-button (click)="restituita(null)">Annulla la restituzione</button>
          } @else {
            <button mat-stroked-button (click)="restituita(oggi)">
              <mat-icon>assignment_return</mat-icon>Restituita oggi
            </button>
          }
        }
        <span class="spacer"></span>
        @if (!pannello()) {
          <button mat-button (click)="chiudi.emit()">Chiudi</button>
        }
        @if (data_.puoModificare) {
          <button mat-flat-button (click)="modifica.set(true)" data-testid="equipment-edit">
            <mat-icon>edit</mat-icon
            >{{ a?.origin === 'rented' ? 'Modifica o prolunga' : 'Modifica' }}
          </button>
        }
      }
    </footer>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      min-height: 0;
      max-height: inherit;
    }
    :host(.pannello) {
      height: 100%;
    }
    .testata {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      padding: 20px 24px 12px;
    }
    :host(.pannello) .testata {
      padding: 16px 12px 12px 24px;
    }
    .titolo {
      flex: 1;
      min-width: 0;
      margin: 0;
      font: var(--mat-sys-headline-small);
      overflow-wrap: anywhere;
    }
    .titolo:focus {
      outline: none;
    }
    .titolo:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 4px;
      border-radius: var(--mat-sys-corner-extra-small);
    }
    .corpo {
      flex: 1;
      min-height: 0;
      overflow: auto;
      overscroll-behavior: contain;
      padding: 4px 24px 16px;
    }
    .azioni {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
      padding: 12px 24px;
      border-top: 1px solid var(--mat-sys-outline-variant);
    }
    .sottotitolo {
      display: block;
      font: var(--mat-sys-body-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .avvisi {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-bottom: 16px;
    }
    .chip {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 10px 2px 6px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-tertiary);
      color: var(--mat-sys-on-tertiary);
      font: var(--mat-sys-label-medium);
    }
    .chip.errore {
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
    .chip mat-icon {
      font-size: 16px;
      width: 16px;
      height: 16px;
    }
    .lettura {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: 10px 24px;
      margin: 0;
    }
    .lettura dt {
      font: var(--mat-sys-label-large);
      color: var(--mat-sys-on-surface-variant);
    }
    .lettura dd {
      margin: 0;
      font: var(--mat-sys-body-large);
    }
    .libero {
      color: var(--mat-sys-primary);
      font-weight: 500;
    }
    .sotto {
      display: block;
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .note {
      white-space: pre-line;
    }
    .num {
      font-variant-numeric: tabular-nums;
    }
    .storia {
      margin-top: 24px;
      padding-top: 16px;
      border-top: 1px solid var(--mat-sys-outline-variant);
    }
    .storia h3 {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 0 0 8px;
      font: var(--mat-sys-title-small);
    }
    .storia h3 mat-icon {
      color: var(--mat-sys-primary);
    }
    .conta {
      font: var(--mat-sys-label-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .storia ul {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .storia li {
      display: grid;
      grid-template-columns: 92px 1fr auto;
      gap: 12px;
      padding: 8px 0;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .quando {
      color: var(--mat-sys-on-surface-variant);
      font-variant-numeric: tabular-nums;
    }
    .totale {
      margin: 8px 0 0;
      text-align: right;
    }
    .modulo {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding-top: 4px;
    }
    .origine {
      width: fit-content;
      margin-bottom: 16px;
    }
    .due {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
    }
    .tre {
      display: grid;
      grid-template-columns: 1fr 1fr 1fr;
      gap: 12px;
    }
    .tariffa {
      display: flex;
      align-items: flex-start;
      gap: 12px;
    }
    .tariffa mat-button-toggle-group {
      margin-top: 4px;
    }
    .corto {
      max-width: 200px;
    }
    mat-checkbox {
      margin: 4px 0 16px;
    }
    .spacer {
      flex: 1;
    }
    .elimina {
      color: var(--mat-sys-error);
    }
    @media (max-width: 600px) {
      .due,
      .tre {
        grid-template-columns: 1fr;
        gap: 0;
      }
      .lettura {
        grid-template-columns: 1fr;
        gap: 2px;
      }
      .lettura dd {
        margin-bottom: 10px;
      }
      .storia li {
        grid-template-columns: 1fr auto;
      }
      .quando {
        grid-column: 1 / -1;
      }
    }
  `,
})
export class AttrezzaturaScheda implements OnInit {
  readonly dati = input.required<DatiSchedaAttrezzatura>();
  /** Nel pannello laterale: pulsante di chiusura in testata, «Annulla» torna alla lettura invece di chiudere. */
  readonly pannello = input(false, { transform: booleanAttribute });
  readonly esito = output<EsitoSchedaAttrezzatura>();
  readonly chiudi = output<void>();

  protected get data_(): DatiSchedaAttrezzatura {
    return this.dati();
  }

  private readonly gantt = inject(GanttService);
  private readonly fatture = inject(FattureManutenzioneService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  protected readonly euro = euro;
  protected readonly data = dataIt;
  protected readonly testo = testoScadenza;
  protected readonly origini = ETICHETTE_ORIGINE;
  protected readonly unita = ETICHETTE_UNITA_NOLEGGIO;
  protected readonly stati = ETICHETTE_STATO_MEZZO;
  protected readonly tipiSegnalazione = ETICHETTE_TIPO_SEGNALAZIONE;
  protected readonly chiaviStato = Object.keys(ETICHETTE_STATO_MEZZO) as StatoMezzo[];
  protected readonly oggi = oggiIso();

  protected a: Attrezzatura | undefined;
  protected d!: DatiAttrezzatura;
  /** Le date passano da `app-campo-data`, che lavora con stringhe (vuota = nessuna data). */
  protected date!: ReturnType<typeof dateDelModulo>;
  protected readonly modifica = signal(false);
  protected readonly venduta = signal(false);

  protected readonly avvisi = computed(() => (this.a ? scadenze(this.a) : []));
  protected readonly libereA = computed(() => (this.a ? libere(this.a) : 0));
  /** Calendario del cantiere del noleggio: il maturato conta i suoi giorni lavorativi (voce 1.16f). */
  private readonly calendario = signal<Calendario>(CALENDARIO_PREDEFINITO);
  protected readonly costoMaturato = computed(() =>
    this.a ? maturato(this.a, new Date(), this.calendario()) : null,
  );
  /** Undefined mentre carica, null senza connessione. */
  protected readonly manutenzioni = signal<VoceManutenzione[] | null | undefined>(undefined);
  protected readonly tipoManutenzione = etichettaTipo;
  protected readonly spesaManutenzioni = computed(() =>
    (this.manutenzioni() ?? []).reduce((s, m) => s + (m.taxableAmount ?? 0), 0),
  );
  protected readonly spesaInterventi = computed(() =>
    this.data_.segnalazioni.reduce((s, x) => s + (x.cost ?? 0), 0),
  );

  ngOnInit(): void {
    this.inizializza();
    if (this.a) {
      // Righe delle fatture di manutenzione (voce 1.16e): importi solo per chi vede le fatture (decisione 10).
      this.fatture
        .delMezzo(this.a.id)
        .then((v) => this.manutenzioni.set(v))
        .catch(() => this.manutenzioni.set(null));
    }
    const cantiere = this.a?.origin === 'rented' ? this.a.siteId : null;
    if (cantiere) {
      void this.gantt
        .loadCalendario(cantiere)
        .then((c) => this.calendario.set(c))
        .catch(() => undefined);
    }
  }

  /** Vero con il modulo aperto su un'attrezzatura esistente: chiudere o cambiare riga perderebbe le modifiche. */
  inModifica(): boolean {
    return this.modifica() && !!this.a;
  }

  private inizializza(): void {
    this.a = this.data_.attrezzatura;
    this.d = this.a
      ? datiDi(this.a)
      : { ...NUOVA, origin: this.data_.origine ?? 'owned', siteId: this.data_.cantiere ?? null };
    this.date = dateDelModulo(this.d, !this.a);
    this.modifica.set(!this.a);
    this.venduta.set(!!this.d.soldOn);
  }

  /** «Annulla» nel modulo: nella finestra chiude; nel pannello scarta le modifiche e torna alla lettura. */
  protected annulla(): void {
    if (this.pannello() && this.a) {
      this.inizializza();
      afterNextRender(
        () => this.host.nativeElement.querySelector<HTMLElement>('.titolo')?.focus(),
        {
          injector: this.injector,
        },
      );
      return;
    }
    this.chiudi.emit();
  }

  /** Esc nel pannello: durante la modifica annulla il modulo, senza chiudere il dettaglio. */
  protected esc(e: Event): void {
    if (!this.pannello() || !this.modifica() || !this.a) return;
    e.stopPropagation();
    this.annulla();
  }

  /** Il parco si crea solo da «Parco di proprietà»; noleggi e acquisti da «Noleggi e acquisti». */
  protected origiNuove(): Origine[] {
    return this.data_.origine === 'owned' ? ['owned'] : ['rented', 'purchased'];
  }

  protected costi(): boolean {
    return this.a ? this.a.costsVisible : true;
  }

  protected titolo(): string {
    if (this.a) return this.a.name;
    return this.data_.origine === 'owned' ? 'Aggiungi al parco' : 'Nuovo noleggio o acquisto';
  }

  protected cantiere(id: string | null): string {
    return this.data_.cantieri.find((c) => c.id === id)?.etichetta ?? 'Cantiere non visibile';
  }

  protected categorieFiltrate(): string[] {
    const q = (this.d.category ?? '').trim().toLocaleLowerCase('it');
    return this.data_.categorie.filter((c) => c.toLocaleLowerCase('it').includes(q));
  }

  protected vendi(si: boolean): void {
    this.venduta.set(si);
    this.date.soldOn = si ? this.date.soldOn || oggiIso() : '';
  }

  protected valido(): boolean {
    const d = this.d;
    return (
      !!d.name.trim() &&
      (d.detailed || (Number(d.quantity) >= 1 && Number.isInteger(Number(d.quantity)))) &&
      (d.origin === 'owned' || !!d.siteId) &&
      (d.origin !== 'rented' ||
        !this.date.rentalFrom ||
        !this.date.rentalTo ||
        this.date.rentalTo >= this.date.rentalFrom)
    );
  }

  protected salva(): void {
    if (!this.valido()) return;
    const n = (v: string) => v || null;
    const num = (v: number | null) => (v === null || (v as unknown) === '' ? null : Number(v));
    const d = this.d;
    this.esito.emit({
      azione: 'salva',
      dati: {
        ...d,
        name: d.name.trim(),
        category: d.category?.trim() || null,
        quantity: d.detailed ? 1 : Number(d.quantity),
        hourlyCost: num(d.hourlyCost) ?? 0,
        rentalRate: num(d.rentalRate),
        purchasePrice: num(d.purchasePrice),
        salePrice: this.venduta() ? num(d.salePrice) : null,
        saleNote: this.venduta() ? d.saleNote : null,
        siteId: d.origin === 'owned' ? null : d.siteId,
        inspectionDue: n(this.date.inspectionDue),
        insuranceDue: n(this.date.insuranceDue),
        maintenanceDue: n(this.date.maintenanceDue),
        rentalFrom: n(this.date.rentalFrom),
        rentalTo: n(this.date.rentalTo),
        returnedOn: n(this.date.returnedOn),
        purchaseDate: n(this.date.purchaseDate),
        soldOn: this.venduta() ? n(this.date.soldOn) : null,
      },
    });
  }

  /** «Restituita oggi» o «Annulla la restituzione» senza passare dal modulo. */
  protected restituita(quando: string | null): void {
    this.esito.emit({ azione: 'salva', dati: { ...this.d, returnedOn: quando } });
  }

  protected elimina(): void {
    this.esito.emit({ azione: 'elimina' });
  }
}

function dateDelModulo(d: DatiAttrezzatura, nuova: boolean) {
  return {
    inspectionDue: d.inspectionDue ?? '',
    insuranceDue: d.insuranceDue ?? '',
    maintenanceDue: d.maintenanceDue ?? '',
    rentalFrom: d.rentalFrom ?? (nuova ? oggiIso() : ''),
    rentalTo: d.rentalTo ?? '',
    returnedOn: d.returnedOn ?? '',
    purchaseDate: d.purchaseDate ?? (nuova ? oggiIso() : ''),
    soldOn: d.soldOn ?? '',
  };
}
