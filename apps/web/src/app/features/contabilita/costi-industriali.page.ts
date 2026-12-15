import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { firstValueFrom } from 'rxjs';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { CampoDataComponent } from '../../shared/campo-data.component';
import { openConfirm } from '../../shared/dialogo-conferma';
import { euro } from '../../shared/euro';
import { DdtService, VoceWbs } from '../materiali/materiali.service';
import {
  Categoria,
  CategoriaCosti,
  CostiIndustriali,
  CostoCantiere,
  DatiContratto,
  ETICHETTE_CATEGORIA,
  ICONE_CATEGORIA,
  Periodo,
  RigaCosto,
  csvCostiIndustriali,
  csvModelloCosti,
  dataIt,
  mese,
  nomeMese,
  oggiIso,
} from './contabilita.model';
import { ContabilitaService } from './contabilita.service';
import { CostoDialog, DatiDialogoCosto, EsitoDialogoCosto } from './costo.dialog';
import { DatiContrattoDialog, DatiDialogoContratto } from './dati-contratto.dialog';
import { DatiDialogoImporta, ImportaCostiDialog } from './importa-costi.dialog';

/** Cantiere scelto nelle pagine della Contabilità, ricordato sul dispositivo (scelta tecnica, vedi /privacy). */
export const CHIAVE_CANTIERE_CONTABILITA = 'contabilita.cantiere';

const FONTI: Record<RigaCosto['source'], string> = {
  hours: 'Ore',
  sal: 'SAL',
  ddt: 'DDT',
  rental: 'Noleggio',
  purchase: 'Acquisto',
  fuel: 'Gasolio',
  manual: 'A mano',
};

/**
 * Costi industriali (voce 1.17a): per cantiere e periodo, una sezione per categoria con le voci prese in automatico
 * (ore, SAL confermati, DDT, noleggi e acquisti) e quelle scritte a mano; a lato il riepilogo con spese generali, utile
 * e totale generale. Il calcolo è del server; offline si vede l'ultimo scaricato.
 */
