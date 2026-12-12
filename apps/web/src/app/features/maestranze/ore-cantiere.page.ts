import { Component, OnInit, computed, effect, inject, signal, untracked } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatMenuModule } from '@angular/material/menu';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { openConfirm } from '../../shared/dialogo-conferma';
import { Cantiere, CantieriService } from '../cantieri/cantieri.service';
import { SceltaGiornoComponent, formatoOre, motivoMancante, oltreLaGiornata } from './ore-comandi';
import {
  MOTIVI_CIG,
  MotivoCig,
  OreService,
  PersonaOre,
  RigaOre,
  VistaOre,
  cigDiversa,
  cigEffettiva,
  csvOre,
  etichettaMotivo,
  giornoIso,
  lunedi,
  nomePersona,
  oreDiverse,
  oreEffettive,
} from './ore.service';
import { ETICHETTE_TIPO } from './personale.service';

type Modo = 'personale' | 'subappalto';
type Filtro = '' | 'daConfermare' | 'diverse';

interface Riga {
  persona: PersonaOre;
  ore: RigaOre | undefined;
  /** Prima riga di una squadra nell'ordine «per squadre»: titolo del gruppo. */
  gruppo?: string;
}

/**
 * Ore del cantiere per il capocantiere (voci 1.12b-c): «Personale della ditta» e «Subappalto e cottimo». Giorno:
 * ore dell'operaio e del capocantiere affiancate, giallo dove differiscono, cassa integrazione, «Conferma le ore del
 * giorno». Settimana: ore effettive per persona e giorno. Si scrive da tastiera; esporta in CSV per Excel.
 */
