import {
  Component,
  OnInit,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatSelectModule } from '@angular/material/select';
import { MatMenuModule } from '@angular/material/menu';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTableModule } from '@angular/material/table';
import {
  GanttBarClickEvent,
  GanttConfigService,
  GanttDragEvent,
  GanttItem,
  GanttLineClickEvent,
  GanttLinkDragEvent,
  GanttLinkType,
  GanttPrintService,
  GanttTableDragDroppedEvent,
  GanttViewType,
  NgxGanttComponent,
  NgxGanttModule,
} from '@worktile/gantt';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { openConfirm } from '../../shared/dialogo-conferma';
import { Cantiere, CantieriService } from '../cantieri/cantieri.service';
import { BaselineNomeDialog } from './baseline-nome.dialog';
import { BaselineService } from './baseline.service';
import { CalendarioDialog } from './calendario.dialog';
import { AttivitaDialog, DatiDialogoAttivita, EsitoDialogoAttivita } from './attivita.dialog';
import { durataGiorni, giornoInSecondi, secondiInGiorno } from './gantt.date';
import { GANTT_ITALIANO } from './gantt.locale';
import { CALENDARIO_PREDEFINITO, Calendario } from './gantt.calendario';
import {
  Baseline,
  confrontaConBaseline,
  etichettaScostamento,
  fotografia,
  pdfDaJpeg,
  righeWbs,
  rimosseDallaBaseline,
} from './gantt.controllo';
import { htmlImmagine, htmlWbs, nomeFile, scarica, stampaHtml } from './gantt.esporta';
import { conGruppiCalcolati, chiudeUnCiclo, eRaggruppamento, spostaRiga } from './gantt.piano';
import { percorsoCritico, ricalcolaSuccessive } from './gantt.pianificazione';
import {
  Attivita,
  Collegamento,
  DatiAttivita,
  GanttService,
  TipoCollegamento,
  ordineAttivita,
} from './gantt.service';

const VISTE: readonly { valore: GanttViewType; etichetta: string }[] = [
  { valore: GanttViewType.week, etichetta: 'Settimane' },
  { valore: GanttViewType.month, etichetta: 'Mesi' },
  { valore: GanttViewType.quarter, etichetta: 'Trimestri' },
];

const TIPO_LIBRERIA: Record<TipoCollegamento, GanttLinkType> = {
  FS: GanttLinkType.fs,
  SS: GanttLinkType.ss,
  FF: GanttLinkType.ff,
  SF: GanttLinkType.sf,
};

const TIPO_DA_LIBRERIA = new Map<GanttLinkType, TipoCollegamento>([
  [GanttLinkType.fs, 'FS'],
  [GanttLinkType.ss, 'SS'],
  [GanttLinkType.ff, 'FF'],
  [GanttLinkType.sf, 'SF'],
]);