@Component({
  selector: 'app-costi-industriali',
  imports: [
    CampoDataComponent,
    FormsModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatFormFieldModule,
    MatIconModule,
    MatMenuModule,
    MatSelectModule,
    MatTooltipModule,
  ],
  template: `
    <div class="page">
      <div class="page-header">
        <h1>Costi industriali</h1>
        <span class="spacer"></span>
        @if (cantiere() && puo('contabilita-costi:edit')) {
          <button mat-flat-button (click)="nuovo()" data-testid="new-cost">
            <mat-icon>add</mat-icon>Aggiungi un costo
          </button>
        }
        @if (cantiere()) {
          <button mat-stroked-button [matMenuTriggerFor]="altro" data-testid="costs-more">
            <mat-icon>more_horiz</mat-icon>Altro
          </button>
          <mat-menu #altro="matMenu" xPosition="before">
            @if (puo('contabilita-costi:edit')) {
              <button mat-menu-item (click)="datiContratto()" data-testid="contract-data">
                <mat-icon>tune</mat-icon>Dati del contratto
              </button>
            }
            <button mat-menu-item (click)="esporta()" [disabled]="!costi()">
              <mat-icon>download</mat-icon>Esporta in Excel
            </button>
            @if (puo('contabilita-costi:edit')) {
              <button mat-menu-item (click)="scaricaModello()">
                <mat-icon>description</mat-icon>Scarica il modello Excel
              </button>
              <button mat-menu-item (click)="importa()" data-testid="import-costs">
                <mat-icon>upload_file</mat-icon>Carica i costi da Excel
              </button>
            }
          </mat-menu>
        }
      </div>

      <div class="comandi">
        <mat-form-field subscriptSizing="dynamic" class="cantiere">
          <mat-label>Cantiere</mat-label>
          <mat-select
            [ngModel]="cantiere()"
            (ngModelChange)="scegliCantiere($event)"
            data-testid="site-select"
          >
            @for (c of cantieri(); track c.id) {
              <mat-option [value]="c.id">{{ c.code ? c.code + ' · ' : '' }}{{ c.name }}</mat-option>
            }
          </mat-select>
        </mat-form-field>

        <mat-button-toggle-group
          class="modo"
          aria-label="Tipo di periodo"
          hideSingleSelectionIndicator
          [value]="modoPeriodo()"
          (change)="cambiaModo($event.value)"
        >
          <mat-button-toggle value="mese">Mese</mat-button-toggle>
          <mat-button-toggle value="dal" data-testid="period-from">Dal…</mat-button-toggle>
        </mat-button-toggle-group>

        @if (modoPeriodo() === 'mese') {
          <div class="mese" role="group" aria-label="Mese">
            <button mat-icon-button (click)="spostaMese(-1)" aria-label="Mese precedente">
              <mat-icon>chevron_left</mat-icon>
            </button>
            <span class="nome-mese" aria-live="polite">{{ nomeMese(periodo()) }}</span>
            <button mat-icon-button (click)="spostaMese(1)" aria-label="Mese successivo">
              <mat-icon>chevron_right</mat-icon>
            </button>
          </div>
        } @else {
          <div class="dal">
            <app-campo-data
              etichetta="Dal"
              [valore]="periodo().from ?? ''"
              (valoreChange)="impostaDal($event)"
              testid="period-start"
            />
            @if (periodo().from) {
              <button mat-button (click)="impostaDal('')">
                <mat-icon>event_busy</mat-icon>Togli la data di inizio
              </button>
            } @else {
              <span class="tutto">Dall'inizio del cantiere a oggi</span>
            }
          </div>
        }
      </div>

      @if (offline() && costi()) {
        <p class="avviso-rete" role="status">
          <mat-icon aria-hidden="true">cloud_off</mat-icon>Sei offline: questi sono i costi
          calcolati il {{ quando(costi()!.computedAt) }}.
        </p>
      }

      @if (caricamento()) {
        <div class="scheletro" aria-busy="true" aria-label="Calcolo dei costi">
          @for (n of [1, 2, 3, 4, 5]; track n) {
            <div aria-hidden="true"><span></span><span></span></div>
          }
        </div>
      } @else if (!cantiere()) {
        <section class="vuoto">
          <mat-icon aria-hidden="true">location_on</mat-icon>
          <h2>Nessun cantiere da mostrare</h2>
          <p>I costi industriali si vedono per cantiere: non ne hai ancora uno assegnato.</p>
        </section>
      } @else if (!costi()) {
        <section class="vuoto">
          <mat-icon aria-hidden="true">cloud_off</mat-icon>
          <h2>Costi non disponibili senza rete</h2>
          <p>
            Questo periodo non è mai stato aperto su questo dispositivo. Riprova quando torna la
            rete.
          </p>
        </section>
      } @else {
        @let c = costi()!;
        <div class="corpo">
          <div class="principale">
            @if (c.warnings.length) {
              <section class="avvisi" aria-label="Dati mancanti">
                @for (w of c.warnings; track w) {
                  <p><mat-icon aria-hidden="true">warning</mat-icon>{{ w }}</p>
                }
              </section>
            }

            <mat-button-toggle-group
              class="filtro"
              aria-label="Filtra per categoria"
              hideSingleSelectionIndicator
              [value]="filtro()"
              (change)="filtro.set($event.value ?? '')"
            >
              <mat-button-toggle value="">Tutte</mat-button-toggle>
              @for (cat of c.categories; track cat.category) {
                <mat-button-toggle [value]="cat.category">{{
                  etichette[cat.category]
                }}</mat-button-toggle>
              }
            </mat-button-toggle-group>

            @for (cat of visibili(); track cat.category) {
              <section class="categoria" [attr.aria-labelledby]="'cat-' + cat.category">
                <button
                  type="button"
                  class="testata"
                  (click)="apriChiudi(cat.category)"
                  [attr.aria-expanded]="aperta(cat.category)"
                  [attr.aria-controls]="'righe-' + cat.category"
                >
                  <span class="icona" aria-hidden="true"
                    ><mat-icon>{{ icone[cat.category] }}</mat-icon></span
                  >
                  <span class="nome">
                    <span [id]="'cat-' + cat.category" class="titolo">{{
                      etichette[cat.category]
                    }}</span>
                    <span class="sotto">{{ voci(cat) }}</span>
                  </span>
                  <span class="importo grande">{{ euro(cat.total) }}</span>
                  <mat-icon class="freccia" aria-hidden="true">{{
                    aperta(cat.category) ? 'expand_less' : 'expand_more'
                  }}</mat-icon>
                </button>
                @if (aperta(cat.category)) {
                  <div class="righe" [id]="'righe-' + cat.category" role="list">
                    @for (r of cat.rows; track r.source + (r.refId ?? r.label)) {
                      <div class="riga" role="listitem" [class.mano]="r.source === 'manual'">
                        <span class="fonte" [class]="'fonte ' + r.source">{{
                          fonti[r.source]
                        }}</span>
                        <span class="voce">
                          @if (r.source === 'manual' && puo('contabilita-costi:edit')) {
                            <button type="button" class="link" (click)="modifica(r)">
                              {{ r.label }}
                            </button>
                          } @else {
                            <span class="titolo-riga">{{ r.label }}</span>
                          }
                          <span class="sotto">{{ dettaglio(r) }}</span>
                        </span>
                        <span class="importo">{{ euro(r.amount) }}</span>
                      </div>
                    } @empty {
                      <p class="nessuna">Nessun costo in questo periodo.</p>
                    }
                    @if (puo('contabilita-costi:edit')) {
                      <button mat-button class="aggiungi" (click)="nuovo(cat.category)">
                        <mat-icon>add</mat-icon>Aggiungi un costo a mano
                      </button>
                    }
                  </div>
                }
              </section>
            }

            @if (c.notes.length) {
              <section class="note" aria-label="Voci escluse per non contarle due volte">
                @for (n of c.notes; track n) {
                  <p><mat-icon aria-hidden="true">info</mat-icon>{{ n }}</p>
                }
              </section>
            }
          </div>

          <aside class="riepilogo" aria-label="Riepilogo">
            <h2>Riepilogo</h2>
            <p class="periodo-testo">{{ testoPeriodo() }}</p>
            <dl>
              @for (cat of c.categories; track cat.category) {
                <div class="voce-riepilogo">
                  <dt>{{ etichette[cat.category] }}</dt>
                  <dd>{{ euro(cat.total) }}</dd>
                </div>
              }
              <div class="voce-riepilogo totale">
                <dt>Totale costi industriali</dt>
                <dd data-testid="costs-total">{{ euro(c.total) }}</dd>
              </div>
              <div class="voce-riepilogo">
                <dt>
                  Spese generali{{ c.overheadPct !== null ? ' (' + pct(c.overheadPct) + ')' : '' }}
                </dt>
                <dd>{{ euro(c.overhead) }}</dd>
              </div>
              <div class="voce-riepilogo">
                <dt>Utile{{ c.profitPct !== null ? ' (' + pct(c.profitPct) + ')' : '' }}</dt>
                <dd>{{ euro(c.profit) }}</dd>
              </div>
              <div class="voce-riepilogo generale">
                <dt>Totale generale</dt>
                <dd data-testid="grand-total">{{ euro(c.grandTotal) }}</dd>
              </div>
            </dl>
            @if (c.overheadPct === null && c.profitPct === null) {
              <p class="suggerimento">
                Spese generali e utile non sono impostati.
                @if (puo('contabilita-costi:edit')) {
                  <button type="button" class="link" (click)="datiContratto()">
                    Imposta i dati del contratto
                  </button>
                }
              </p>
            }
          </aside>
        </div>
      }
    </div>
  `,
  styles: `
    .spacer {
      flex: 1;
    }
    .comandi {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px 16px;
      margin-bottom: 20px;
    }
    .cantiere {
      width: 340px;
      max-width: 100%;
    }
    .mese {
      display: flex;
      align-items: center;
      gap: 4px;
    }
    .nome-mese {
      min-width: 150px;
      text-align: center;
      font: var(--mat-sys-title-medium);
    }
    .dal {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
    }
    .dal app-campo-data {
      width: 200px;
    }
    .tutto {
      font: var(--mat-sys-body-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .avviso-rete {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 10px 16px;
      margin: 0 0 16px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface-container-high);
      color: var(--mat-sys-on-surface-variant);
    }
    .corpo {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 320px;
      gap: 24px;
      align-items: start;
    }
    .principale {
      display: flex;
      flex-direction: column;
      gap: 12px;
      min-width: 0;
    }
    .avvisi,
    .note {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding: 12px 16px;
      border-radius: var(--mat-sys-corner-medium);
    }
    .avvisi {
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
    .note {
      background: var(--mat-sys-surface-container);
      color: var(--mat-sys-on-surface-variant);
    }
    .avvisi p,
    .note p {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      margin: 0;
      font: var(--mat-sys-body-medium);
    }
    .avvisi mat-icon,
    .note mat-icon {
      flex: 0 0 20px;
      font-size: 20px;
      width: 20px;
      height: 20px;
    }
    .filtro {
      display: flex;
      flex-wrap: wrap;
      width: fit-content;
      max-width: 100%;
    }
    .categoria {
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface);
      overflow: hidden;
    }
    .testata {
      display: grid;
      grid-template-columns: 40px minmax(0, 1fr) auto 24px;
      align-items: center;
      gap: 14px;
      width: 100%;
      padding: 14px 16px 14px 20px;
      border: 0;
      background: none;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
      transition: background-color 150ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    .testata:hover {
      background: var(--mat-sys-surface-container-low);
    }
    .testata:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: -2px;
    }
    .icona {
      display: grid;
      place-items: center;
      width: 40px;
      height: 40px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
    }
    .nome {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }
    .titolo {
      font: var(--mat-sys-title-small);
    }
    .sotto {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .importo {
      font-variant-numeric: tabular-nums;
      text-align: right;
      white-space: nowrap;
    }
    .grande {
      font: var(--mat-sys-title-medium);
      font-variant-numeric: tabular-nums;
    }
    .freccia {
      color: var(--mat-sys-on-surface-variant);
    }
    .righe {
      border-top: 1px solid var(--mat-sys-outline-variant);
      background: var(--mat-sys-surface-container-lowest);
    }
    .riga {
      display: grid;
      grid-template-columns: 84px minmax(0, 1fr) auto;
      align-items: center;
      gap: 14px;
      padding: 10px 20px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .fonte {
      justify-self: start;
      padding: 2px 8px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-surface-container-high);
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-label-small);
    }
    .fonte.manual {
      background: var(--mat-sys-tertiary);
      color: var(--mat-sys-on-tertiary);
    }
    .fonte.sal {
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .voce {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }
    .titolo-riga,
    .link {
      font: var(--mat-sys-body-medium);
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .link {
      padding: 0;
      border: 0;
      background: none;
      color: var(--mat-sys-primary);
      text-align: left;
      text-decoration: underline;
      text-underline-offset: 3px;
      cursor: pointer;
    }
    .link:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 2px;
    }
    .nessuna {
      margin: 0;
      padding: 14px 20px;
      color: var(--mat-sys-on-surface-variant);
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .aggiungi {
      margin: 6px 8px;
    }
    .riepilogo {
      position: sticky;
      top: 16px;
      padding: 20px;
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface-container);
    }
    .riepilogo h2 {
      margin: 0;
      font: var(--mat-sys-title-medium);
    }
    .periodo-testo {
      margin: 2px 0 16px;
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    dl {
      margin: 0;
    }
    .voce-riepilogo {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      padding: 6px 0;
      font: var(--mat-sys-body-medium);
    }
    .voce-riepilogo dt {
      color: var(--mat-sys-on-surface-variant);
    }
    .voce-riepilogo dd {
      margin: 0;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .voce-riepilogo.totale {
      margin-top: 8px;
      padding-top: 12px;
      border-top: 1px solid var(--mat-sys-outline-variant);
      font: var(--mat-sys-title-small);
    }
    .voce-riepilogo.totale dt,
    .voce-riepilogo.generale dt {
      color: var(--mat-sys-on-surface);
    }
    .voce-riepilogo.generale {
      margin-top: 12px;
      padding: 12px 14px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-primary);
      color: var(--mat-sys-on-primary);
      font: var(--mat-sys-title-medium);
    }
    .voce-riepilogo.generale dt {
      color: inherit;
    }
    .suggerimento {
      margin: 16px 0 0;
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .scheletro {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .scheletro div {
      display: flex;
      justify-content: space-between;
      padding: 22px 20px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
    }
    .scheletro span {
      width: 30%;
      height: 14px;
      border-radius: var(--mat-sys-corner-small);
      background: linear-gradient(
        90deg,
        var(--mat-sys-surface-container) 25%,
        var(--mat-sys-surface-container-high) 50%,
        var(--mat-sys-surface-container) 75%
      );
      background-size: 200% 100%;
      animation: luccica 1.4s linear infinite;
    }
    .scheletro span + span {
      width: 15%;
    }
    @keyframes luccica {
      to {
        background-position: -200% 0;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .scheletro span {
        animation: none;
      }
      .testata {
        transition: none;
      }
    }
    .vuoto {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
      padding: 64px 24px;
      text-align: center;
      border: 1px dashed var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
      color: var(--mat-sys-on-surface-variant);
    }
    .vuoto mat-icon {
      font-size: 40px;
      width: 40px;
      height: 40px;
      color: var(--mat-sys-primary);
    }
    .vuoto h2 {
      margin: 0;
      font: var(--mat-sys-title-medium);
      color: var(--mat-sys-on-surface);
    }
    .vuoto p {
      margin: 0;
      max-width: 48ch;
    }
    @media (max-width: 1000px) {
      .corpo {
        grid-template-columns: 1fr;
      }
      .riepilogo {
        position: static;
        order: -1;
      }
    }
    @media (max-width: 599px) {
      .cantiere {
        width: 100%;
      }
      .filtro {
        flex-wrap: nowrap;
        overflow-x: auto;
        scrollbar-width: none;
      }
      .filtro mat-button-toggle {
        flex: 0 0 auto;
      }
      .riga {
        grid-template-columns: minmax(0, 1fr) auto;
        padding: 10px 16px;
      }
      .fonte {
        grid-column: 1 / -1;
      }
      .testata {
        grid-template-columns: 36px minmax(0, 1fr) auto;
        padding: 12px 14px;
      }
      .freccia {
        display: none;
      }
      .riepilogo dl .voce-riepilogo:not(.totale):not(.generale):nth-child(-n + 5) {
        display: none;
      }
    }
  `,
})
export class CostiIndustrialiPage implements OnInit {
  private readonly service = inject(ContabilitaService);
  private readonly materiali = inject(DdtService);
  private readonly profile = inject(ProfiloService);
  private readonly dialog = inject(MatDialog);
  private readonly snack = inject(MatSnackBar);

