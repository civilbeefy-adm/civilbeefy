import { Component, OnInit, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { openConfirm } from '../../shared/dialogo-conferma';
import { MezziGiornoComponent } from '../attrezzature/mezzi-giorno.component';
import { CantieriService } from '../cantieri/cantieri.service';
import { SceltaGiornoComponent, formatoOre } from '../maestranze/ore-comandi';
import { giornoIso } from '../maestranze/ore.service';
import { DatiDialogoRacconti, RaccontiDialog } from './racconti.dialog';
import {
  GiornoRapportino,
  Gruppo,
  Lavorazione,
  METEO,
  Meteo,
  PropostaSmistamento,
  RapportiniService,
  Rapportino,
  csvRapportino,
  gruppiConDitteAggiunte,
} from './rapportini.service';
import { CantiereCorrenteService } from '../../core/cantiere-corrente/cantiere-corrente.service';

const FORMATO_GIORNO = new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'long' });

const FORMATO_CHIUSURA = new Intl.DateTimeFormat('it-IT', {
  day: 'numeric',
  month: 'long',
  hour: '2-digit',
  minute: '2-digit',
});

/**
 * Rapportino del giorno (voce 1.13a), pensato prima per il telefono del capocantiere: presenti e ore presi dalle ore
 * del giorno e raggruppati per squadra e ditta, meteo, lavorazioni per gruppo, note, chiusura e riapertura.
 * Si può dettare con il microfono della tastiera oppure raccontare tutta la giornata in «Detta o scrivi tutto»
 * (voce 1.13b): l'IA trascrive e propone come dividere il testo tra squadre e ditte.
 */