/** Cronoprogramma di un cantiere: Gantt con gerarchia, milestone, collegamenti tipizzati e modifica diretta (voce 1.10b). */
@Component({
  selector: 'app-gantt',
  imports: [
    FormsModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatFormFieldModule,
    MatIconModule,
    MatSelectModule,
    MatMenuModule,
    MatSlideToggleModule,
    MatTableModule,
    NgxGanttModule,
  ],
  // GanttConfigService legge lingua e opzioni alla creazione: va istanziato qui, dopo i provider italiani.
  providers: [...GANTT_ITALIANO, GanttConfigService, GanttPrintService],
  template: `
    <div class="page">
      <div class="page-header">
        <h1>{{ titolo() }}</h1>
        @if (cantiere(); as c) {
          <span class="subtitle"
            >{{ attivita().length }} attività{{ c.code ? ' · ' + c.code : '' }}</span
          >
        }
        <span class="spacer"></span>
        @if (puoModificare() && cantiere() && modo !== 'confronto') {
          <button mat-flat-button (click)="nuova()" data-testid="new-task">
            <mat-icon>add</mat-icon>Nuova attività
          </button>
        }
      </div>

      @if (cantieri().length > 0) {
        <div class="barra">
          <mat-form-field subscriptSizing="dynamic" class="scelta-cantiere">
            <mat-label>Cantiere</mat-label>
            <mat-select
              [ngModel]="cantiereId()"
              (ngModelChange)="scegli($event)"
              data-testid="gantt-site"
            >
              @for (c of cantieri(); track c.id) {
                <mat-option [value]="c.id"
                  >{{ c.code ? c.code + ' · ' : '' }}{{ c.name }}</mat-option
                >
              }
            </mat-select>
          </mat-form-field>
          @if (modo !== 'wbs') {
            <mat-button-toggle-group
              aria-label="Scala del tempo"
              hideSingleSelectionIndicator
              [value]="vista()"
              (change)="vista.set($event.value)"
            >
              @for (v of viste; track v.valore) {
                <mat-button-toggle [value]="v.valore">{{ v.etichetta }}</mat-button-toggle>
              }
            </mat-button-toggle-group>
          }
          @if (modo !== 'wbs') {
            <button mat-button (click)="gantt()?.scrollToToday()" data-testid="gantt-today">
              <mat-icon>today</mat-icon>Oggi
            </button>
          }
          @if (attivita().length > 0) {
            <button
              mat-button
              [matMenuTriggerFor]="esportazione"
              data-testid="gantt-export"
              [disabled]="inEsportazione()"
            >
              <mat-icon>ios_share</mat-icon>Esporta
            </button>
            <mat-menu #esportazione="matMenu">
              @if (modo !== 'wbs') {
                <button mat-menu-item (click)="esporta('png')">
                  <mat-icon>image</mat-icon>Immagine (PNG)
                </button>
                <button mat-menu-item (click)="esporta('pdf')">
                  <mat-icon>picture_as_pdf</mat-icon>PDF
                </button>
              }
              <button mat-menu-item (click)="esporta('stampa')">
                <mat-icon>print</mat-icon>Stampa
              </button>
            </mat-menu>
          }
          @if (modo !== 'wbs') {
            <button mat-button (click)="apriCalendario()" data-testid="gantt-calendar">
              <mat-icon>event_available</mat-icon>Calendario
            </button>
          }
          @if (modo === 'gantt') {
            <mat-slide-toggle
              [checked]="criticoAttivo()"
              (change)="criticoAttivo.set($event.checked)"
              data-testid="gantt-critical"
              >Percorso critico</mat-slide-toggle
            >
          }
          @if (modo === 'gantt' && puoModificare()) {
            <button
              mat-button
              (click)="ricalcola()"
              data-testid="gantt-recalc"
              title="Sposta le attività che iniziano prima di quanto consentano le precedenti"
            >
              <mat-icon>auto_fix_high</mat-icon>Ricalcola
            </button>
            <mat-slide-toggle
              [checked]="autoRicalcolo()"
              (change)="autoRicalcolo.set($event.checked)"
              >Ricalcolo automatico</mat-slide-toggle
            >
          }
          @if (haGruppi() && modo !== 'wbs') {
            <span class="azioni">
              <button mat-button (click)="gantt()?.expandAll()">
                <mat-icon>unfold_more</mat-icon>Espandi tutto
              </button>
              <button mat-button (click)="gantt()?.collapseAll()">
                <mat-icon>unfold_less</mat-icon>Comprimi tutto
              </button>
            </span>
          }
        </div>
      }

      @if (modo === 'confronto' && cantieri().length > 0) {
        <div class="barra" data-testid="gantt-compare-bar">
          <mat-form-field subscriptSizing="dynamic" class="scelta-baseline">
            <mat-label>Baseline</mat-label>
            <mat-select
              [ngModel]="baselineId()"
              (ngModelChange)="baselineId.set($event)"
              data-testid="gantt-baseline"
            >
              @for (b of baselines(); track b.id) {
                <mat-option [value]="b.id">{{ b.name }} · {{ dataIso(b.createdAt) }}</mat-option>
              } @empty {
                <mat-option disabled>Nessuna baseline salvata</mat-option>
              }
            </mat-select>
          </mat-form-field>
          @if (puoModificareBaseline()) {
            <button
              mat-flat-button
              (click)="salvaBaseline()"
              [disabled]="attivita().length === 0"
              data-testid="baseline-new"
            >
              <mat-icon>bookmark_add</mat-icon>Salva baseline
            </button>
            @if (baselineScelta()) {
              <button mat-button (click)="eliminaBaseline()">
                <mat-icon>delete</mat-icon>Elimina baseline
              </button>
            }
          }
          @if (riepilogo(); as r) {
            <span class="riepilogo" role="status">
              {{ r.ritardo }} in ritardo · {{ r.anticipo }} in anticipo · {{ r.linea }} in linea
              @if (r.nuove) {
                · {{ r.nuove }} {{ r.nuove === 1 ? 'nuova' : 'nuove' }}
              }
              @if (r.rimosse) {
                · {{ r.rimosse }} {{ r.rimosse === 1 ? 'rimossa' : 'rimosse' }}
              }
            </span>
          }
        </div>
        @if (!baselineScelta() && !caricamento()) {
          <p class="suggerimento">
            Salva una baseline per fotografare il piano com'è adesso: da quel momento il Gantt
            mostra, sotto ogni barra, le date della fotografia e quanto ci si è spostati.
          </p>
        }
      }

      @if (caricamento()) {
        <div class="scheletro" aria-busy="true" aria-label="Caricamento del Gantt"></div>
      } @else if (cantieri().length === 0) {
        <section class="vuoto">
          <mat-icon aria-hidden="true">construction</mat-icon>
          <h2>Nessun cantiere visibile</h2>
          <p>Il Gantt si costruisce su un cantiere: creane uno dall'elenco dei cantieri.</p>
        </section>
      } @else if (attivita().length === 0) {
        <section class="vuoto">
          <mat-icon aria-hidden="true">timeline</mat-icon>
          <h2>Nessuna attività in questo cantiere</h2>
          @if (puoModificare()) {
            <p>
              Aggiungi la prima attività con inizio e fine: potrai spostarla e allungarla
              trascinando la barra.
            </p>
            <button mat-flat-button (click)="nuova()">
              <mat-icon>add</mat-icon>Aggiungi la prima attività
            </button>
          } @else {
            <p>Le attività del cronoprogramma compariranno qui.</p>
          }
        </section>
      } @else if (modo === 'wbs') {
        <div class="tabella-wbs" data-testid="wbs">
          <table
            mat-table
            [dataSource]="righe()"
            aria-label="Struttura di scomposizione del lavoro"
          >
            <ng-container matColumnDef="codice">
              <th mat-header-cell *matHeaderCellDef>WBS</th>
              <td mat-cell *matCellDef="let r" class="codice">{{ r.codice }}</td>
            </ng-container>
            <ng-container matColumnDef="nome">
              <th mat-header-cell *matHeaderCellDef>Attività</th>
              <td mat-cell *matCellDef="let r">
                <span
                  class="nome"
                  [class.gruppo]="r.eGruppo"
                  [style.padding-left.px]="r.livello * 20"
                >
                  @if (r.attivita.milestone) {
                    <mat-icon aria-hidden="true">flag</mat-icon>
                  }
                  {{ r.attivita.name }}
                </span>
              </td>
            </ng-container>
            <ng-container matColumnDef="inizio">
              <th mat-header-cell *matHeaderCellDef>Inizio</th>
              <td mat-cell *matCellDef="let r">{{ data(r.attivita.startDate) }}</td>
            </ng-container>
            <ng-container matColumnDef="fine">
              <th mat-header-cell *matHeaderCellDef>Fine</th>
              <td mat-cell *matCellDef="let r">{{ data(r.attivita.endDate) }}</td>
            </ng-container>
            <ng-container matColumnDef="giorni">
              <th mat-header-cell *matHeaderCellDef class="num">Giorni lav.</th>
              <td mat-cell *matCellDef="let r" class="num">
                {{ r.attivita.milestone ? '—' : r.giorniLavorativi }}
              </td>
            </ng-container>
            <ng-container matColumnDef="avanzamento">
              <th mat-header-cell *matHeaderCellDef class="num">Avanz.</th>
              <td mat-cell *matCellDef="let r" class="num">
                {{ r.attivita.milestone ? '—' : r.attivita.progress + '%' }}
              </td>
            </ng-container>
            <ng-container matColumnDef="responsabile">
              <th mat-header-cell *matHeaderCellDef>Responsabile</th>
              <td mat-cell *matCellDef="let r">{{ r.attivita.assignee ?? '' }}</td>
            </ng-container>
            <tr mat-header-row *matHeaderRowDef="colonneWbs"></tr>
            <tr
              mat-row
              *matRowDef="let r; columns: colonneWbs"
              (click)="aprila(r.attivita)"
              class="riga-wbs"
            ></tr>
          </table>
        </div>
      } @else {
        <div class="diagramma" data-testid="gantt">
          <ngx-gantt
            #gantt
            [items]="elementi()"
            [viewType]="vista()"
            [draggable]="puoModificare()"
            [linkable]="puoModificare()"
            [baselineItems]="baselineItems()"
            [showTodayLine]="true"
            [showToolbar]="false"
            [linkOptions]="{ showArrow: true, dependencyTypes: tuttiITipi }"
            (dragEnded)="spostata($event)"
            (barClick)="apri($event)"
            (linkDragEnded)="collegata($event)"
            (lineClick)="collegamentoCliccato($event)"
            (expandChange)="espansione()"
          >
            <ngx-gantt-table
              [draggable]="puoModificare()"
              (dragDropped)="riordinata($event)"
              (itemClick)="rigaCliccata($event)"
            >
              <ngx-gantt-column name="Attività" width="250px">
                <ng-template #cell let-item="item">
                  <span class="nome" [class.gruppo]="item.origin.isGruppo">
                    @if (item.origin.attivita.milestone) {
                      <mat-icon aria-hidden="true">flag</mat-icon>
                    }
                    {{ item.title }}
                  </span>
                </ng-template>
              </ngx-gantt-column>
              <ngx-gantt-column name="Inizio" width="104px">
                <ng-template #cell let-item="item">{{
                  data(item.origin.attivita.startDate)
                }}</ng-template>
              </ngx-gantt-column>
              <ngx-gantt-column name="Fine" width="104px">
                <ng-template #cell let-item="item">{{
                  data(item.origin.attivita.endDate)
                }}</ng-template>
              </ngx-gantt-column>
              <ngx-gantt-column name="%" width="84px">
                <ng-template #cell let-item="item">{{
                  item.origin.attivita.milestone ? '—' : item.origin.attivita.progress + '%'
                }}</ng-template>
              </ngx-gantt-column>
              @if (modo === 'confronto' && baselineScelta()) {
                <ngx-gantt-column name="Scost. fine" width="120px">
                  <ng-template #cell let-item="item">
                    @if (scostamenti().get(item.origin.attivita.id); as sc) {
                      <span class="scostamento" [class]="sc.stato">{{
                        sc.stato === 'nuova' ? 'nuova' : etichetta(sc.fine)
                      }}</span>
                    }
                  </ng-template>
                </ngx-gantt-column>
              }
              @if (modo !== 'confronto') {
                <ngx-gantt-column name="" [width]="puoModificare() ? '104px' : '68px'">
                  <ng-template #cell let-item="item">
                    <span class="azioni-riga">
                      <button
                        mat-icon-button
                        class="aggiungi"
                        type="button"
                        [attr.aria-label]="(puoModificare() ? 'Modifica ' : 'Apri ') + item.title"
                        [title]="puoModificare() ? 'Modifica o elimina' : 'Dettagli'"
                        (click)="aprila(item.origin.attivita); $event.stopPropagation()"
                        data-testid="task-edit"
                      >
                        <mat-icon>{{ puoModificare() ? 'edit' : 'visibility' }}</mat-icon>
                      </button>
                      @if (puoModificare() && !item.origin.attivita.milestone) {
                        <button
                          mat-icon-button
                          class="aggiungi"
                          type="button"
                          aria-label="Aggiungi sottoattività"
                          title="Aggiungi sottoattività"
                          (click)="nuova(item.origin.attivita.id); $event.stopPropagation()"
                        >
                          <mat-icon>add</mat-icon>
                        </button>
                      }
                    </span>
                  </ng-template>
                </ngx-gantt-column>
              }
            </ngx-gantt-table>
            <ng-template #bar let-item="item">
              @if (item.origin.attivita.milestone) {
                <span
                  class="rombo"
                  [style.--rombo]="coloreCss(item.origin.attivita)"
                  [attr.aria-label]="'Milestone ' + item.title"
                ></span>
              }
            </ng-template>
          </ngx-gantt>
        </div>
      }
    </div>
  `,
  styles: `
    .barra {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px;
      margin-bottom: 16px;
    }
    .scelta-cantiere {
      flex: 1 1 320px;
      max-width: 480px;
    }
    .diagramma {
      height: min(640px, calc(100vh - 260px));
      min-height: 320px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
      overflow: hidden;
      background: var(--mat-sys-surface);
    }
    .azioni {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
      margin-left: auto;
    }
    .rombo {
      display: block;
      width: 16px;
      height: 16px;
      margin: 3px 0 0 -8px;
      transform: rotate(45deg);
      border-radius: 2px;
      background: var(--rombo, var(--mat-sys-primary));
    }
    .nome {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
    }
    .nome.gruppo {
      font-weight: 600;
    }
    .nome mat-icon {
      flex: none;
      width: 18px;
      height: 18px;
      font-size: 18px;
      color: var(--mat-sys-on-surface-variant);
    }
    .aggiungi {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 32px;
      height: 32px;
      padding: 0;
      line-height: 1;
      vertical-align: middle;
      --mat-icon-button-state-layer-size: 32px;
      --mat-icon-button-icon-size: 20px;
    }
    .azioni-riga {
      display: inline-flex;
      align-items: center;
    }
    .aggiungi mat-icon {
      width: 20px;
      height: 20px;
      font-size: 20px;
      line-height: 20px;
    }
    .scelta-baseline {
      flex: 1 1 260px;
      max-width: 360px;
    }
    .riepilogo,
    .suggerimento {
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-medium);
    }
    .suggerimento {
      margin: 0 0 16px;
      max-width: 640px;
    }
    .scostamento {
      display: inline-block;
      padding: 2px 8px;
      border-radius: var(--mat-sys-corner-small);
      font: var(--mat-sys-label-medium);
      background: var(--mat-sys-surface-container-high);
      color: var(--mat-sys-on-surface-variant);
    }
    .scostamento.in-ritardo {
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
    .scostamento.in-anticipo {
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
    }
    .tabella-wbs {
      overflow: auto;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface);
    }
    .tabella-wbs table {
      width: 100%;
      background: transparent;
    }
    .codice {
      font-variant-numeric: tabular-nums;
      color: var(--mat-sys-on-surface-variant);
      width: 72px;
    }
    .num {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    .riga-wbs {
      cursor: pointer;
    }
    .riga-wbs:hover {
      background: var(--mat-sys-surface-container-low);
    }
    .scheletro {
      height: 320px;
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface-container);
    }
    .vuoto {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 8px;
      max-width: 520px;
      padding: 24px 0;
    }
    .vuoto mat-icon {
      color: var(--mat-sys-on-surface-variant);
    }
    @media (prefers-reduced-motion: no-preference) {
      .scheletro {
        animation: pulsa 1.2s ease-in-out infinite;
      }
    }
    @keyframes pulsa {
      50% {
        opacity: 0.55;
      }
    }
  `,
})
export class GanttPage implements OnInit {
  private readonly service = inject(GanttService);
  private readonly baselineService = inject(BaselineService);
  private readonly stampa = inject(GanttPrintService);
  private readonly cantieriService = inject(CantieriService);
  private readonly profile = inject(ProfiloService);
  private readonly dialog = inject(MatDialog);
  private readonly snack = inject(MatSnackBar);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  protected readonly gantt = viewChild<NgxGanttComponent>('gantt');
  protected readonly viste = VISTE;
  protected readonly tuttiITipi = [
    GanttLinkType.fs,
    GanttLinkType.ss,
    GanttLinkType.ff,
    GanttLinkType.sf,
  ];
  protected readonly vista = signal<GanttViewType>(GanttViewType.month);
  protected readonly caricamento = signal(true);
  protected readonly cantieri = signal<Cantiere[]>([]);
  protected readonly cantiereId = signal<string | null>(null);
  protected readonly attivita = signal<Attivita[]>([]);
  protected readonly calendario = signal<Calendario & { version: number }>({
    ...CALENDARIO_PREDEFINITO,
    version: 0,
  });
  protected readonly criticoAttivo = signal(false);
  /** Vista della pagina: Gantt, confronto con la baseline (voce «Confronto») o WBS (voce «WBS»); la sceglie la rotta. */
  protected readonly modo: 'gantt' | 'confronto' | 'wbs' =
    this.route.snapshot.data['modo'] ?? 'gantt';
  protected readonly colonneWbs = [
    'codice',
    'nome',
    'inizio',
    'fine',
    'giorni',
    'avanzamento',
    'responsabile',
  ];
  protected readonly baselines = signal<Baseline[]>([]);
  protected readonly baselineId = signal<string | null>(null);
  protected readonly inEsportazione = signal(false);
  protected readonly autoRicalcolo = signal(false);
  /** Raggruppamenti chiusi dall'utente (tutti aperti all'inizio). */
  private readonly chiusi = new Set<string>();