  protected readonly euro = euro;
  protected readonly etichette = ETICHETTE_CATEGORIA;
  protected readonly icone = ICONE_CATEGORIA;
  protected readonly fonti = FONTI;
  protected readonly nomeMese = nomeMese;

  protected readonly caricamento = signal(true);
  protected readonly offline = signal(false);
  protected readonly cantieri = signal<DatiContratto[]>([]);
  protected readonly cantiere = signal('');
  protected readonly modoPeriodo = signal<'mese' | 'dal'>('mese');
  protected readonly periodo = signal<Periodo>(mese(oggiIso()));
  protected readonly costi = signal<CostiIndustriali | null>(null);
  protected readonly manuali = signal<CostoCantiere[]>([]);
  protected readonly filtro = signal<Categoria | ''>('');
  private readonly chiuse = signal<Set<Categoria>>(new Set());
  private wbs: VoceWbs[] = [];

  protected readonly visibili = computed(() => {
    const c = this.costi();
    if (!c) return [];
    const f = this.filtro();
    return c.categories.filter((cat) => !f || cat.category === f);
  });

  protected readonly testoPeriodo = computed(() => {
    const p = this.periodo();
    if (this.modoPeriodo() === 'mese') return nomeMese(p);
    return p.from ? `Dal ${dataIt(p.from)} a oggi` : "Dall'inizio del cantiere a oggi";
  });