@Component({
  selector: 'app-rapportino-giorno',
  imports: [
    FormsModule,
    RouterLink,
    MatButtonModule,
    MatButtonToggleModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
    SceltaGiornoComponent,
    MezziGiornoComponent,
  ],
  template: `
    <div class="page">
      <div class="page-header">
        <h1>Rapportino del giorno</h1>
        <span class="subtitle">{{ cantiere()?.name }}</span>
        <span class="spacer"></span>
        <button mat-stroked-button type="button" (click)="esporta()" [disabled]="!dati()">
          <mat-icon>download</mat-icon>Esporta in Excel
        </button>
      </div>

      @if (cantieri().length === 0 && !caricamento()) {
        <section class="vuoto">
          <mat-icon aria-hidden="true">construction</mat-icon>
          <h2>Nessun cantiere</h2>
          <p>Il rapportino si scrive sui cantieri in corso di cui sei responsabile.</p>
        </section>
      } @else {
        <div class="filtri">
          <app-scelta-giorno [(giorno)]="giorno" [massimo]="oggi" [conCalendario]="true" />
        </div>

        @if (offline()) {
          <p class="avviso" role="status">
            <mat-icon aria-hidden="true">cloud_off</mat-icon>Server non raggiungibile: vedi il
            rapportino salvato sul dispositivo, le modifiche partono appena torna la rete.
          </p>
        }

        @if (caricamento()) {
          <div class="scheletro" aria-busy="true" aria-label="Caricamento del rapportino"></div>
        } @else if (!dati()) {
          <section class="vuoto">
            <mat-icon aria-hidden="true">cloud_off</mat-icon>
            <h2>Rapportino non disponibile senza rete</h2>
            <p>Apri questo giorno almeno una volta con la rete per averlo anche offline.</p>
          </section>
        } @else {
          @if (dati()!.bozza) {
            <div class="stato bozza" role="status" data-testid="draft-banner">
              <mat-icon aria-hidden="true">edit_note</mat-icon>
              <div class="stato-testo">
                <strong>Bozza sul telefono</strong>
                <span>{{ testoBozza() }}</span>
              </div>
            </div>
          }
          @if (chiuso()) {
            <div class="stato chiuso" role="status">
              <mat-icon aria-hidden="true">lock</mat-icon>
              <div class="stato-testo">
                <strong>Rapportino chiuso</strong>
                <span>{{ chiusoIl() }}. Presenti e ore restano come erano alla chiusura.</span>
              </div>
              @if (puoModificare()) {
                <button mat-stroked-button type="button" (click)="riapri()">
                  <mat-icon>lock_open</mat-icon>Riapri per modificare
                </button>
              }
            </div>
          } @else if (dati()!.unconfirmed > 0) {
            <div class="stato" role="status">
              <mat-icon aria-hidden="true">schedule</mat-icon>
              <div class="stato-testo">
                <strong
                  >{{
                    dati()!.unconfirmed === 1
                      ? '1 persona ha'
                      : dati()!.unconfirmed + ' persone hanno'
                  }}
                  ore non ancora confermate</strong
                >
                <span>Confermale prima di chiudere il rapportino.</span>
              </div>
              <a mat-button routerLink="/maestranze/squadre">Vai alle ore</a>
            </div>
          }

          @if (!solaLettura()) {
            <section class="racconta" aria-labelledby="t-racconta">
              <button
                mat-fab
                type="button"
                class="racconta-mic"
                (click)="apriRacconti()"
                aria-labelledby="t-racconta"
                data-testid="open-dictation"
              >
                <mat-icon>mic</mat-icon>
              </button>
              <div class="racconta-testo">
                <h2 id="t-racconta">Detta o scrivi tutto</h2>
                <span>{{ statoRacconti() }}</span>
              </div>
              <button mat-button type="button" (click)="apriRacconti()">Apri</button>
            </section>
          }

          <section class="blocco" aria-labelledby="t-meteo">
            <h2 id="t-meteo">Meteo</h2>
            <mat-button-toggle-group
              class="meteo"
              aria-label="Meteo"
              hideSingleSelectionIndicator
              [disabled]="solaLettura()"
              [value]="report()?.weather"
              (change)="salvaMeteo({ weather: $event.value })"
            >
              @for (m of meteo; track m.valore) {
                <mat-button-toggle [value]="m.valore">
                  <span class="meteo-voce">
                    <mat-icon aria-hidden="true">{{ m.icona }}</mat-icon>{{ m.etichetta }}
                  </span>
                </mat-button-toggle>
              }
            </mat-button-toggle-group>
            <div class="meteo-campi">
              <mat-form-field subscriptSizing="dynamic" class="temperatura">
                <mat-label>Temperatura</mat-label>
                <input
                  matInput
                  type="number"
                  inputmode="decimal"
                  min="-40"
                  max="60"
                  step="0.5"
                  [disabled]="solaLettura()"
                  [ngModel]="report()?.temperature"
                  (change)="salvaMeteo({ temperature: numero($event) })"
                />
                <span matTextSuffix>°C</span>
              </mat-form-field>
              <mat-form-field subscriptSizing="dynamic" class="nota-meteo">
                <mat-label>Nota sul meteo</mat-label>
                <input
                  matInput
                  maxlength="500"
                  placeholder="Es. pioggia dalle 14, fermi 2 ore"
                  [disabled]="solaLettura()"
                  [ngModel]="report()?.weatherNote"
                  (change)="salvaMeteo({ weatherNote: testo($event) })"
                />
              </mat-form-field>
            </div>
          </section>

          <section class="blocco" aria-labelledby="t-presenti">
            <div class="titolo-blocco">
              <h2 id="t-presenti">Presenti e lavorazioni</h2>
              <span class="totali">{{ totali() }}</span>
            </div>

            @for (g of gruppi(); track g.kind + g.key) {
              <article class="gruppo" [attr.aria-label]="g.label">
                <header>
                  <mat-icon aria-hidden="true">{{ icone[g.kind] }}</mat-icon>
                  <h3>{{ g.label }}</h3>
                  @if (g.people.length && dati()!.bozza) {
                    <span class="ore-gruppo">ore al ritorno della rete</span>
                  } @else if (g.people.length) {
                    <span class="ore-gruppo"
                      >{{ formato(g.hours) }} h
                      @if (g.cigHours) {
                        <span> · {{ formato(g.cigHours) }} h cassa int.</span>
                      }
                    </span>
                  } @else {
                    <span class="ore-gruppo">senza ore segnate</span>
                  }
                </header>
                @if (g.kind === 'person' && g.people[0]; as p) {
                  <p class="sotto-persona">
                    {{ p.qualification || 'Senza squadra' }}
                    @if (p.cigHours) {
                      · + {{ formato(p.cigHours) }} h cassa int.
                    }
                    @if (!p.confirmed && !chiuso()) {
                      <span class="da-confermare">
                        <mat-icon aria-hidden="true">schedule</mat-icon>da confermare
                      </span>
                    }
                  </p>
                } @else if (g.people.length) {
                  <ul class="persone">
                    @for (p of g.people; track p.workerId) {
                      <li>
                        <span class="nome">
                          {{ p.name }}
                          @if (p.qualification) {
                            <span class="sotto">{{ p.qualification }}</span>
                          }
                        </span>
                        @if (!dati()!.bozza) {
                          <span class="ore">
                            {{ formato(p.hours) }} h
                            @if (p.cigHours) {
                              <span class="sotto">+ {{ formato(p.cigHours) }} h cassa int.</span>
                            }
                            @if (!p.confirmed && !chiuso()) {
                              <span class="da-confermare">
                                <mat-icon aria-hidden="true">schedule</mat-icon>da confermare
                              </span>
                            }
                          </span>
                        }
                      </li>
                    }
                  </ul>
                }
                @if (solaLettura()) {
                  <p class="testo-letto" [class.assente]="!testoDi(g)">
                    {{ testoDi(g) || 'Nessuna lavorazione scritta' }}
                  </p>
                } @else {
                  <mat-form-field subscriptSizing="dynamic" class="lavorazioni">
                    <mat-label>Lavorazioni</mat-label>
                    <textarea
                      matInput
                      rows="3"
                      maxlength="4000"
                      placeholder="Scrivi o detta con il microfono della tastiera"
                      [ngModel]="testoDi(g)"
                      (change)="salvaLavorazione(g, testo($event))"
                      [attr.data-testid]="'works-' + g.kind"
                    ></textarea>
                  </mat-form-field>
                }
                @if (
                  !solaLettura() && (g.suggestion || (!g.people.length && g.kind === 'company'))
                ) {
                  <div class="azioni-gruppo">
                    @if (g.suggestion && !contiene(g)) {
                      <button mat-button type="button" (click)="inserisci(g)">
                        <mat-icon>playlist_add</mat-icon>Inserisci nel rapportino
                      </button>
                    }
                    @if (!g.people.length && g.kind === 'company') {
                      <button mat-button type="button" (click)="togliDitta(g)">
                        <mat-icon>remove_circle_outline</mat-icon>Togli questa ditta
                      </button>
                    }
                  </div>
                  @if (g.suggestion && !contiene(g)) {
                    <p class="suggerimento">{{ origineProposta() }}: «{{ g.suggestion }}»</p>
                  }
                }
              </article>
            } @empty {
              <div class="vuoto piccolo">
                <mat-icon aria-hidden="true">engineering</mat-icon>
                <p>Nessuna ora segnata su questo cantiere per il giorno scelto.</p>
                <a mat-button routerLink="/maestranze/squadre">Vai alle ore della ditta</a>
              </div>
            }

            @if (!solaLettura()) {
              <form class="aggiungi" (ngSubmit)="aggiungiDitta()">
                <mat-form-field subscriptSizing="dynamic">
                  <mat-label>Ditta presente senza ore segnate</mat-label>
                  <input matInput name="ditta" maxlength="200" [(ngModel)]="nuovaDitta" />
                </mat-form-field>
                <button mat-stroked-button type="submit" [disabled]="!nuovaDitta.trim()">
                  <mat-icon>add</mat-icon>Aggiungi una ditta
                </button>
              </form>
            }
          </section>

          <section class="blocco" aria-labelledby="t-mezzi">
            <app-mezzi-giorno
              [siteId]="siteId()!"
              [giorno]="giorno()"
              [solaLettura]="solaLettura()"
            />
          </section>

          <section class="blocco" aria-labelledby="t-note">
            <h2 id="t-note">Note del giorno</h2>
            @if (solaLettura()) {
              <p class="testo-letto" [class.assente]="!report()?.notes">
                {{ report()?.notes || 'Nessuna nota' }}
              </p>
            } @else {
              <mat-form-field subscriptSizing="dynamic" class="lavorazioni">
                <mat-label>Visite, prove, ordini di servizio, consegne</mat-label>
                <textarea
                  matInput
                  rows="3"
                  maxlength="4000"
                  [ngModel]="report()?.notes"
                  (change)="salvaMeteo({ notes: testo($event) })"
                  data-testid="report-notes"
                ></textarea>
              </mat-form-field>
            }
          </section>

          @if (puoModificare() && !chiuso()) {
            <div class="barra-chiusura">
              <button
                mat-flat-button
                type="button"
                (click)="chiudi()"
                [disabled]="salvataggio()"
                data-testid="close-report"
              >
                <mat-icon>task_alt</mat-icon>Chiudi il rapportino
              </button>
            </div>
          }
        }
      }
    </div>
  `,
  styles: `
    .spacer {
      flex: 1;
    }
    .filtri {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px;
      margin-bottom: 16px;
    }
    .cantiere {
      width: 300px;
    }
    .avviso,
    .stato {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 12px 16px;
      margin: 0 0 16px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface-container-high);
    }
    .stato.chiuso {
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .stato.bozza {
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
    }
    .stato-testo {
      display: flex;
      flex-direction: column;
      flex: 1;
      font: var(--mat-sys-body-medium);
    }
    .scheletro {
      height: 360px;
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface-container);
    }
    .racconta {
      display: flex;
      align-items: center;
      gap: 16px;
      max-width: 880px;
      padding: 16px 20px;
      margin-bottom: 28px;
      border-radius: var(--mat-sys-corner-extra-large);
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
    }
    .racconta-testo {
      display: flex;
      flex-direction: column;
      flex: 1;
      min-width: 0;
      font: var(--mat-sys-body-medium);
    }
    .racconta-testo h2 {
      font: var(--mat-sys-title-medium);
      margin: 0;
    }
    .blocco {
      max-width: 880px;
      margin-bottom: 28px;
    }
    .blocco h2 {
      font: var(--mat-sys-title-medium);
      margin: 0 0 12px;
    }
    .titolo-blocco {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 4px 12px;
      margin-bottom: 12px;
    }
    .titolo-blocco h2 {
      margin: 0;
    }
    .totali {
      font: var(--mat-sys-body-medium);
      color: var(--mat-sys-on-surface-variant);
      font-variant-numeric: tabular-nums;
    }
    .meteo {
      display: flex;
      flex-wrap: wrap;
    }
    .meteo-voce {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .meteo-campi {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      margin-top: 12px;
    }
    .temperatura {
      width: 140px;
    }
    .nota-meteo {
      flex: 1;
      min-width: 240px;
    }
    .gruppo {
      padding: 16px 20px;
      margin-bottom: 12px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface);
    }
    .gruppo header {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }
    .gruppo header mat-icon {
      color: var(--mat-sys-primary);
    }
    .gruppo h3 {
      font: var(--mat-sys-title-small);
      margin: 0;
      flex: 1;
      min-width: 0;
    }
    .ore-gruppo {
      font: var(--mat-sys-label-large);
      color: var(--mat-sys-on-surface-variant);
      font-variant-numeric: tabular-nums;
    }
    .persone {
      list-style: none;
      padding: 0;
      margin: 10px 0 12px;
      border-top: 1px solid var(--mat-sys-outline-variant);
    }
    .persone li {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      padding: 8px 0;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .nome,
    .ore {
      display: flex;
      flex-direction: column;
    }
    .ore {
      align-items: flex-end;
      font-variant-numeric: tabular-nums;
      font: var(--mat-sys-title-small);
    }
    .sotto {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .da-confermare {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      margin-top: 2px;
      padding: 0 8px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
      font: var(--mat-sys-label-small);
    }
    .da-confermare mat-icon {
      font-size: 14px;
      width: 14px;
      height: 14px;
    }
    .sotto-persona {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 8px;
      margin: 4px 0 0 34px;
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .testo-letto {
      margin: 12px 0 0;
      font: var(--mat-sys-body-large);
      white-space: pre-line;
    }
    .testo-letto.assente {
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-medium);
    }
    .lavorazioni {
      width: 100%;
      margin-top: 8px;
    }
    .azioni-gruppo {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 4px;
    }
    .suggerimento {
      margin: 4px 0 0;
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
      white-space: pre-line;
    }
    .aggiungi {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px;
      margin-top: 8px;
    }
    .aggiungi mat-form-field {
      flex: 1;
      min-width: 240px;
    }
    .barra-chiusura {
      position: sticky;
      bottom: 0;
      display: flex;
      justify-content: flex-end;
      max-width: 880px;
      padding: 12px 0;
      background: var(--mat-sys-surface);
      border-top: 1px solid var(--mat-sys-outline-variant);
    }
    .vuoto {
      text-align: center;
      padding: 40px 16px;
    }
    .vuoto.piccolo {
      padding: 24px 16px;
      border: 1px dashed var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
    }
    .vuoto mat-icon {
      font-size: 40px;
      width: 40px;
      height: 40px;
      color: var(--mat-sys-on-surface-variant);
    }
    /* Telefono: campi a tutta larghezza, la chiusura resta in basso a portata di pollice. */
    @media (max-width: 760px) {
      .cantiere {
        width: 100%;
      }
      .gruppo {
        padding: 14px;
      }
      .meteo mat-button-toggle {
        flex: 1 1 33%;
      }
      .barra-chiusura {
        padding: 12px 0 calc(12px + env(safe-area-inset-bottom));
      }
      .barra-chiusura button {
        width: 100%;
      }
      .stato {
        flex-wrap: wrap;
      }
    }
  `,
})
export class RapportinoGiornoPage implements OnInit {
  private readonly corrente = inject(CantiereCorrenteService);
  private readonly service = inject(RapportiniService);
  private readonly cantieriService = inject(CantieriService);
  private readonly profilo = inject(ProfiloService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly dialog = inject(MatDialog);
  private readonly snack = inject(MatSnackBar);

  protected readonly meteo = METEO;
  protected readonly icone: Record<string, string> = {
    team: 'groups',
    person: 'person',
    company: 'business',
  };
  protected readonly oggi = giornoIso();
  protected readonly formato = formatoOre;

  protected readonly cantieri = this.corrente.cantieri;
  protected readonly siteId = this.corrente.id;
  protected readonly giorno = signal(giornoIso());
  protected readonly dati = signal<GiornoRapportino | null>(null);
  protected readonly offline = signal(false);
  protected readonly caricamento = signal(true);
  protected readonly salvataggio = signal(false);
  protected nuovaDitta = '';

  protected readonly cantiere = computed(() => this.cantieri().find((c) => c.id === this.siteId()));
  protected readonly report = computed(() => this.dati()?.report ?? null);
  protected readonly chiuso = computed(() => this.report()?.status === 'closed');
  protected readonly puoModificare = computed(() =>
    this.profilo.permissions().has('rapportini-giorno:edit'),
  );
  protected readonly solaLettura = computed(() => !this.puoModificare() || this.chiuso());
  protected readonly gruppi = computed(() => {
    const d = this.dati();
    return d ? gruppiConDitteAggiunte(d.groups, d.works) : [];
  });
  protected readonly totali = computed(() => {
    const g = this.gruppi();
    const persone = g.reduce((t, x) => t + x.people.length, 0);
    const ore = g.reduce((t, x) => t + x.hours, 0);
    const cig = g.reduce((t, x) => t + x.cigHours, 0);
    if (persone === 0) {
      return '';
    }
    return (
      `${persone === 1 ? '1 presente' : persone + ' presenti'} · ${formatoOre(ore)} h` +
      (cig ? ` · ${formatoOre(cig)} h cassa integrazione` : '')
    );
  });
  protected readonly statoRacconti = computed(() => {
    const r = this.dati()?.dictations ?? [];
    const daFare = r.filter((x) => x.status !== 'sorted').length;
    if (!r.length) {
      return 'Racconta la giornata a voce: l\u2019IA la divide tra squadre e ditte';
    }
    return daFare
      ? `${daFare === 1 ? '1 racconto' : daFare + ' racconti'} da aggiungere al rapportino`
      : 'Racconti già aggiunti al rapportino';
  });
  /** Da dove vengono le schede della bozza (voce 4.4). */
  protected readonly testoBozza = computed(() => {
    const da = this.dati()?.bozza?.da;
    return da
      ? `Squadre e ditte ${this.quando(da)}, senza ore: le ore e le modifiche partono appena torna la rete.`
      : 'Nessun giorno recente sul telefono da cui copiare le squadre: aggiungi le ditte presenti. Le modifiche partono appena torna la rete.';
  });
  /** Testo davanti alle lavorazioni proposte: dalle ore o, nella bozza, dal giorno copiato. */
  protected readonly origineProposta = computed(() => {
    const da = this.dati()?.bozza?.da;
    if (!da) {
      return 'Dalle ore';
    }
    return da === giornoIso(this.giorno(), -1) ? 'Ieri' : `Il ${this.giornoBreve(da)}`;
  });

  protected readonly chiusoIl = computed(() => {
    const at = this.report()?.closedAt;
    return at ? `Chiuso il ${FORMATO_CHIUSURA.format(new Date(at))}` : 'Chiuso';
  });

  constructor() {
    effect(() => {
      const siteId = this.siteId();
      const giorno = this.giorno();
      untracked(() => {
        if (siteId) {
          void this.carica(siteId, giorno);
          void this.router.navigate([], {
            queryParams: { site: siteId, date: giorno },
            replaceUrl: true,
          });
        }
      });
    });
  }

  async ngOnInit(): Promise<void> {
    await this.profilo.load();
    const query = this.route.snapshot.queryParamMap;
    const data = query.get('date');
    if (data && /^\d{4}-\d{2}-\d{2}$/.test(data) && data <= this.oggi) {
      this.giorno.set(data);
    }
    const cantieri = await this.cantieriService.load();
    // Un link con il cantiere (notifiche, archivio) lo rende il cantiere corrente (ADR 0064).
    const richiesto = cantieri.find((c) => c.id === query.get('site'));
    if (richiesto) {
      this.corrente.scegli(richiesto.id);
    }
    if (cantieri.length === 0) {
      this.caricamento.set(false);
    }
  }

  protected numero(evento: Event): number | null {
    const v = (evento.target as HTMLInputElement).value;
    const n = Number(v);
    return v === '' || !Number.isFinite(n) ? null : Math.min(60, Math.max(-40, n));
  }

  protected testo(evento: Event): string {
    return (evento.target as HTMLInputElement | HTMLTextAreaElement).value;
  }

  protected testoDi(g: Gruppo): string {
    return this.lavorazioneDi(g)?.description ?? '';
  }

  protected contiene(g: Gruppo): boolean {
    return !!g.suggestion && this.testoDi(g).includes(g.suggestion);
  }

  protected async salvaMeteo(
    cambio: Partial<Pick<Rapportino, 'weather' | 'temperature' | 'weatherNote' | 'notes'>> & {
      weather?: Meteo | null;
    },
  ): Promise<void> {
    await this.salvaStato(this.report()?.status ?? 'open', cambio);
  }

  protected async salvaLavorazione(g: Gruppo, descrizione: string): Promise<void> {
    const siteId = this.siteId();
    if (!siteId || descrizione.trim() === this.testoDi(g).trim()) {
      return;
    }
    const l = await this.service.salvaLavorazione(
      siteId,
      this.giorno(),
      g.kind,
      g.key,
      descrizione,
    );
    this.sostituisciLavorazione(l);
  }

  protected async inserisci(g: Gruppo): Promise<void> {
    const attuale = this.testoDi(g).trim();
    await this.salvaLavorazione(g, attuale ? `${attuale}\n${g.suggestion}` : g.suggestion!);
  }

  protected async aggiungiDitta(): Promise<void> {
    const nome = this.nuovaDitta.trim();
    if (!nome) {
      return;
    }
    const esiste = this.gruppi().some(
      (g) => g.kind === 'company' && g.key.toLocaleLowerCase('it') === nome.toLocaleLowerCase('it'),
    );
    this.nuovaDitta = '';
    if (esiste) {
      this.snack.open(`«${nome}» è già nel rapportino`, undefined, { duration: 3000 });
      return;
    }
    const siteId = this.siteId()!;
    const l = await this.service.salvaLavorazione(siteId, this.giorno(), 'company', nome, null);
    this.sostituisciLavorazione(l);
  }

  protected async togliDitta(g: Gruppo): Promise<void> {
    const l = this.lavorazioneDi(g);
    if (!l) {
      // Ditta copiata nella bozza e non ancora scritta: si toglie solo dalla vista.
      this.dati.update((d) =>
        d ? { ...d, groups: d.groups.filter((x) => x.kind !== g.kind || x.key !== g.key) } : d,
      );
      return;
    }
    const ok = await openConfirm(this.dialog, {
      title: 'Togliere questa ditta?',
      message: `«${g.label}» e le sue lavorazioni non saranno più nel rapportino.`,
      confirm: 'Togli',
    });
    if (ok) {
      await this.service.togliLavorazione(l);
      this.dati.update((d) => (d ? { ...d, works: d.works.filter((x) => x.id !== l.id) } : d));
    }
  }

  protected async chiudi(): Promise<void> {
    const d = this.dati();
    if (!d) {
      return;
    }
    if (d.bozza) {
      const ok = await openConfirm(this.dialog, {
        title: 'Chiudere la bozza?',
        message:
          'Le ore si fotografano quando il rapportino arriva al server. Se le ore degli operai non sono ancora arrivate, dovrai riaprirlo e richiuderlo.',
        confirm: 'Chiudi',
      });
      if (!ok) {
        return;
      }
    } else if (d.unconfirmed > 0) {
      const ok = await openConfirm(this.dialog, {
        title: 'Chiudere con ore da confermare?',
        message:
          'Alcune ore non sono ancora confermate. Il rapportino conserverà le ore di adesso: se poi cambiano, dovrai riaprirlo e richiuderlo.',
        confirm: 'Chiudi comunque',
      });
      if (!ok) {
        return;
      }
    }
    this.salvataggio.set(true);
    try {
      await this.salvaStato('closed', {});
      this.snack.open('Rapportino chiuso', undefined, { duration: 3000 });
    } finally {
      this.salvataggio.set(false);
    }
  }

  protected async riapri(): Promise<void> {
    await this.salvaStato('open', {});
    const siteId = this.siteId();
    // Prima la riapertura deve arrivare al server, poi si ricarica (altrimenti tornerebbe la copia chiusa).
    await this.service.invia();
    if (siteId) {
      // Riaperto, i presenti tornano a venire dalle ore di adesso.
      await this.carica(siteId, this.giorno());
    }
  }

  protected apriRacconti(): void {
    const siteId = this.siteId();
    const d = this.dati();
    if (!siteId || !d) {
      return;
    }
    const giorno = this.giorno();
    const dati: DatiDialogoRacconti = {
      siteId,
      date: giorno,
      racconti: d.dictations,
      ricarica: async () => {
        const { giorno: g } = await this.service.giorno(siteId, giorno);
        if (g && this.siteId() === siteId && this.giorno() === giorno) {
          this.dati.set(g);
        }
        return g?.dictations ?? [];
      },
      aggiungi: (p) => this.aggiungiProposta(p),
    };
    this.dialog
      .open(RaccontiDialog, { data: dati, width: '720px', maxWidth: '100vw', autoFocus: false })
      .afterClosed()
      .subscribe(() => {
        if (this.siteId() === siteId && this.giorno() === giorno) {
          void this.carica(siteId, giorno);
        }
      });
  }

  /** Accoda ogni parte della proposta alle lavorazioni del suo gruppo, il resto alle note del giorno. */
  private async aggiungiProposta(p: PropostaSmistamento): Promise<void> {
    for (const parte of p.groups) {
      const testo = parte.text.trim();
      if (!testo) {
        continue;
      }
      const g = this.gruppi().find((x) => x.kind === parte.kind && x.key === parte.key) ?? {
        kind: parte.kind,
        key: parte.key,
        label: parte.label,
        people: [],
        hours: 0,
        cigHours: 0,
        suggestion: null,
      };
      const attuale = this.testoDi(g).trim();
      await this.salvaLavorazione(g, attuale ? `${attuale}\n${testo}` : testo);
    }
    const extra = [p.notes, p.unassigned].map((x) => x?.trim()).filter((x) => !!x);
    if (extra.length) {
      const note = this.report()?.notes?.trim();
      await this.salvaMeteo({ notes: [note, ...extra].filter((x) => !!x).join('\n') });
    }
  }

  protected esporta(): void {
    const d = this.dati();
    if (!d) {
      return;
    }
    const blob = new Blob(['﻿' + csvRapportino(d, this.gruppi(), d.works)], {
      type: 'text/csv;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rapportino-${d.site.code || 'cantiere'}-${d.date}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  private async salvaStato(
    status: 'open' | 'closed',
    cambio: Partial<Pick<Rapportino, 'weather' | 'temperature' | 'weatherNote' | 'notes'>>,
  ): Promise<void> {
    const siteId = this.siteId();
    if (!siteId) {
      return;
    }
    const r = this.report();
    const nuovo = await this.service.salvaRapportino(siteId, this.giorno(), {
      weather: r?.weather ?? null,
      temperature: r?.temperature ?? null,
      weatherNote: r?.weatherNote ?? null,
      notes: r?.notes ?? null,
      ...cambio,
      status,
    });
    this.dati.update((d) => (d ? { ...d, report: nuovo } : d));
  }

  /** «di ieri» oppure «del 12 dicembre». */
  private quando(giorno: string): string {
    return giorno === giornoIso(this.giorno(), -1) ? 'di ieri' : `del ${this.giornoBreve(giorno)}`;
  }

  private giornoBreve(giorno: string): string {
    return FORMATO_GIORNO.format(new Date(`${giorno}T12:00:00`));
  }

  private lavorazioneDi(g: Gruppo): Lavorazione | undefined {
    return this.dati()?.works.find((l) => l.groupKind === g.kind && l.groupKey === g.key);
  }

  private sostituisciLavorazione(l: Lavorazione): void {
    this.dati.update((d) =>
      d ? { ...d, works: [...d.works.filter((x) => x.id !== l.id), l] } : d,
    );
  }

  private async carica(siteId: string, giorno: string): Promise<void> {
    this.caricamento.set(true);
    try {
      const { giorno: g, offline } = await this.service.giorno(siteId, giorno);
      if (this.siteId() === siteId && this.giorno() === giorno) {
        this.dati.set(g);
        this.offline.set(offline);
      }
    } finally {
      this.caricamento.set(false);
    }
  }
}