  protected readonly cantiere = computed(
    () => this.cantieri().find((c) => c.id === this.cantiereId()) ?? null,
  );
  protected readonly puoModificare = computed(() =>
    this.profile.hasPermission('gantt-diagramma:edit'),
  );
  protected readonly puoModificareBaseline = computed(() =>
    this.profile.hasPermission('gantt-confronto:edit'),
  );
  protected readonly titolo = () =>
    ({ gantt: 'Gantt', confronto: 'Confronto con la baseline', wbs: 'WBS' })[this.modo];
  protected readonly baselineScelta = computed(
    () => this.baselines().find((b) => b.id === this.baselineId()) ?? null,
  );
  /** Baseline da disegnare sotto le barre (solo nel confronto). */
  protected readonly baselineItems = computed(() => {
    const b = this.modo === 'confronto' ? this.baselineScelta() : null;
    return b
      ? b.tasks.map((r) => ({
          id: r.id,
          start: giornoInSecondi(r.startDate),
          end: giornoInSecondi(r.endDate),
        }))
      : [];
  });
  protected readonly scostamenti = computed(() => {
    const b = this.baselineScelta();
    return b ? confrontaConBaseline(this.attivita(), b) : new Map();
  });
  protected readonly riepilogo = computed(() => {
    const b = this.baselineScelta();
    if (!b) {
      return null;
    }
    const stati = [...this.scostamenti().values()].map((x) => x.stato);
    const conta = (stato: string) => stati.filter((x) => x === stato).length;
    return {
      ritardo: conta('in-ritardo'),
      anticipo: conta('in-anticipo'),
      linea: conta('in-linea'),
      nuove: conta('nuova'),
      rimosse: rimosseDallaBaseline(this.attivita(), b).length,
    };
  });
  protected readonly righe = computed(() => righeWbs(this.attivita(), this.calendario()));
  protected readonly haGruppi = computed(() => this.attivita().some((a) => a.parentId));
  /** Attività con le date dei raggruppamenti calcolate dai figli, come le calcola il server. */
  private readonly calcolate = computed(() => conGruppiCalcolati(this.attivita()));
  /** Attività sul percorso critico (vuoto se l'evidenza è spenta). */
  private readonly critiche = computed(() =>
    this.criticoAttivo() ? percorsoCritico(this.attivita(), this.calendario()) : new Set<string>(),
  );