  protected puo(permesso: string): boolean {
    return this.profile.hasPermission(permesso);
  }

  async ngOnInit(): Promise<void> {
    const cantieri = (await this.service.datiContratto()).filter((c) => c.status !== 'closed');
    this.cantieri.set(cantieri);
    const ricordato = localStorage.getItem(CHIAVE_CANTIERE_CONTABILITA);
    this.cantiere.set((cantieri.find((c) => c.id === ricordato) ?? cantieri[0])?.id ?? '');
    await this.ricarica();
  }

  protected async scegliCantiere(id: string): Promise<void> {
    this.cantiere.set(id);
    localStorage.setItem(CHIAVE_CANTIERE_CONTABILITA, id);
    this.wbs = [];
    await this.ricarica();
  }

  protected async cambiaModo(modo: 'mese' | 'dal'): Promise<void> {
    this.modoPeriodo.set(modo);
    const corrente = this.periodo();
    this.periodo.set(
      modo === 'mese' ? mese(corrente.from ?? oggiIso()) : { from: corrente.from, to: null },
    );
    await this.ricarica();
  }

  protected async spostaMese(delta: number): Promise<void> {
    this.periodo.set(mese(this.periodo().from ?? oggiIso(), delta));
    await this.ricarica();
  }

  protected async impostaDal(data: string): Promise<void> {
    this.periodo.set({ from: data || null, to: null });
    await this.ricarica();
  }