@Component({
  selector: 'app-ore-cantiere',
  imports: [
    FormsModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatMenuModule,
    MatSelectModule,
    MatTooltipModule,
    SceltaGiornoComponent,
  ],
  template: `
    <div class="page">
      <div class="page-header">
        <h1>{{ modo() === 'personale' ? 'Personale della ditta' : 'Subappalto e cottimo' }}</h1>
        <span class="subtitle">{{ sintesi() }}</span>
        <span class="spacer"></span>
        <button mat-stroked-button type="button" (click)="esporta()" [disabled]="!vista()">
          <mat-icon>download</mat-icon>Esporta in Excel
        </button>
      </div>

      @if (cantieri().length === 0 && !caricamento()) {
        <section class="vuoto">
          <mat-icon aria-hidden="true">construction</mat-icon>
          <h2>Nessun cantiere da gestire</h2>
          <p>Le ore si segnano sui cantieri in corso di cui sei responsabile.</p>
        </section>
      } @else {
        <div class="filtri">
          <mat-form-field subscriptSizing="dynamic" class="cantiere">
            <mat-label>Cantiere</mat-label>
            <mat-select
              [ngModel]="siteId()"
              (ngModelChange)="siteId.set($event)"
              data-testid="hours-site"
            >
              @for (c of cantieri(); track c.id) {
                <mat-option [value]="c.id"
                  >{{ c.code ? c.code + ' · ' : '' }}{{ c.name }}</mat-option
                >
              }
            </mat-select>
          </mat-form-field>
          <mat-button-toggle-group
            aria-label="Periodo"
            hideSingleSelectionIndicator
            [value]="periodo()"
            (change)="periodo.set($event.value)"
          >
            <mat-button-toggle value="giorno">Giorno</mat-button-toggle>
            <mat-button-toggle value="settimana">Settimana</mat-button-toggle>
          </mat-button-toggle-group>
          <app-scelta-giorno [(giorno)]="giorno" [massimo]="oggi" [conCalendario]="true" />
        </div>

        @if (offline()) {
          <p class="avviso" role="status">
            <mat-icon aria-hidden="true">cloud_off</mat-icon>Server non raggiungibile: vedi le ore
            salvate sul dispositivo, le modifiche partono appena torna la rete.
          </p>
        }

        @if (periodo() === 'giorno') {
          <div class="comandi">
            <mat-button-toggle-group
              aria-label="Mostra"
              hideSingleSelectionIndicator
              [value]="filtro()"
              (change)="filtro.set($event.value)"
            >
              <mat-button-toggle value="">Tutti</mat-button-toggle>
              <mat-button-toggle value="daConfermare">Da confermare</mat-button-toggle>
              <mat-button-toggle value="diverse">In giallo</mat-button-toggle>
            </mat-button-toggle-group>
            @if (modo() === 'personale') {
              <mat-button-toggle-group
                aria-label="Ordina"
                hideSingleSelectionIndicator
                [value]="ordine()"
                (change)="ordine.set($event.value)"
              >
                <mat-button-toggle value="persone">Per persone</mat-button-toggle>
                <mat-button-toggle value="squadre">Per squadre</mat-button-toggle>
              </mat-button-toggle-group>
            } @else {
              <button
                mat-stroked-button
                type="button"
                [matMenuTriggerFor]="menuAggiungi"
                [disabled]="aggiungibili().length === 0"
              >
                <mat-icon>person_add</mat-icon>Aggiungi dall'elenco
              </button>
              <mat-menu #menuAggiungi="matMenu">
                @for (p of aggiungibili(); track p.id) {
                  <button mat-menu-item (click)="aggiungi(p)">
                    {{ nome(p) }}
                    @if (p.companyName) {
                      · {{ p.companyName }}
                    }
                  </button>
                }
              </mat-menu>
            }
            <span class="spacer"></span>
            <button
              mat-flat-button
              type="button"
              (click)="confermaGiorno()"
              [disabled]="daConfermare().length === 0 || salvataggio()"
              data-testid="confirm-day"
            >
              <mat-icon>verified</mat-icon>Conferma le ore del giorno ({{ daConfermare().length }})
            </button>
          </div>

          @if (caricamento()) {
            <div
              class="tabella scheletro"
              aria-busy="true"
              aria-label="Caricamento delle ore"
            ></div>
          } @else if (righe().length === 0) {
            <section class="vuoto">
              <mat-icon aria-hidden="true">{{
                filtro() ? 'filter_alt_off' : 'engineering'
              }}</mat-icon>
              @if (filtro()) {
                <h2>Nessuna persona corrisponde al filtro</h2>
                <button mat-button (click)="filtro.set('')">Mostra tutti</button>
              } @else {
                <h2>Nessuno su questo cantiere</h2>
                <p>
                  @if (modo() === 'personale') {
                    Impegna le persone sul cantiere dall'Elenco personale.
                  } @else {
                    Usa «Aggiungi dall'elenco» per chi ha lavorato oggi.
                  }
                </p>
              }
            </section>
          } @else {
            <div class="tabella" role="table" aria-label="Ore del giorno">
              <div class="intestazione" role="row">
                <span role="columnheader">Persona</span>
                <span role="columnheader">Ore dell'operaio</span>
                <span role="columnheader">Ore capocantiere</span>
                <span role="columnheader">Cassa integrazione</span>
                <span role="columnheader">Stato</span>
              </div>
              @for (r of righe(); track r.persona.id) {
                @if (r.gruppo) {
                  <div class="gruppo" role="row">
                    <span role="cell">{{ r.gruppo }}</span>
                  </div>
                }
                <div class="riga" role="row" [class.confermata]="!!r.ore?.confirmedAt">
                  <span class="col-nome" role="cell">
                    <span class="titolo">{{ nome(r.persona) }}</span>
                    <span class="sotto">
                      {{ r.persona.qualification || tipi[r.persona.kind] }}
                      @if (r.persona.companyName) {
                        · {{ r.persona.companyName }}
                      }
                    </span>
                  </span>
                  <span class="col-operaio" role="cell" [class.giallo]="!!r.ore && diverse(r.ore)">
                    <span class="num">{{
                      r.ore?.workerHours != null
                        ? formato(r.ore!.workerHours) + ' h'
                        : 'Non segnate'
                    }}</span>
                    @if (r.ore?.workerActivity) {
                      <span class="sotto attivita" [matTooltip]="r.ore!.workerActivity!">{{
                        r.ore!.workerActivity
                      }}</span>
                    } @else if (r.ore && !r.ore.workerSentAt && r.ore.workerHours != null) {
                      <span class="sotto">non ancora inviate</span>
                    }
                  </span>
                  <span class="col-input" role="cell">
                    <mat-form-field subscriptSizing="dynamic" appearance="outline" class="numero">
                      <input
                        matInput
                        type="number"
                        inputmode="decimal"
                        min="0"
                        max="24"
                        step="0.5"
                        [attr.aria-label]="'Ore capocantiere di ' + nome(r.persona)"
                        [placeholder]="
                          r.ore?.workerHours != null ? formato(r.ore!.workerHours) : '–'
                        "
                        [ngModel]="r.ore?.managerHours"
                        (change)="salva(r, { managerHours: numero($event) })"
                      />
                    </mat-form-field>
                  </span>
                  <span
                    class="col-input col-cig"
                    role="cell"
                    [class.giallo]="!!r.ore && cigDiversa(r.ore)"
                  >
                    <mat-form-field subscriptSizing="dynamic" appearance="outline" class="numero">
                      <input
                        matInput
                        type="number"
                        inputmode="decimal"
                        min="0"
                        max="24"
                        step="0.5"
                        [attr.aria-label]="'Cassa integrazione di ' + nome(r.persona)"
                        [placeholder]="
                          r.ore?.workerCigHours != null ? formato(r.ore!.workerCigHours) : '0'
                        "
                        [ngModel]="bozzeCig()[r.persona.id] ?? r.ore?.cigHours"
                        (change)="salva(r, { cigHours: numero($event) })"
                      />
                    </mat-form-field>
                    @if (cigDaMostrare(r) > 0) {
                      <mat-form-field subscriptSizing="dynamic" appearance="outline" class="motivo">
                        <mat-select
                          [attr.aria-label]="
                            'Motivo della cassa integrazione di ' + nome(r.persona)
                          "
                          [placeholder]="motivo(r.ore?.workerCigReason) || 'Motivo'"
                          [value]="r.ore?.cigHours != null ? r.ore!.cigReason : null"
                          (selectionChange)="salva(r, { cigReason: $event.value })"
                        >
                          @for (m of motivi; track m.valore) {
                            <mat-option [value]="m.valore">{{ m.etichetta }}</mat-option>
                          }
                        </mat-select>
                      </mat-form-field>
                    }
                    @if (bozzeCig()[r.persona.id] != null) {
                      <span class="sotto manca">Scegli il motivo</span>
                    } @else if (r.ore && cigDiversa(r.ore)) {
                      <span class="sotto"
                        >proposta {{ formato(r.ore.workerCigHours) }} h ·
                        {{ motivo(r.ore.workerCigReason) }}</span
                      >
                    }
                  </span>
                  <span class="col-stato" role="cell">
                    @if (r.ore?.confirmedAt) {
                      <mat-icon aria-hidden="true">verified</mat-icon>Confermate
                      <button
                        mat-icon-button
                        type="button"
                        (click)="salva(r, { confirmed: false })"
                        matTooltip="Riapri per correggere"
                        [attr.aria-label]="'Riapri le ore di ' + nome(r.persona)"
                      >
                        <mat-icon>lock_open</mat-icon>
                      </button>
                    } @else if (r.ore && effettive(r.ore) != null) {
                      <mat-icon aria-hidden="true">schedule</mat-icon>Da confermare
                    } @else {
                      <span class="assente">Nessuna ora</span>
                    }
                    @if (r.ore && !r.ore.confirmedAt) {
                      <button
                        mat-icon-button
                        type="button"
                        (click)="togli(r)"
                        matTooltip="Togli la riga"
                        [attr.aria-label]="'Togli le ore di ' + nome(r.persona)"
                      >
                        <mat-icon>delete_outline</mat-icon>
                      </button>
                    }
                  </span>
                </div>
              }
              <div class="totale" role="row">
                <span role="cell">Totale del giorno</span>
                <span role="cell" class="num">{{ formato(totali().operaio) }} h</span>
                <span role="cell" class="num">{{ formato(totali().effettive) }} h effettive</span>
                <span role="cell" class="num">{{ formato(totali().cig) }} h</span>
                <span role="cell"></span>
              </div>
            </div>
            <p class="legenda">
              <span class="campione giallo" aria-hidden="true"></span>In giallo le ore dell'operaio
              diverse da quelle del capocantiere: contano quelle del capocantiere. Un campo vuoto
              conferma le ore dell'operaio; lo stesso vale per la cassa integrazione proposta, con
              il suo motivo.
            </p>
          }
        } @else {
          @if (caricamento()) {
            <div
              class="tabella scheletro"
              aria-busy="true"
              aria-label="Caricamento delle ore"
            ></div>
          } @else {
            <div class="settimana" role="table" aria-label="Ore effettive della settimana">
              <div class="sett-riga intestazione" role="row">
                <span role="columnheader">Persona</span>
                @for (g of giorniSettimana(); track g.giorno) {
                  <span role="columnheader" class="num">{{ g.etichetta }}</span>
                }
                <span role="columnheader" class="num">Totale</span>
              </div>
              @for (s of righeSettimana(); track s.persona.id) {
                <div class="sett-riga" role="row">
                  <span role="cell" class="titolo">{{ nome(s.persona) }}</span>
                  @for (c of s.celle; track c.giorno) {
                    <button
                      type="button"
                      role="cell"
                      class="cella num"
                      [class.giallo]="c.diverse"
                      [class.confermata]="c.confermata"
                      (click)="apriGiorno(c.giorno)"
                      [attr.aria-label]="nome(s.persona) + ', ' + c.giorno + ': ' + c.testo"
                    >
                      {{ c.ore }}
                    </button>
                  }
                  <span role="cell" class="num totale-sett">{{ formato(s.totale) }}</span>
                </div>
              } @empty {
                <p class="vuoto-sett">Nessuna ora segnata in questa settimana.</p>
              }
            </div>
            <p class="legenda">
              Ore effettive. In grassetto le confermate, in giallo quelle corrette dal capocantiere.
              Tocca un giorno per aprirlo.
            </p>
          }
        }
      }
    </div>
  `,
  styles: `
    .spacer {
      flex: 1;
    }
    .filtri,
    .comandi {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px;
      margin-bottom: 16px;
    }
    .cantiere {
      width: 300px;
    }
    .avviso {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 10px 14px;
      margin: 0 0 12px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface-container-high);
    }
    .tabella,
    .settimana {
      display: flex;
      flex-direction: column;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface);
      overflow: hidden;
    }
    .scheletro {
      height: 320px;
      background: var(--mat-sys-surface-container);
    }
    .intestazione,
    .riga,
    .totale {
      display: grid;
      grid-template-columns: minmax(0, 2fr) minmax(140px, 1.5fr) 112px 168px minmax(220px, 1fr);
      align-items: center;
      column-gap: 16px;
      padding: 0 20px;
    }
    .intestazione {
      min-height: 44px;
      background: var(--mat-sys-surface-container-low);
      border-bottom: 1px solid var(--mat-sys-outline-variant);
      font: var(--mat-sys-label-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .gruppo {
      padding: 10px 20px 6px;
      font: var(--mat-sys-title-small);
      color: var(--mat-sys-primary);
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .riga {
      min-height: 64px;
      padding-block: 8px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .riga.confermata {
      background: var(--mat-sys-surface-container-low);
    }
    .col-nome,
    .col-operaio {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .col-operaio {
      padding: 6px 10px;
      margin-left: -10px;
      border-radius: var(--mat-sys-corner-small);
    }
    .titolo {
      font: var(--mat-sys-title-small);
    }
    .sotto {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .giallo {
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
    }
    .giallo .sotto {
      color: inherit;
    }
    .attivita {
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
    }
    .num {
      font-variant-numeric: tabular-nums;
    }
    .numero {
      width: 96px;
    }
    .col-cig {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding: 6px 10px;
      margin-left: -10px;
      border-radius: var(--mat-sys-corner-small);
    }
    .motivo {
      width: 148px;
    }
    .manca {
      color: var(--mat-sys-error);
    }
    .col-stato {
      display: flex;
      white-space: nowrap;
      align-items: center;
      gap: 6px;
      font: var(--mat-sys-body-medium);
    }
    .assente {
      color: var(--mat-sys-on-surface-variant);
    }
    .totale {
      min-height: 52px;
      font: var(--mat-sys-title-small);
      background: var(--mat-sys-surface-container-low);
    }
    .legenda {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-top: 12px;
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .campione {
      flex: none;
      width: 16px;
      height: 16px;
      border-radius: var(--mat-sys-corner-extra-small);
    }
    .sett-riga {
      display: grid;
      grid-template-columns: minmax(160px, 2fr) repeat(7, minmax(48px, 1fr)) minmax(64px, 1fr);
      align-items: center;
      column-gap: 6px;
      padding: 6px 16px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .sett-riga .num {
      text-align: center;
    }
    .cella {
      min-height: 40px;
      border: 0;
      border-radius: var(--mat-sys-corner-small);
      background: none;
      color: inherit;
      font: var(--mat-sys-body-large);
      cursor: pointer;
    }
    .cella:hover {
      background: var(--mat-sys-surface-container-high);
    }
    .cella:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
    }
    .cella.confermata {
      font-weight: 700;
    }
    .cella.giallo {
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
    }
    .totale-sett {
      font: var(--mat-sys-title-small);
    }
    .vuoto-sett {
      padding: 20px;
      margin: 0;
      color: var(--mat-sys-on-surface-variant);
    }
    .vuoto {
      text-align: center;
      padding: 40px 16px;
    }
    .vuoto mat-icon {
      font-size: 40px;
      width: 40px;
      height: 40px;
      color: var(--mat-sys-on-surface-variant);
    }
    /* Telefono: ogni persona su due livelli, i campi sotto il nome. */
    @media (max-width: 760px) {
      .intestazione,
      .totale span:empty {
        display: none;
      }
      .riga,
      .totale {
        grid-template-columns: 1fr 1fr;
        row-gap: 8px;
        padding: 10px 14px;
      }
      .col-nome,
      .col-stato {
        grid-column: 1 / -1;
      }
      .col-operaio {
        grid-column: 1 / -1;
        margin-left: 0;
      }
      .cantiere {
        width: 100%;
      }
      .settimana {
        overflow-x: auto;
      }
      .sett-riga {
        min-width: 620px;
      }
    }
  `,
})
export class OreCantierePage implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly service = inject(OreService);
  private readonly cantieriService = inject(CantieriService);
  private readonly profilo = inject(ProfiloService);
  private readonly snack = inject(MatSnackBar);
  private readonly dialog = inject(MatDialog);

  protected readonly modo = signal<Modo>((this.route.snapshot.data['modo'] as Modo) ?? 'personale');
  protected readonly oggi = giornoIso();
  protected readonly giorno = signal(this.oggi);
  protected readonly periodo = signal<'giorno' | 'settimana'>('giorno');
  protected readonly filtro = signal<Filtro>('');
  protected readonly ordine = signal<'persone' | 'squadre'>('persone');
  protected readonly siteId = signal<string | null>(null);
  protected readonly cantieri = signal<Cantiere[]>([]);
  protected readonly vista = signal<VistaOre | null>(null);
  protected readonly caricamento = signal(true);
  protected readonly offline = signal(false);
  protected readonly salvataggio = signal(false);
  /** Persone aggiunte a mano per il giorno (subappalto e cottimo), anche prima di segnare le ore. */
  private readonly aggiunte = signal<string[]>([]);
  protected readonly tipi = ETICHETTE_TIPO;
  protected readonly formato = formatoOre;
  protected readonly nome = nomePersona;
  protected readonly diverse = oreDiverse;
  protected readonly cigDiversa = cigDiversa;
  protected readonly motivo = etichettaMotivo;
  protected readonly motivi = MOTIVI_CIG;
  /** Ore di cassa integrazione scritte senza motivo: restano qui finché il motivo non è scelto. */
  protected readonly bozzeCig = signal<Record<string, number>>({});
  protected readonly effettive = oreEffettive;

  /** Persone del tipo della pagina (la ditta, oppure subappalto e cottimo). */
  private readonly personeDelModo = computed(() =>
    (this.vista()?.people ?? []).filter((p) =>
      this.modo() === 'personale' ? p.kind === 'company' : p.kind !== 'company',
    ),
  );
  private readonly righeDelGiorno = computed(() =>
    (this.vista()?.rows ?? []).filter((r) => r.workDate === this.giorno()),
  );
  protected readonly righe = computed<Riga[]>(() => {
    const ore = new Map(this.righeDelGiorno().map((r) => [r.workerId, r]));
    const aggiunte = new Set(this.aggiunte());
    let elenco = this.personeDelModo()
      .filter(
        (p) => ore.has(p.id) || aggiunte.has(p.id) || (p.active && p.siteId === this.siteId()),
      )
      .map((persona) => ({ persona, ore: ore.get(persona.id) }));
    if (this.filtro() === 'daConfermare') {
      elenco = elenco.filter((r) => r.ore && !r.ore.confirmedAt && oreEffettive(r.ore) != null);
    } else if (this.filtro() === 'diverse') {
      elenco = elenco.filter((r) => r.ore && (oreDiverse(r.ore) || cigDiversa(r.ore)));
    }
    if (this.modo() !== 'personale' || this.ordine() === 'persone') {
      return elenco;
    }
    return this.perSquadre(elenco);
  });
  protected readonly daConfermare = computed(() =>
    this.righe().filter((r) => r.ore && !r.ore.confirmedAt && oreEffettive(r.ore) != null),
  );
  protected readonly totali = computed(() => {
    const righe = this.righe()
      .map((r) => r.ore)
      .filter((r): r is RigaOre => !!r);
    const somma = (f: (r: RigaOre) => number | null) => righe.reduce((t, r) => t + (f(r) ?? 0), 0);
    return {
      operaio: somma((r) => r.workerHours),
      effettive: somma((r) => oreEffettive(r)),
      cig: somma((r) => cigEffettiva(r).ore),
    };
  });
  protected readonly aggiungibili = computed(() => {
    const presenti = new Set(this.righe().map((r) => r.persona.id));
    return this.personeDelModo().filter((p) => p.active && !presenti.has(p.id));
  });
  protected readonly sintesi = computed(() => {
    const c = this.cantieri().find((x) => x.id === this.siteId());
    return c ? `${c.name}` : '';
  });
  protected readonly giorniSettimana = computed(() => {
    const inizio = lunedi(this.giorno());
    const formato = new Intl.DateTimeFormat('it-IT', { weekday: 'short', day: 'numeric' });
    return Array.from({ length: 7 }, (_, i) => {
      const giorno = giornoIso(inizio, i);
      return { giorno, etichetta: formato.format(new Date(`${giorno}T12:00:00`)) };
    });
  });
  protected readonly righeSettimana = computed(() => {
    const righe = this.vista()?.rows ?? [];
    const persone = this.personeDelModo().filter((p) => righe.some((r) => r.workerId === p.id));
    return persone.map((persona) => {
      const celle = this.giorniSettimana().map(({ giorno }) => {
        const r = righe.find((x) => x.workerId === persona.id && x.workDate === giorno);
        const ore = r ? oreEffettive(r) : null;
        return {
          giorno,
          ore: ore == null ? '' : formatoOre(ore),
          valore: ore ?? 0,
          diverse: !!r && oreDiverse(r),
          confermata: !!r?.confirmedAt,
          testo:
            ore == null
              ? 'nessuna ora'
              : `${formatoOre(ore)} ore${r?.confirmedAt ? ', confermate' : ''}`,
        };
      });
      return { persona, celle, totale: celle.reduce((t, c) => t + c.valore, 0) };
    });
  });

  constructor() {
    // Nuovo cantiere, giorno (o settimana) o periodo: si ricarica. Le persone aggiunte valgono per un giorno.
    effect(() => {
      const siteId = this.siteId();
      const periodo = this.periodo();
      const giorno = this.giorno();
      untracked(() => {
        this.aggiunte.set([]);
        if (siteId) {
          void this.carica(siteId, periodo, giorno);
        }
      });
    });
  }

  async ngOnInit(): Promise<void> {
    await this.profilo.load();
    const cantieri = (await this.cantieriService.load()).filter((c) => c.status !== 'closed');
    this.cantieri.set(cantieri);
    if (cantieri.length > 0) {
      this.siteId.set(cantieri[0].id);
    } else {
      this.caricamento.set(false);
    }
  }

  protected numero(evento: Event): number | null {
    const testo = (evento.target as HTMLInputElement).value;
    if (testo === '') {
      return null;
    }
    const n = Math.round(Number(testo) * 4) / 4;
    return Number.isFinite(n) ? Math.min(24, Math.max(0, n)) : null;
  }

  /** Ore di cassa integrazione da mostrare nella cella: in attesa del motivo, del capocantiere o proposte. */
  protected cigDaMostrare(r: Riga): number {
    return this.bozzeCig()[r.persona.id] ?? (r.ore ? (cigEffettiva(r.ore).ore ?? 0) : 0);
  }

  protected async salva(
    r: Riga,
    cambio: Partial<{
      managerHours: number | null;
      cigHours: number | null;
      cigReason: MotivoCig;
      confirmed: boolean;
    }>,
  ): Promise<void> {
    const siteId = this.siteId();
    if (!siteId) {
      return;
    }
    const prima = r.ore;
    const id = r.persona.id;
    // Cassa integrazione vuota = vale la proposta dell'operaio. Scegliendo solo il motivo si tengono le ore già
    // scritte (o quelle proposte); senza motivo le ore restano in attesa, perché il server le rifiuterebbe.
    const cig =
      'cigHours' in cambio
        ? (cambio.cigHours ?? null)
        : (this.bozzeCig()[id] ??
          prima?.cigHours ??
          (cambio.cigReason ? (prima?.workerCigHours ?? null) : null));
    const motivoCig =
      cambio.cigReason ??
      (prima?.cigHours != null ? prima.cigReason : null) ??
      prima?.workerCigReason ??
      null;
    this.bozzeCig.update((b) => {
      const resto = { ...b };
      delete resto[id];
      return resto;
    });
    if (motivoMancante(cig, motivoCig)) {
      this.bozzeCig.update((b) => ({ ...b, [id]: cig! }));
      return;
    }
    const managerHours =
      'managerHours' in cambio ? (cambio.managerHours ?? null) : (prima?.managerHours ?? null);
    if (oltreLaGiornata(managerHours, cig)) {
      this.snack.open('Ore lavorate e cassa integrazione insieme non superano 24', 'OK');
      return;
    }
    const riga = await this.service.salvaCapocantiere(
      r.persona.id,
      prima?.siteId ?? siteId,
      this.giorno(),
      {
        managerHours,
        managerActivity: prima?.managerActivity ?? null,
        cigHours: cig,
        cigReason: cig ? motivoCig : null,
        confirmed: cambio.confirmed ?? !!prima?.confirmedAt,
      },
    );
    this.sostituisci([riga]);
  }

  protected async confermaGiorno(): Promise<void> {
    const righe = this.daConfermare();
    this.salvataggio.set(true);
    try {
      const nuove: RigaOre[] = [];
      for (const r of righe) {
        nuove.push(
          await this.service.salvaCapocantiere(r.persona.id, r.ore!.siteId, this.giorno(), {
            managerHours: r.ore!.managerHours,
            managerActivity: r.ore!.managerActivity,
            cigHours: r.ore!.cigHours,
            cigReason: r.ore!.cigReason,
            confirmed: true,
          }),
        );
      }
      this.sostituisci(nuove);
      this.snack.open(`Confermate le ore di ${nuove.length} persone`, undefined, {
        duration: 3000,
      });
    } finally {
      this.salvataggio.set(false);
    }
  }

  protected async togli(r: Riga): Promise<void> {
    if (!r.ore) {
      return;
    }
    const ok = await openConfirm(this.dialog, {
      title: 'Togliere queste ore?',
      message: `Le ore di ${nomePersona(r.persona)} del giorno non saranno più conteggiate.`,
      confirm: 'Togli',
    });
    if (ok) {
      await this.service.remove(r.ore);
      const id = r.ore.id;
      this.vista.update((v) => (v ? { ...v, rows: v.rows.filter((x) => x.id !== id) } : v));
    }
  }

  protected aggiungi(p: PersonaOre): void {
    this.aggiunte.update((a) => [...a, p.id]);
  }

  protected apriGiorno(giorno: string): void {
    this.giorno.set(giorno);
    this.periodo.set('giorno');
  }

  protected esporta(): void {
    const v = this.vista();
    if (!v) {
      return;
    }
    const ammesse = new Set(this.personeDelModo().map((p) => p.id));
    const righe = v.rows.filter((r) => ammesse.has(r.workerId));
    const blob = new Blob(['﻿' + csvOre(v, righe)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const c = this.cantieri().find((x) => x.id === this.siteId());
    const periodo =
      this.periodo() === 'giorno' ? this.giorno() : `settimana-${lunedi(this.giorno())}`;
    a.href = url;
    a.download = `ore-${c?.code ?? 'cantiere'}-${periodo}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  private sostituisci(nuove: RigaOre[]): void {
    const id = new Set(nuove.map((r) => r.id));
    this.vista.update((v) =>
      v ? { ...v, rows: [...v.rows.filter((r) => !id.has(r.id)), ...nuove] } : v,
    );
  }

  /** Ordine per squadre: ogni caposquadra seguito dalla sua squadra, poi chi non ha squadra. */
  private perSquadre(elenco: Riga[]): Riga[] {
    const persone = new Map((this.vista()?.people ?? []).map((p) => [p.id, p]));
    const chiave = (r: Riga) =>
      r.persona.teamLeader ? r.persona.id : (r.persona.teamLeaderId ?? '');
    const gruppi = new Map<string, Riga[]>();
    for (const r of elenco) {
      gruppi.set(chiave(r), [...(gruppi.get(chiave(r)) ?? []), r]);
    }
    const ordinati = [...gruppi.entries()].sort(([a], [b]) => (a === '' ? 1 : b === '' ? -1 : 0));
    return ordinati.flatMap(([capo, righe]) => {
      const leader = persone.get(capo);
      const titolo =
        capo === '' ? 'Senza squadra' : `Squadra di ${leader ? nomePersona(leader) : '—'}`;
      const conCapoPrima = [...righe].sort(
        (a, b) => Number(b.persona.id === capo) - Number(a.persona.id === capo),
      );
      return conCapoPrima.map((r, i) => (i === 0 ? { ...r, gruppo: titolo } : r));
    });
  }

  private async carica(
    siteId: string,
    periodo: 'giorno' | 'settimana',
    giorno: string,
  ): Promise<void> {
    this.caricamento.set(true);
    try {
      const from = periodo === 'giorno' ? giorno : lunedi(giorno);
      const to = periodo === 'giorno' ? giorno : giornoIso(from, 6);
      const { vista, offline } = await this.service.load({ tipo: 'site', siteId }, from, to);
      this.vista.set(vista);
      this.offline.set(offline);
    } finally {
      this.caricamento.set(false);
    }
  }
}