  /** Elementi del diagramma: albero dei raggruppamenti; i collegamenti vanno dalla precedente alla successiva. */
  protected readonly elementi = computed<GanttItem[]>(() => {
    const lista = this.calcolate();
    const successive = new Map<string, { type: GanttLinkType; link: string }[]>();
    for (const a of lista) {
      for (const l of a.links) {
        successive.set(l.id, [
          ...(successive.get(l.id) ?? []),
          { type: TIPO_LIBRERIA[l.type], link: a.id },
        ]);
      }
    }
    const crea = (a: Attivita): GanttItem => {
      const figli = lista.filter((f) => f.parentId === a.id);
      const isGruppo = figli.length > 0;
      const colore = this.coloreCss(a);
      return {
        id: a.id,
        title: a.name,
        start: giornoInSecondi(a.startDate),
        end: giornoInSecondi(a.endDate),
        progress: a.milestone ? 0 : a.progress / 100,
        links: successive.get(a.id) ?? [],
        color: a.milestone ? 'transparent' : colore,
        barStyle: isGruppo ? { height: '10px', marginTop: '6px', opacity: '0.85' } : undefined,
        // Un raggruppamento si sposta spostando i suoi figli.
        draggable: this.puoModificare() && !isGruppo,
        itemDraggable: this.puoModificare() && !isGruppo,
        linkable: this.puoModificare(),
        expandable: isGruppo,
        expanded: !this.chiusi.has(a.id),
        children: figli.map(crea),
        origin: { attivita: a, isGruppo },
      };
    };
    return lista.filter((a) => !a.parentId || !lista.some((p) => p.id === a.parentId)).map(crea);
  });