  private async ricarica(): Promise<void> {
    const sito = this.cantiere();
    if (!sito) {
      this.caricamento.set(false);
      return;
    }
    this.caricamento.set(true);
    try {
      const [r, manuali] = await Promise.all([
        this.service.costiIndustriali(sito, this.periodo()),
        this.puo('contabilita-costi:edit') ? this.service.costi(sito) : Promise.resolve([]),
      ]);
      this.costi.set(r.costi);
      this.offline.set(r.offline);
      this.manuali.set(manuali);
    } finally {
      this.caricamento.set(false);
    }
  }

  protected aperta(c: Categoria): boolean {
    return !this.chiuse().has(c);
  }

  protected apriChiudi(c: Categoria): void {
    const s = new Set(this.chiuse());
    if (s.has(c)) s.delete(c);
    else s.add(c);
    this.chiuse.set(s);
  }

  protected voci(cat: CategoriaCosti): string {
    const n = cat.rows.length;
    return n === 0 ? 'Nessuna voce' : n === 1 ? '1 voce' : `${n} voci`;
  }

  protected dettaglio(r: RigaCosto): string {
    if (r.source === 'hours') return `${numero(r.quantity)} h × ${euro(r.unitCost ?? 0)}/h`;
    if (r.source === 'ddt')
      return `${numero(r.quantity)} ${r.unit ?? ''} × ${euro(r.unitCost ?? 0)} (media)`;
    if (r.source === 'rental') {
      return `${numero(r.quantity)} ${r.quantity === 1 ? 'giorno' : 'giorni'} × ${euro(r.unitCost ?? 0)} dal ${dataIt(r.date)}`;
    }
    if (r.source === 'purchase') return r.date ? `Acquistata il ${dataIt(r.date)}` : 'Acquisto';
    if (r.source === 'fuel') {
      return `${numero(r.quantity)} l × ${euro(r.unitCost ?? 0)}/l, caricato il ${dataIt(r.date)}`;
    }
    if (r.source === 'sal') return `SAL confermato del ${dataIt(r.date)}`;
    return dataIt(r.date);
  }