  constructor() {
    // Il diagramma si apre sulla prima attività (non su un tratto vuoto del calendario) e ci torna cambiando scala.
    effect(() => {
      const g = this.gantt();
      this.vista();
      const prima = untracked(
        () =>
          this.calcolate()
            .map((a) => a.startDate)
            .sort()[0],
      );
      if (g && prima) {
        // Due tentativi: al primo il diagramma può non aver ancora misurato la propria larghezza.
        const vai = () => g.scrollToDate(giornoInSecondi(prima) * 1000);
        setTimeout(vai);
        setTimeout(vai, 400);
      }
    });
  }

  async ngOnInit(): Promise<void> {
    const cantieri = await this.cantieriService.load();
    this.cantieri.set(cantieri);
    const richiesto = this.route.snapshot.queryParamMap.get('cantiere');
    const scelto = cantieri.find((c) => c.id === richiesto) ?? cantieri[0];
    if (scelto) {
      await this.scegli(scelto.id);
    }
    this.caricamento.set(false);
  }

  protected async scegli(id: string): Promise<void> {
    this.cantiereId.set(id);
    this.chiusi.clear();
    void this.router.navigate([], { queryParams: { cantiere: id }, replaceUrl: true });
    const [lista, calendario, baselines] = await Promise.all([
      this.service.load(id),
      this.service.loadCalendario(id),
      this.modo === 'confronto' ? this.baselineService.load(id) : Promise.resolve([] as Baseline[]),
    ]);
    this.calendario.set(calendario);
    this.baselines.set(baselines);
    // Si apre sull'ultima baseline salvata: è il confronto che serve più spesso.
    this.baselineId.set(baselines.length ? baselines[baselines.length - 1].id : null);
    // Una precedente cancellata altrove non compare più: la si toglie, così il salvataggio non la rimanda al server.
    const presenti = new Set(lista.map((a) => a.id));
    this.attivita.set(
      lista.map((a) => ({
        ...a,
        parentId: a.parentId && presenti.has(a.parentId) ? a.parentId : null,
        links: (a.links ?? []).filter((l) => presenti.has(l.id)),
      })),
    );
  }

  protected dataIso(iso: string): string {
    return this.data(iso.slice(0, 10));
  }

  protected etichetta = etichettaScostamento;

  protected aprila(a: Attivita): void {
    void this.modifica({ attivita: a, inizio: a.startDate, fine: a.endDate });
  }

  protected async salvaBaseline(): Promise<void> {
    const id = this.cantiereId();
    if (!id || this.attivita().length === 0) {
      return;
    }
    const oggi = secondiInGiorno(Date.now() / 1000)
      .split('-')
      .reverse()
      .join('/');
    const nome = await new Promise<string | undefined>((risolvi) =>
      this.dialog
        .open<BaselineNomeDialog, unknown, string>(BaselineNomeDialog, {
          data: { attivita: this.attivita().length, proposta: `Baseline del ${oggi}` },
          width: '460px',
          maxWidth: '96vw',
        })
        .afterClosed()
        .subscribe(risolvi),
    );
    if (!nome) {
      return;
    }
    const creata = await this.baselineService.create(id, nome, fotografia(this.attivita()));
    this.baselines.update((l) => [...l, creata]);
    this.baselineId.set(creata.id);
    this.snack.open('Baseline salvata', undefined, { duration: 3000 });
  }

  protected async eliminaBaseline(): Promise<void> {
    const b = this.baselineScelta();
    if (!b) {
      return;
    }
    const ok = await openConfirm(this.dialog, {
      title: 'Eliminare la baseline?',
      message: `«${b.name}» sparirà: le attività restano come sono.`,
      confirm: 'Elimina',
    });
    if (!ok) {
      return;
    }
    await this.baselineService.remove(b);
    const resto = this.baselines().filter((x) => x.id !== b.id);
    this.baselines.set(resto);
    this.baselineId.set(resto.length ? resto[resto.length - 1].id : null);
    this.snack.open('Baseline eliminata', undefined, { duration: 3000 });
  }

  /** Esporta il Gantt come immagine o PDF (catturato dalla pagina, nessun invio al server) o lo stampa. */
  protected async esporta(formato: 'png' | 'pdf' | 'stampa'): Promise<void> {
    const c = this.cantiere();
    const titolo = `${this.titolo()}${c ? ` · ${c.code ? c.code + ' ' : ''}${c.name}` : ''}`;
    const nome = nomeFile(this.titolo(), c?.code ?? '');
    if (this.modo === 'wbs') {
      stampaHtml(htmlWbs(titolo, this.righe()));
      return;
    }
    this.inEsportazione.set(true);
    try {
      this.gantt()?.expandAll();
      const canvas = await this.stampa.html2canvas();
      if (formato === 'png') {
        canvas.toBlob((b) => b && scarica(`${nome}.png`, b), 'image/png');
      } else if (formato === 'pdf') {
        const jpeg = canvas.toDataURL('image/jpeg', 0.92).split(',')[1];
        const byte = Uint8Array.from(atob(jpeg), (ch) => ch.charCodeAt(0));
        scarica(
          `${nome}.pdf`,
          new Blob([pdfDaJpeg(byte, canvas.width, canvas.height) as BlobPart], {
            type: 'application/pdf',
          }),
        );
      } else {
        stampaHtml(htmlImmagine(titolo, canvas.toDataURL('image/png')));
      }
    } catch {
      this.snack.open("Non sono riuscito a preparare l'esportazione", undefined, {
        duration: 4000,
      });
    } finally {
      this.inEsportazione.set(false);
    }
  }

  protected data(giorno: string): string {
    const [a, m, g] = giorno.split('-');
    return `${g}/${m}/${a.slice(2)}`;
  }

  protected durata(a: Attivita): string {
    if (a.milestone) {
      return '—';
    }
    const g = durataGiorni(a.startDate, a.endDate);
    return g === 1 ? '1 giorno' : `${g} giorni`;
  }

  /** Colore della barra dal tema (mai valori fissi); i raggruppamenti sono più scuri. */
  protected coloreCss(a: Attivita): string {
    if (this.critiche().has(a.id)) {
      return 'var(--mat-sys-error)';
    }
    return `var(--mat-sys-${a.color ?? (this.attivita().some((f) => f.parentId === a.id) ? 'on-surface-variant' : 'primary')})`;
  }

  /** Ricorda quali raggruppamenti l'utente ha chiuso, così un aggiornamento dei dati non li riapre. */
  protected espansione(): void {
    const g = this.gantt();
    if (!g) {
      return;
    }
    this.chiusi.clear();
    const visita = (items: { id: string; expanded: boolean; children?: unknown[] }[]) => {
      for (const i of items) {
        if (i.children?.length && !i.expanded) {
          this.chiusi.add(i.id);
        }
        visita((i.children ?? []) as typeof items);
      }
    };
    visita(g.items as unknown as Parameters<typeof visita>[0]);
  }