  protected pct(v: number): string {
    return `${String(v).replace('.', ',')} %`;
  }

  protected quando(iso: string): string {
    return new Date(iso).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' });
  }

  private nomeCantiere(): string {
    const c = this.cantieri().find((x) => x.id === this.cantiere());
    return c ? `${c.code ? c.code + ' · ' : ''}${c.name}` : '';
  }

  private async vociWbs(): Promise<VoceWbs[]> {
    if (!this.wbs.length && this.cantiere()) {
      try {
        this.wbs = await this.materiali.wbs(this.cantiere());
      } catch {
        this.wbs = [];
      }
    }
    return this.wbs;
  }

  protected async nuovo(categoria?: Categoria): Promise<void> {
    await this.scheda(undefined, categoria);
  }

  protected async modifica(r: RigaCosto): Promise<void> {
    const costo = this.manuali().find((c) => c.id === r.refId);
    if (costo) await this.scheda(costo);
  }

  private async scheda(costo?: CostoCantiere, categoria?: Categoria): Promise<void> {
    const data: DatiDialogoCosto = {
      costo,
      categoria,
      siteId: this.cantiere(),
      cantiere: this.nomeCantiere(),
      wbs: await this.vociWbs(),
    };
    const ref = this.dialog.open<CostoDialog, DatiDialogoCosto, EsitoDialogoCosto>(CostoDialog, {
      data,
      width: '600px',
      maxWidth: '95vw',
    });
    const esito = await firstValueFrom(ref.afterClosed());
    if (!esito) return;
    if (esito.azione === 'elimina' && costo) {
      const ok = await openConfirm(this.dialog, {
        title: 'Eliminare il costo?',
        message: `«${costo.description}» non conterà più nei costi del cantiere.`,
        confirm: 'Elimina',
      });
      if (!ok) return;
      await this.service.eliminaCosto(costo);
      this.snack.open('Costo eliminato', undefined, { duration: 3000 });
    } else if (esito.azione === 'salva') {
      if (costo) await this.service.salvaCosto(costo, esito.dati);
      else await this.service.creaCosto(esito.dati);
      this.snack.open('Costo salvato', undefined, { duration: 3000 });
    }
    await this.dopoScrittura();
  }