  protected async nuova(parentId: string | null = null): Promise<void> {
    const oggi = secondiInGiorno(Date.now() / 1000);
    const padre = parentId ? this.attivita().find((a) => a.id === parentId) : undefined;
    const inizio = padre && padre.startDate > oggi ? padre.startDate : oggi;
    await this.modifica({ attivita: undefined, inizio, fine: inizio, parentId });
  }

  /** Clic su una riga della tabella: apre l'attività (modifica, date, note, collegamenti, eliminazione). */
  protected rigaCliccata(evento: { current?: GanttItem }): void {
    const a = (evento.current?.origin as { attivita?: Attivita } | undefined)?.attivita;
    if (a) {
      this.aprila(this.attivita().find((x) => x.id === a.id) ?? a);
    }
  }

  protected apri(evento: GanttBarClickEvent): void {
    const a = ((evento.item as unknown as GanttItem).origin as { attivita?: Attivita } | undefined)
      ?.attivita;
    if (a) {
      void this.modifica({
        attivita: this.attivita().find((x) => x.id === a.id) ?? a,
        inizio: a.startDate,
        fine: a.endDate,
      });
    }
  }

  /** Trascinamento o ridimensionamento della barra: salva le nuove date. */
  protected async spostata(evento: GanttDragEvent): Promise<void> {
    const item = evento.item as unknown as GanttItem;
    const a = (item.origin as { attivita?: Attivita } | undefined)?.attivita;
    if (
      !a ||
      !this.puoModificare() ||
      item.start == null ||
      item.end == null ||
      eRaggruppamento(this.attivita(), a.id)
    ) {
      return;
    }
    const originale = this.attivita().find((x) => x.id === a.id) ?? a;
    const startDate = secondiInGiorno(Number(item.start));
    const endDate = originale.milestone ? startDate : secondiInGiorno(Number(item.end));
    if (startDate === originale.startDate && endDate === originale.endDate) {
      return;
    }
    await this.registra(originale, { ...this.dati(originale), startDate, endDate });
  }

  /** Collegamento creato trascinando da una barra a un'altra: la sorgente diventa precedente della destinazione. */
  protected async collegata(evento: GanttLinkDragEvent): Promise<void> {
    if (!this.puoModificare() || !evento.target || !evento.type) {
      return;
    }
    const sorgente = evento.source.id;
    const destinazione = this.attivita().find((a) => a.id === evento.target!.id);
    if (!destinazione || sorgente === destinazione.id) {
      return;
    }
    if (destinazione.links.some((l) => l.id === sorgente)) {
      this.snack.open('Le due attività sono già collegate', undefined, { duration: 4000 });
      return;
    }
    const nuovo: Collegamento = {
      id: sorgente,
      type: TIPO_DA_LIBRERIA.get(evento.type) ?? 'FS',
      lag: 0,
    };
    if (chiudeUnCiclo(this.attivita(), destinazione.id, [...destinazione.links, nuovo])) {
      this.snack.open('Il collegamento creerebbe un giro chiuso tra le attività', undefined, {
        duration: 5000,
      });
      return;
    }
    await this.registra(
      destinazione,
      { ...this.dati(destinazione), links: [...destinazione.links, nuovo] },
      'Collegamento creato',
    );
  }

  /** Clic su una freccia: rimozione del collegamento, con conferma. */
  protected async collegamentoCliccato(evento: GanttLineClickEvent): Promise<void> {
    if (!this.puoModificare()) {
      return;
    }
    const destinazione = this.attivita().find((a) => a.id === evento.target.id);
    const collegamento = destinazione?.links.find((l) => l.id === evento.source.id);
    if (!destinazione || !collegamento) {
      return;
    }
    const conferma = await openConfirm(this.dialog, {
      title: 'Rimuovere il collegamento?',
      message: `«${destinazione.name}» non dipenderà più da «${evento.source.title}».`,
      confirm: 'Rimuovi',
    });
    if (conferma) {
      await this.registra(
        destinazione,
        {
          ...this.dati(destinazione),
          links: destinazione.links.filter((l) => l.id !== evento.source.id),
        },
        'Collegamento rimosso',
      );
    }
  }

  private dati(a: Attivita): DatiAttivita {
    const { id: _id, siteId: _siteId, version: _version, ...dati } = a;
    return dati;
  }

  private async modifica(base: {
    attivita?: Attivita;
    inizio: string;
    fine: string;
    parentId?: string | null;
  }): Promise<void> {
    const id = this.cantiereId();
    if (!id) {
      return;
    }
    const dati: DatiDialogoAttivita = {
      ...base,
      tutte: this.calcolate(),
      puoModificare: this.puoModificare(),
    };
    const esito: EsitoDialogoAttivita | undefined = await new Promise((risolvi) =>
      this.dialog
        .open(AttivitaDialog, { data: dati, width: '680px', maxWidth: '96vw', maxHeight: '92vh' })
        .afterClosed()
        .subscribe(risolvi),
    );
    if (!esito) {
      return;
    }
    if (esito === 'elimina') {
      await this.elimina(base.attivita!);
    } else if (base.attivita) {
      await this.registra(base.attivita, esito);
    } else {
      const creata = await this.service.create(id, esito);
      this.attivita.update((l) => this.ordina([...l, creata]));
      this.snack.open('Attività aggiunta', undefined, { duration: 3000 });
    }
  }

  private async registra(
    a: Attivita,
    dati: DatiAttivita,
    messaggio = 'Attività salvata',
  ): Promise<void> {
    await this.service.save(a, dati);
    this.attivita.update((l) => this.ordina(l.map((x) => (x.id === a.id ? { ...x, ...dati } : x))));
    const spostate = this.autoRicalcolo() ? await this.applicaRicalcolo() : 0;
    this.snack.open(
      spostate ? `${messaggio} · ${spostate} successive spostate` : messaggio,
      undefined,
      { duration: 3000 },
    );
  }

  /** Sposta le successive che iniziano troppo presto rispetto alle precedenti e salva ogni modifica; restituisce quante. */
  private async applicaRicalcolo(): Promise<number> {
    const cambi = ricalcolaSuccessive(this.attivita(), this.calendario());
    for (const c of cambi) {
      const a = this.attivita().find((x) => x.id === c.id)!;
      await this.service.save(a, { ...this.dati(a), startDate: c.startDate, endDate: c.endDate });
    }
    if (cambi.length) {
      const per = new Map(cambi.map((c) => [c.id, c]));
      this.attivita.update((l) =>
        this.ordina(
          l.map((x) =>
            per.has(x.id)
              ? { ...x, startDate: per.get(x.id)!.startDate, endDate: per.get(x.id)!.endDate }
              : x,
          ),
        ),
      );
    }
    return cambi.length;
  }

  protected async ricalcola(): Promise<void> {
    const n = await this.applicaRicalcolo();
    this.snack.open(
      n
        ? `${n} attività spostate secondo i collegamenti`
        : 'Le attività rispettano già i collegamenti',
      undefined,
      { duration: 3000 },
    );
  }

  protected async apriCalendario(): Promise<void> {
    const id = this.cantiereId();
    if (!id) {
      return;
    }
    const esito = await new Promise<Calendario | undefined>((risolvi) =>
      this.dialog
        .open<CalendarioDialog, unknown, Calendario>(CalendarioDialog, {
          data: { calendario: this.calendario(), puoModificare: this.puoModificare() },
          width: '560px',
          maxWidth: '96vw',
          maxHeight: '92vh',
        })
        .afterClosed()
        .subscribe(risolvi),
    );
    if (!esito) {
      return;
    }
    const versione = this.calendario().version;
    await this.service.saveCalendario(id, esito, versione);
    this.calendario.set({ ...esito, version: versione });
    this.snack.open('Calendario salvato', undefined, { duration: 3000 });
  }

  /** Riordino per trascinamento delle righe della tabella: salva le attività che cambiano posizione o padre. */
  protected async riordinata(evento: GanttTableDragDroppedEvent): Promise<void> {
    if (!this.puoModificare()) {
      return;
    }
    const origine = (i: unknown) =>
      ((i as GanttItem).origin as { attivita?: Attivita } | undefined)?.attivita?.id;
    const sorgente = origine(evento.source);
    const destinazione = origine(evento.target);
    if (!sorgente || !destinazione) {
      return;
    }
    const cambi = spostaRiga(this.attivita(), sorgente, destinazione, evento.dropPosition);
    if (cambi === null) {
      this.snack.open(
        'Spostamento non consentito: controlla milestone, profondità e collegamenti',
        undefined,
        { duration: 4000 },
      );
      return;
    }
    for (const c of cambi) {
      const a = this.attivita().find((x) => x.id === c.id)!;
      await this.service.save(a, { ...this.dati(a), parentId: c.parentId, sortOrder: c.sortOrder });
    }
    const per = new Map(cambi.map((c) => [c.id, c]));
    this.attivita.update((l) =>
      this.ordina(
        l.map((x) =>
          per.has(x.id)
            ? { ...x, parentId: per.get(x.id)!.parentId, sortOrder: per.get(x.id)!.sortOrder }
            : x,
        ),
      ),
    );
  }

  private async elimina(a: Attivita): Promise<void> {
    const sotto = this.attivita().filter((x) => x.parentId === a.id).length;
    const conferma = await openConfirm(this.dialog, {
      title: "Eliminare l'attività?",
      message: sotto
        ? `«${a.name}» e le sue ${sotto} sottoattività sparirebbero dal Gantt.`
        : `«${a.name}» sparirà dal Gantt. I collegamenti che la citavano vengono tolti.`,
      confirm: 'Elimina',
    });
    if (!conferma) {
      return;
    }
    await this.service.remove(a);
    // Come farebbe il server: spariscono anche i discendenti e i collegamenti che citavano le attività eliminate.
    const via = new Set<string>([a.id]);
    let cresciuto = true;
    while (cresciuto) {
      cresciuto = false;
      for (const x of this.attivita()) {
        if (x.parentId && via.has(x.parentId) && !via.has(x.id)) {
          via.add(x.id);
          cresciuto = true;
        }
      }
    }
    for (const id of via) {
      if (id !== a.id) {
        await this.service.remove(this.attivita().find((x) => x.id === id)!);
      }
    }
    this.attivita.update((l) =>
      l
        .filter((x) => !via.has(x.id))
        .map((x) => ({ ...x, links: x.links.filter((c) => !via.has(c.id)) })),
    );
    this.snack.open('Attività eliminata', undefined, { duration: 3000 });
  }

  private ordina(l: Attivita[]): Attivita[] {
    return [...l].sort(ordineAttivita);
  }
}