  /** Il calcolo è del server: si ricalcola quando la coda è partita (offline resta l'ultimo calcolo). */
  private async dopoScrittura(): Promise<void> {
    await new Promise((r) => setTimeout(r, 300));
    await this.ricarica();
  }

  protected async datiContratto(): Promise<void> {
    const dati = this.cantieri().find((c) => c.id === this.cantiere());
    if (!dati) return;
    const ref = this.dialog.open<DatiContrattoDialog, DatiDialogoContratto, DatiContratto>(
      DatiContrattoDialog,
      {
        data: { dati, cantiere: this.nomeCantiere() },
        width: '460px',
        maxWidth: '95vw',
      },
    );
    const esito = await firstValueFrom(ref.afterClosed());
    if (!esito) return;
    await this.service.salvaDatiContratto(esito);
    this.cantieri.set(this.cantieri().map((c) => (c.id === esito.id ? esito : c)));
    this.snack.open('Dati del contratto salvati', undefined, { duration: 3000 });
    await this.dopoScrittura();
  }

  protected esporta(): void {
    const c = this.costi();
    if (!c) return;
    const nome = this.cantieri().find((x) => x.id === this.cantiere())?.code ?? 'cantiere';
    scarica(csvCostiIndustriali(c, this.nomeCantiere()), `costi-industriali-${nome}.csv`);
  }

  protected scaricaModello(): void {
    scarica(csvModelloCosti(), 'modello-costi.csv');
  }

  protected async importa(): Promise<void> {
    const ref = this.dialog.open<
      ImportaCostiDialog,
      DatiDialogoImporta,
      import('./contabilita.model').DatiCosto[]
    >(ImportaCostiDialog, {
      data: { siteId: this.cantiere(), cantiere: this.nomeCantiere() },
      width: '640px',
      maxWidth: '95vw',
    });
    const righe = await firstValueFrom(ref.afterClosed());
    if (!righe?.length) return;
    const n = await this.service.importaCosti(righe);
    this.snack.open(n === 1 ? '1 costo aggiunto' : `${n} costi aggiunti`, undefined, {
      duration: 3000,
    });
    await this.dopoScrittura();
  }
}

function numero(v: number | null): string {
  return v == null ? '—' : v.toLocaleString('it-IT', { maximumFractionDigits: 2 });
}

function scarica(contenuto: string, nome: string): void {
  const url = URL.createObjectURL(new Blob([contenuto], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  a.click();
  URL.revokeObjectURL(url);
}
