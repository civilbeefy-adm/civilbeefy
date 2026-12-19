import { BreakpointObserver } from '@angular/cdk/layout';
import {
  Component,
  ElementRef,
  Injector,
  OnInit,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { SincronizzazioneService } from '../../core/sincronizzazione/sincronizzazione.service';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, NavigationEnd, Router } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatSidenavModule } from '@angular/material/sidenav';
import { filter, firstValueFrom, map, startWith } from 'rxjs';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { AvvisiService } from '../../shared/avvisi';
import {
  CellaElenco,
  ColonnaElenco,
  ElencoComponent,
  FiltroElenco,
} from '../../shared/elenco/elenco.component';
import { DatiImportExcel, ImportaExcelDialog } from '../../shared/importa-excel.dialog';
import { euro } from '../../shared/euro';
import { CantieriService } from '../cantieri/cantieri.service';
import { CALENDARIO_PREDEFINITO, Calendario } from '../gantt/gantt.calendario';
import { GanttService } from '../gantt/gantt.service';
import {
  AttrezzaturaScheda,
  DatiSchedaAttrezzatura,
  EsitoSchedaAttrezzatura,
  Opzione,
} from './attrezzatura-scheda.component';
import { AttrezzaturaDialog } from './attrezzatura.dialog';
import {
  Attrezzatura,
  ETICHETTE_ORIGINE,
  ETICHETTE_STATO_MEZZO,
  Origine,
  Segnalazione,
  categorie,
  corrisponde,
  dataIt,
  dismessa,
  libere,
  maturato,
  scadenze,
  sulCantiere,
  testoScadenza,
} from './attrezzature.model';
import { RigaImportAttrezzatura, esportaParco, righeImport } from './attrezzature.excel';
import { AttrezzatureService, CaricoDaRivedere } from './attrezzature.service';
import { CaricaDialog, DatiDialogoCarica, EsitoDialogoCarica } from './carica.dialog';
import { CantiereCorrenteService } from '../../core/cantiere-corrente/cantiere-corrente.service';

export type Modo = 'parco' | 'inventario' | 'noleggi';

const TITOLI: Record<Modo, string> = {
  parco: 'Parco di proprietà',
  inventario: 'Inventario di cantiere',
  noleggi: 'Noleggi e acquisti',
};

/** Ordine «per gravità» della colonna dello stato: guasti e scadenze superate in cima, dismesse in fondo. */
export function gravita(a: Attrezzatura): number {
  if (dismessa(a)) return 0;
  const s = scadenze(a);
  if (a.condition !== 'ok' || s.some((x) => x.livello === 'scaduta')) return 3;
  return s.length > 0 ? 2 : 1;
}

/**
 * Attrezzature (voce 1.16a), una pagina per tre voci di menu:
 * - «Parco di proprietà»: l'elenco unico dell'impresa, dove si trova ogni cosa e cosa è libero;
 * - «Inventario di cantiere»: cosa c'è sul cantiere scelto (parco caricato, noleggi, acquisti), con «Carica dal parco»;
 * - «Noleggi e acquisti»: per cantiere, con le scadenze dei noleggi e il costo maturato.
 *
 * Le tre viste usano l'elenco unico (`app-elenco`, voce 4.6a). Nel parco il dettaglio si apre nel pannello
 * laterale con la rotta figlia `/attrezzature/parco/:id` (indirizzo da copiare, ↑ ↓ seguono la riga); inventario e
 * noleggi aprono ancora la finestra, finché non passano anche loro al pannello.
 */
@Component({
  selector: 'app-attrezzature',
  host: { '(document:keydown.escape)': 'esc($event)' },
  imports: [
    MatButtonModule,
    MatIconModule,
    MatMenuModule,
    MatSidenavModule,
    AttrezzaturaScheda,
    CellaElenco,
    ElencoComponent,
  ],
  template: `
    <mat-drawer-container
      class="area"
      [hasBackdrop]="stretto()"
      (backdropClick)="chiudiDettaglio()"
    >
      <mat-drawer-content>
        <div class="page largo">
          <div class="page-header">
            <h1>{{ titolo }}</h1>
            <span class="subtitle">{{ sottotitolo() }}</span>
            <span class="spacer"></span>
            @if (modo === 'parco') {
              <button
                mat-stroked-button
                [matMenuTriggerFor]="menuExcel"
                data-testid="equipment-excel"
              >
                <mat-icon>table_view</mat-icon>Excel<mat-icon iconPositionEnd
                  >arrow_drop_down</mat-icon
                >
              </button>
              <mat-menu #menuExcel="matMenu">
                <button mat-menu-item [disabled]="daEsportare().length === 0" (click)="esporta()">
                  <mat-icon>download</mat-icon>
                  <span
                    >Esporta in Excel ({{ daEsportare().length }}
                    {{ daEsportare().length === 1 ? 'attrezzatura' : 'attrezzature' }})</span
                  >
                </button>
                @if (puo('attrezzature-parco:edit')) {
                  <button mat-menu-item (click)="importa()" data-testid="import-equipment">
                    <mat-icon>upload</mat-icon><span>Importa da Excel</span>
                  </button>
                }
              </mat-menu>
            }
            @if (modo === 'parco' && puo('attrezzature-parco:edit')) {
              <button mat-flat-button (click)="nuova('owned')" data-testid="new-equipment">
                <mat-icon>add</mat-icon>Aggiungi al parco
              </button>
            }
            @if (modo === 'inventario' && puo('attrezzature-inventario:edit') && cantiere()) {
              <button mat-flat-button (click)="carica()" data-testid="load-from-fleet">
                <mat-icon>local_shipping</mat-icon>Carica dal parco
              </button>
            }
            @if (modo === 'inventario' && puo('attrezzature-noleggi:edit') && cantiere()) {
              <button mat-stroked-button (click)="nuova('rented')">
                <mat-icon>add</mat-icon>Noleggio o acquisto
              </button>
            }
            @if (modo === 'noleggi' && puo('attrezzature-noleggi:edit')) {
              <button mat-flat-button (click)="nuova('rented')" data-testid="new-rental">
                <mat-icon>add</mat-icon>Noleggio o acquisto
              </button>
            }
          </div>

          @if (offline()) {
            <p class="offline" role="status">
              <mat-icon aria-hidden="true">cloud_off</mat-icon>Sei offline: vedi i dati dell'ultimo
              aggiornamento. Le modifiche partono quando torna la rete.
            </p>
          }

          @if (modo === 'inventario' && daRivedereQui().length) {
            <section class="da-rivedere" role="alert" aria-label="Carichi da rivedere">
              @for (c of daRivedereQui(); track c.entryId) {
                <div class="riga-rivedere">
                  <mat-icon aria-hidden="true">sync_problem</mat-icon>
                  <p>
                    <strong>Da rivedere · {{ nomeMezzo(c.equipmentId) }}</strong>
                    <span
                      >Il carico fatto senza rete non è entrato: {{ c.motivo }}. Un altro cantiere è
                      arrivato prima.</span
                    >
                  </p>
                  <button mat-button (click)="rivedi(c, 'rinuncia')">Rinuncia</button>
                  <button mat-flat-button (click)="rivedi(c, 'riprova')">Riprova</button>
                </div>
              }
            </section>
          }

          @if (modo === 'inventario' && !cantiere()) {
            <section class="vuoto">
              <mat-icon aria-hidden="true">location_on</mat-icon>
              <h2>Scegli un cantiere</h2>
              <p>
                Vedrai le attrezzature di proprietà caricate, i noleggi e gli acquisti del cantiere.
              </p>
            </section>
          } @else if (!caricamento() && base().length === 0) {
            <section class="vuoto">
              <mat-icon aria-hidden="true">{{
                modo === 'noleggi' ? 'receipt_long' : 'construction'
              }}</mat-icon>
              <h2>{{ testoVuoto() }}</h2>
              @if (modo === 'parco' && puo('attrezzature-parco:edit')) {
                <p>
                  Inserisci mezzi e attrezzature dell'impresa: quelle importanti con targa e
                  scadenze, le altre (puntelli, casseri…) a quantità.
                </p>
                <button mat-flat-button (click)="nuova('owned')">
                  <mat-icon>add</mat-icon>Aggiungi la prima attrezzatura
                </button>
              } @else if (modo === 'inventario' && puo('attrezzature-inventario:edit')) {
                <p>Carica qui i mezzi del parco o registra un noleggio per questo cantiere.</p>
                <button mat-flat-button (click)="carica()">
                  <mat-icon>local_shipping</mat-icon>Carica dal parco
                </button>
              } @else if (modo === 'noleggi' && puo('attrezzature-noleggi:edit')) {
                <p>Registra i mezzi presi a noleggio e le attrezzature comprate per un cantiere.</p>
                <button mat-flat-button (click)="nuova('rented')">
                  <mat-icon>add</mat-icon>Registra un noleggio
                </button>
              }
            </section>
          } @else {
            <app-elenco
              [righe]="base()"
              [colonne]="colonne"
              [filtri]="filtri"
              etichettaFiltri="Filtra le attrezzature"
              [cerca]="cerca"
              segnapostoRicerca="Cerca nome, targa, fornitore"
              [descrizione]="descrizione"
              [nomi]="['attrezzatura', 'attrezzature']"
              [etichettaRiga]="nomeRiga"
              [spenta]="dismessa"
              [selezionabile]="modo === 'parco'"
              [caricamento]="caricamento()"
              [attiva]="attivaId()"
              [ridotto]="!!attivaId() && !stretto()"
              (apri)="apri($event.riga, $event.focus)"
            >
              <button mat-button azioniGruppo (click)="esportaSelezionate()">
                <mat-icon>download</mat-icon>Esporta in Excel
              </button>

              <ng-template appCella="nome" [appCellaRighe]="base()" let-a>
                <span class="col-nome">
                  <span
                    class="icona"
                    [class.rented]="a.origin === 'rented'"
                    [class.purchased]="a.origin === 'purchased'"
                    aria-hidden="true"
                  >
                    <mat-icon>{{ icona(a) }}</mat-icon>
                  </span>
                  <span class="testi">
                    <span class="titolo">{{ a.name }}</span>
                    <span class="sotto">{{ dettaglio(a) }}</span>
                  </span>
                </span>
              </ng-template>

              <ng-template appCella="dove" [appCellaRighe]="base()" let-a>
                <span class="col-dove">
                  @switch (modo) {
                    @case ('parco') {
                      @if (a.soldOn) {
                        Venduta il {{ data(a.soldOn) }}
                      } @else {
                        @for (c of suQuestoCantiere(a); track c.id) {
                          <span class="luogo"
                            ><mat-icon aria-hidden="true">location_on</mat-icon
                            >{{ a.detailed ? '' : c.quantity + ' · '
                            }}{{ nomeCantiere(c.siteId) }}</span
                          >
                        }
                        @if (libere(a) > 0) {
                          <span class="libero">
                            <mat-icon aria-hidden="true">event_available</mat-icon>
                            {{ a.detailed ? 'Disponibile' : libere(a) + ' disponibili' }}
                          </span>
                        }
                      }
                    }
                    @case ('inventario') {
                      <span>{{ origini[a.origin] }}</span>
                      @if (a.supplier) {
                        <span class="sotto">{{ a.supplier }}</span>
                      }
                    }
                    @default {
                      <span>{{ nomeCantiere(a.siteId) }}</span>
                      <span class="sotto">{{ periodo(a) }}</span>
                    }
                  }
                </span>
              </ng-template>

              <ng-template appCella="stato" [appCellaRighe]="base()" let-a>
                <span class="col-stato">
                  @if (a.condition !== 'ok') {
                    <span class="chip errore"
                      ><mat-icon aria-hidden="true">build_circle</mat-icon
                      >{{ stati[a.condition] }}</span
                    >
                  }
                  @for (s of scadenzeDi(a).slice(0, 2); track s.cosa) {
                    <span class="chip" [class.errore]="s.livello === 'scaduta'"
                      ><mat-icon aria-hidden="true">event</mat-icon>{{ testoScadenza(s) }}</span
                    >
                  }
                  @if (a.returnedOn) {
                    <span class="sotto">Restituita il {{ data(a.returnedOn) }}</span>
                  } @else if (a.condition === 'ok' && scadenzeDi(a).length === 0) {
                    <span class="ok"
                      ><mat-icon aria-hidden="true">check_circle</mat-icon>In ordine</span
                    >
                  }
                </span>
              </ng-template>

              <ng-template appCella="ultima" [appCellaRighe]="base()" let-a>
                <span class="col-ultima">
                  @if (modo === 'inventario') {
                    @if (a.origin === 'owned') {
                      <span class="num grande">{{ sulCantiere(a, cantiere()) }}</span>
                      @if (puo('attrezzature-inventario:edit')) {
                        <button
                          mat-button
                          (click)="$event.stopPropagation(); carica(a)"
                          [attr.aria-label]="'Cambia quantità o rilascia ' + a.name"
                        >
                          {{ a.detailed ? 'Rilascia' : 'Cambia' }}
                        </button>
                      }
                    } @else {
                      <span class="num grande">{{ a.quantity }}</span>
                    }
                  } @else {
                    <span class="num">{{ importo(a) }}</span>
                    @if (modo === 'noleggi' && maturatoDi(a) !== null) {
                      <span class="sotto">maturato {{ euro(maturatoDi(a)!) }}</span>
                    }
                  }
                </span>
              </ng-template>
            </app-elenco>
          }
        </div>
      </mat-drawer-content>

      <mat-drawer
        #pannello
        class="pannello"
        position="end"
        [mode]="stretto() ? 'over' : 'side'"
        [opened]="!!attivaId()"
        [autoFocus]="false"
        disableClose
        aria-label="Dettaglio dell'attrezzatura"
      >
        @if (datiPannello(); as dati) {
          @for (x of [dati]; track x) {
            <app-attrezzatura-scheda
              pannello
              [dati]="x"
              (esito)="esitoPannello(x.attrezzatura!, $event)"
              (chiudi)="chiudiDettaglio()"
            />
          }
        } @else if (attivaId() && !caricamento()) {
          <section class="vuoto nel-pannello">
            <mat-icon aria-hidden="true">search_off</mat-icon>
            <h2 class="titolo" tabindex="-1">Attrezzatura non trovata</h2>
            <p>
              Non è nel parco o non hai i permessi per vederla. Forse è stata tolta dall'inventario.
            </p>
            <button mat-stroked-button (click)="chiudiDettaglio()">Chiudi</button>
          </section>
        }
      </mat-drawer>
    </mat-drawer-container>
  `,
  styles: `
    /*
     * Il contenitore occupa l'altezza sotto la barra superiore (64 px + 3 di accento, 56 sotto i 600 px): così il
     * pannello resta fermo mentre l'elenco scorre.
     */
    .area {
      height: calc(100dvh - 67px - var(--app-safe-top));
      background: transparent;
    }
    @media (max-width: 599.98px) {
      .area {
        height: calc(100dvh - 59px - var(--app-safe-top));
      }
    }
    .pannello {
      width: min(460px, 100vw);
      background: var(--mat-sys-surface-container-low);
      border-left: 1px solid var(--mat-sys-outline-variant);
    }
    .spacer {
      flex: 1;
    }
    .offline {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 10px 16px;
      margin: 0 0 16px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface-container-high);
      color: var(--mat-sys-on-surface-variant);
    }
    .da-rivedere {
      display: flex;
      flex-direction: column;
      gap: 8px;
      margin: 0 0 16px;
    }
    .riga-rivedere {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 12px;
      padding: 12px 16px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
    .riga-rivedere p {
      flex: 1 1 240px;
      display: flex;
      flex-direction: column;
      margin: 0;
      font: var(--mat-sys-body-medium);
    }
    .riga-rivedere strong {
      font: var(--mat-sys-title-small);
    }
    .col-nome {
      display: flex;
      align-items: center;
      gap: 14px;
      min-width: 0;
      padding: 4px 0;
    }
    .icona {
      display: grid;
      place-items: center;
      flex: 0 0 36px;
      height: 36px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
    }
    .icona mat-icon {
      font-size: 20px;
      width: 20px;
      height: 20px;
    }
    .icona.rented {
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .icona.purchased {
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
    }
    .testi {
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
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .col-dove,
    .col-stato,
    .col-ultima {
      display: flex;
      flex-direction: column;
      gap: 4px;
      min-width: 0;
      padding: 6px 0;
    }
    .col-stato {
      flex-direction: row;
      flex-wrap: wrap;
      align-items: center;
    }
    .col-ultima {
      align-items: flex-end;
      text-align: right;
    }
    .luogo,
    .libero,
    .ok {
      display: inline-flex;
      align-items: flex-start;
      gap: 4px;
    }
    .libero {
      color: var(--mat-sys-primary);
      font-weight: 500;
    }
    .ok {
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-small);
    }
    .luogo mat-icon,
    .libero mat-icon,
    .ok mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
      flex: 0 0 18px;
    }
    .luogo mat-icon {
      color: var(--mat-sys-on-surface-variant);
    }
    .chip {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 10px 2px 6px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-tertiary);
      color: var(--mat-sys-on-tertiary);
      font: var(--mat-sys-label-small);
      white-space: nowrap;
    }
    .chip.errore {
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
    .chip mat-icon {
      font-size: 14px;
      width: 14px;
      height: 14px;
    }
    .num {
      font-variant-numeric: tabular-nums;
    }
    .grande {
      font: var(--mat-sys-title-medium);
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
    .vuoto.nel-pannello {
      border: 0;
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
      margin: 0 0 8px;
      max-width: 48ch;
    }
  `,
})
export class AttrezzaturePage implements OnInit {
  private readonly corrente = inject(CantiereCorrenteService);
  private readonly service = inject(AttrezzatureService);
  private readonly cantieriService = inject(CantieriService);
  private readonly gantt = inject(GanttService);
  private readonly profile = inject(ProfiloService);
  private readonly dialog = inject(MatDialog);
  private readonly avvisi = inject(AvvisiService);
  private readonly sync = inject(SincronizzazioneService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  readonly modo: Modo = (this.route.snapshot.data['modo'] as Modo) ?? 'parco';
  readonly titolo = TITOLI[this.modo];
  readonly euro = euro;
  readonly data = dataIt;
  readonly origini = ETICHETTE_ORIGINE;
  readonly stati = ETICHETTE_STATO_MEZZO;
  readonly libere = libere;
  readonly sulCantiere = sulCantiere;
  readonly dismessa = dismessa;
  readonly testoScadenza = testoScadenza;
  readonly cerca = corrisponde;
  readonly nomeRiga = (a: Attrezzatura) => a.name;
  readonly descrizione = `${TITOLI[this.modo]}: una riga per attrezzatura. Invio apre il dettaglio${
    this.modo === 'parco' ? ', Spazio seleziona' : ''
  }.`;

  readonly caricamento = signal(true);
  readonly offline = signal(false);
  readonly tutte = signal<Attrezzatura[]>([]);
  /** Carichi fatti senza rete e arrivati dopo quelli di un altro cantiere (voce 1.16m). */
  private readonly daRivedere = signal<CaricoDaRivedere[]>([]);
  readonly daRivedereQui = computed(() =>
    this.daRivedere().filter((c) => c.siteId === this.cantiere()),
  );

  readonly segnalazioni = signal<Segnalazione[]>([]);
  readonly cantieri = signal<Opzione[]>([]);
  private readonly calendari = signal<Map<string, Calendario>>(new Map());
  /**
   * Il cantiere dell'intestazione (ADR 0064). Il parco mostra i mezzi di proprietà su questo cantiere e quelli
   * disponibili in magazzino, non quelli che stanno su altri cantieri.
   */
  readonly cantiere = computed(() => this.corrente.id() ?? '');

  /** Sotto i 1200 px il pannello copre l'elenco (con lo sfondo) invece di stringerlo. */
  readonly stretto = toSignal(
    inject(BreakpointObserver)
      .observe('(max-width: 1199.98px)')
      .pipe(map((s) => s.matches)),
    { initialValue: false },
  );

  /** L'attrezzatura aperta nel pannello: viene dall'indirizzo (`/attrezzature/parco/:id`), non da uno stato locale. */
  readonly attivaId = toSignal(
    this.router.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      startWith(null),
      map(() => (this.modo === 'parco' ? this.idDallaRotta() : null)),
    ),
    { initialValue: null },
  );

  private readonly elenco = viewChild<ElencoComponent<Attrezzatura>>(ElencoComponent);
  private readonly scheda = viewChild(AttrezzaturaScheda);

  readonly filtri: FiltroElenco<Attrezzatura>[] = this.creaFiltri();
  readonly colonne: ColonnaElenco<Attrezzatura>[] = this.creaColonne();

  /** Le attrezzature della voce di menu, prima dei filtri. */
  readonly base = computed(() => {
    const lista = this.tutte();
    const sito = this.cantiere();
    switch (this.modo) {
      case 'parco':
        return lista.filter(
          (a) =>
            a.origin === 'owned' &&
            (!sito || !!a.soldOn || libere(a) > 0 || sulCantiere(a, sito) > 0),
        );
      case 'inventario':
        return lista.filter((a) =>
          a.origin === 'owned'
            ? !a.soldOn && sulCantiere(a, sito) > 0
            : a.siteId === sito && !dismessa(a),
        );
      default:
        return lista.filter((a) => a.origin !== 'owned' && (!sito || a.siteId === sito));
    }
  });

  /** Le attrezzature mostrate nel parco (con filtri e ricerca), senza quelle vendute: quelle che finiscono nel file. */
  readonly daEsportare = computed(() =>
    (this.elenco()?.visibili() ?? this.base()).filter((a) => !a.soldOn),
  );

  readonly sottotitolo = computed(() => {
    const tutte = this.filtri[0];
    const n = this.base().filter(tutte.prova).length;
    return n === 1 ? '1 attrezzatura' : `${n} attrezzature`;
  });

  /** I dati della scheda nel pannello; cambiano oggetto a ogni ricarica, così la scheda riparte aggiornata. */
  readonly datiPannello = computed<DatiSchedaAttrezzatura | null>(() => {
    const id = this.attivaId();
    const a = id ? this.tutte().find((x) => x.id === id && x.origin === 'owned') : undefined;
    if (!a) return null;
    return {
      attrezzatura: a,
      origine: a.origin,
      cantiere: null,
      cantieri: this.cantieri(),
      categorie: categorie(this.tutte()),
      puoModificare: this.puoModificare(a),
      segnalazioni: this.segnalazioni().filter((s) => s.equipmentId === a.id),
    };
  });

  puo(permesso: string): boolean {
    return this.profile.hasPermission(permesso);
  }

  private idDallaRotta(): string | null {
    return this.route.snapshot.firstChild?.paramMap.get('id') ?? null;
  }

  private creaFiltri(): FiltroElenco<Attrezzatura>[] {
    const conScadenze = (a: Attrezzatura) => scadenze(a).length > 0;
    switch (this.modo) {
      case 'parco':
        return [
          { chiave: '', etichetta: 'Tutte', prova: (a) => !a.soldOn },
          { chiave: 'libere', etichetta: 'Disponibili', prova: (a) => !a.soldOn && libere(a) > 0 },
          {
            chiave: 'cantieri',
            etichetta: 'Su questo cantiere',
            prova: (a) => sulCantiere(a, this.cantiere() || undefined) > 0,
          },
          { chiave: 'scadenze', etichetta: 'Con scadenze', prova: conScadenze },
          {
            chiave: 'guaste',
            etichetta: 'Guaste',
            prova: (a) => !a.soldOn && a.condition !== 'ok',
          },
          { chiave: 'vendute', etichetta: 'Vendute', prova: (a) => !!a.soldOn },
        ];
      case 'inventario':
        return [
          { chiave: '', etichetta: 'Tutte', prova: () => true },
          { chiave: 'owned', etichetta: 'Di proprietà', prova: (a) => a.origin === 'owned' },
          { chiave: 'rented', etichetta: 'A noleggio', prova: (a) => a.origin === 'rented' },
          { chiave: 'purchased', etichetta: 'Acquistate', prova: (a) => a.origin === 'purchased' },
          { chiave: 'scadenze', etichetta: 'Con scadenze', prova: conScadenze },
        ];
      default:
        return [
          { chiave: '', etichetta: 'In corso', prova: (a) => !dismessa(a) },
          {
            chiave: 'rented',
            etichetta: 'A noleggio',
            prova: (a) => a.origin === 'rented' && !a.returnedOn,
          },
          { chiave: 'purchased', etichetta: 'Acquistate', prova: (a) => a.origin === 'purchased' },
          { chiave: 'scadenze', etichetta: 'In scadenza', prova: conScadenze },
          { chiave: 'resi', etichetta: 'Restituite', prova: (a) => !!a.returnedOn },
        ];
    }
  }

  private creaColonne(): ColonnaElenco<Attrezzatura>[] {
    const nome: ColonnaElenco<Attrezzatura> = {
      chiave: 'nome',
      etichetta: 'Attrezzatura',
      ordina: (a) => a.name,
    };
    const stato: ColonnaElenco<Attrezzatura> = {
      chiave: 'stato',
      etichetta: 'Stato e scadenze',
      ordina: (a) => -gravita(a),
    };
    switch (this.modo) {
      case 'parco':
        return [
          nome,
          {
            chiave: 'dove',
            etichetta: 'Dove si trova',
            secondaria: true,
            ordina: (a) =>
              a.soldOn
                ? '~'
                : this.suQuestoCantiere(a)
                    .map((c) => this.nomeCantiere(c.siteId))
                    .join(', ') || '!',
          },
          stato,
          {
            chiave: 'ultima',
            etichetta: 'Costo orario',
            numerica: true,
            secondaria: true,
            ordina: (a) => (a.costsVisible ? (a.hourlyCost ?? 0) : -1),
          },
        ];
      case 'inventario':
        return [
          nome,
          {
            chiave: 'dove',
            etichetta: 'Provenienza',
            secondaria: true,
            ordina: (a) => ETICHETTE_ORIGINE[a.origin],
          },
          stato,
          {
            chiave: 'ultima',
            etichetta: 'Quantità',
            numerica: true,
            ordina: (a) => (a.origin === 'owned' ? sulCantiere(a, this.cantiere()) : a.quantity),
          },
        ];
      default:
        return [
          nome,
          {
            chiave: 'dove',
            etichetta: 'Cantiere e periodo',
            secondaria: true,
            ordina: (a) => this.nomeCantiere(a.siteId),
          },
          stato,
          {
            chiave: 'ultima',
            etichetta: 'Costo',
            numerica: true,
            secondaria: true,
            ordina: (a) =>
              a.costsVisible
                ? ((a.origin === 'purchased' ? a.purchasePrice : a.rentalRate) ?? 0)
                : -1,
          },
        ];
    }
  }

  async ngOnInit(): Promise<void> {
    try {
      const [attrezzature, cantieri] = await Promise.all([
        this.service.load(),
        this.caricaCantieri(),
        this.caricaSegnalazioni(),
      ]);
      this.tutte.set(attrezzature.attrezzature);
      this.offline.set(attrezzature.offline);
      this.cantieri.set(cantieri);
      if (this.modo === 'noleggi') void this.caricaCalendari(attrezzature.attrezzature);
    } finally {
      this.caricamento.set(false);
    }
  }

  private async caricaCantieri(): Promise<Opzione[]> {
    if (!this.puo('cantieri-elenco:view')) return [];
    try {
      return (await this.cantieriService.load())
        .filter((c) => c.status !== 'closed')
        .map((c) => ({ id: c.id, etichetta: `${c.code ? c.code + ' · ' : ''}${c.name}` }));
    } catch {
      return [];
    }
  }

  private async caricaSegnalazioni(): Promise<void> {
    if (
      !this.puo('attrezzature-segnalazioni:view') &&
      !this.puo('attrezzature-segnalazioni:edit')
    ) {
      return;
    }
    try {
      this.segnalazioni.set((await this.service.segnalazioni()).segnalazioni);
    } catch {
      this.segnalazioni.set([]);
    }
  }

  constructor() {
    // Quando la coda trova un carico respinto, la pagina lo mostra e si ricarica dal server: il mezzo non risulta
    // più sul cantiere, perché lo ha il primo arrivato.
    effect(() => {
      this.sync.conflicts();
      untracked(() => void this.aggiornaDaRivedere());
    });
  }

  nomeMezzo(id: string): string {
    return this.tutte().find((a) => a.id === id)?.name ?? 'Attrezzatura';
  }

  async rivedi(c: CaricoDaRivedere, scelta: 'riprova' | 'rinuncia'): Promise<void> {
    await this.service.rivedi(c, scelta);
    await this.aggiornaDaRivedere();
    await this.ricarica();
    if (scelta === 'rinuncia') {
      this.avvisi.avvisa(`Carico di ${this.nomeMezzo(c.equipmentId)} tolto`);
    } else if (!this.daRivedere().some((x) => x.equipmentId === c.equipmentId)) {
      this.avvisi.avvisa(`${this.nomeMezzo(c.equipmentId)} caricato sul cantiere`);
    }
  }

  private async aggiornaDaRivedere(): Promise<void> {
    const prima = this.daRivedere().length;
    const ora = await this.service.carichiDaRivedere();
    this.daRivedere.set(ora);
    if (ora.length > prima && this.modo === 'inventario') {
      await this.ricarica();
    }
  }

  private async ricarica(): Promise<void> {
    const r = await this.service.load();
    this.tutte.set(r.attrezzature);
    this.offline.set(r.offline);
    if (this.modo === 'noleggi') void this.caricaCalendari(r.attrezzature);
  }

  /** Le quantità del mezzo sul cantiere corrente (le altre non si mostrano: ADR 0064). */
  suQuestoCantiere(a: Attrezzatura): Attrezzatura['assignments'] {
    const sito = this.cantiere();
    return sito ? a.assignments.filter((c) => c.siteId === sito) : a.assignments;
  }

  nomeCantiere(id: string | null): string {
    return this.cantieri().find((c) => c.id === id)?.etichetta ?? 'Cantiere non visibile';
  }

  icona(a: Attrezzatura): string {
    if (a.origin === 'rented') return 'schedule';
    if (a.origin === 'purchased') return 'shopping_cart';
    return a.detailed ? 'agriculture' : 'handyman';
  }

  dettaglio(a: Attrezzatura): string {
    const parti = [a.category, a.serial, a.detailed ? null : `${a.quantity} pz`].filter(Boolean);
    return parti.join(' · ') || ETICHETTE_ORIGINE[a.origin];
  }

  periodo(a: Attrezzatura): string {
    if (a.origin === 'purchased') return `Acquistata il ${dataIt(a.purchaseDate)}`;
    return `Dal ${dataIt(a.rentalFrom)} al ${dataIt(a.rentalTo)}`;
  }

  scadenzeDi(a: Attrezzatura) {
    return scadenze(a);
  }

  testoVuoto(): string {
    if (this.modo === 'parco') return 'Il parco è vuoto';
    if (this.modo === 'inventario') return 'Nessuna attrezzatura su questo cantiere';
    return this.cantiere()
      ? 'Nessun noleggio o acquisto su questo cantiere'
      : 'Nessun noleggio o acquisto';
  }

  importo(a: Attrezzatura): string {
    if (!a.costsVisible) return '';
    if (a.origin === 'owned') return `${euro(a.hourlyCost ?? 0)}/h`;
    if (a.origin === 'purchased') return a.purchasePrice != null ? euro(a.purchasePrice) : '—';
    if (a.rentalRate == null) return '—';
    const per = { day: 'giorno', week: 'settimana', month: 'mese' }[a.rentalRateUnit ?? 'day'];
    return `${euro(a.rentalRate)}/${per}`;
  }

  /** Maturato del noleggio a giorni lavorativi del calendario del suo cantiere (voce 1.16f). */
  maturatoDi(a: Attrezzatura): number | null {
    const cal = (a.siteId && this.calendari().get(a.siteId)) || CALENDARIO_PREDEFINITO;
    return maturato(a, new Date(), cal);
  }

  /** Calendari dei cantieri dei noleggi con la tariffa visibile, per il maturato. */
  private async caricaCalendari(lista: Attrezzatura[]): Promise<void> {
    const siti = [
      ...new Set(
        lista
          .filter((a) => a.origin === 'rented' && a.costsVisible && a.siteId)
          .map((a) => a.siteId as string),
      ),
    ].filter((s) => !this.calendari().has(s));
    if (!siti.length) return;
    const letti = await Promise.all(
      siti.map(async (s) => [s, await this.gantt.loadCalendario(s).catch(() => null)] as const),
    );
    this.calendari.update((m) => {
      const nuova = new Map(m);
      for (const [s, c] of letti) if (c) nuova.set(s, c);
      return nuova;
    });
  }

  private puoModificare(a: Attrezzatura | Origine): boolean {
    const origine = typeof a === 'string' ? a : a.origin;
    return this.puo(origine === 'owned' ? 'attrezzature-parco:edit' : 'attrezzature-noleggi:edit');
  }

  async esporta(): Promise<void> {
    await this.esportaLista(this.daEsportare());
  }

  /** Azione di gruppo: le righe selezionate (le vendute restano fuori, come nell'esportazione di tutto il parco). */
  async esportaSelezionate(): Promise<void> {
    const lista = (this.elenco()?.selezionate() ?? []).filter((a) => !a.soldOn);
    if (!lista.length) {
      this.avvisi.avvisa('Le attrezzature selezionate sono tutte vendute: niente da esportare');
      return;
    }
    await this.esportaLista(lista);
  }

  private async esportaLista(lista: Attrezzatura[]): Promise<void> {
    await esportaParco(
      lista,
      lista.some((a) => a.costsVisible),
      `parco-attrezzature-${new Date().toISOString().slice(0, 10)}.xlsx`,
    );
  }

  /** Import da Excel con anteprima (voce 1.16h): le righe confermate si salvano in outbox come le modifiche a mano. */
  async importa(): Promise<void> {
    const tutte = this.tutte();
    const data: DatiImportExcel<RigaImportAttrezzatura> = {
      titolo: 'Importa il parco da Excel',
      istruzioni: [
        'Serve almeno la colonna Nome; le altre sono quelle del modello (Categoria, Matricola o targa, ' +
          'Marca e modello, Quantità, Con scheda, Costo orario, Stato, Scadenze di revisione, assicurazione e ' +
          'manutenzione, Note).',
        "Un'attrezzatura già nel parco si riconosce dalla matricola o targa (o, senza, dal nome) e viene " +
          "aggiornata, non duplicata. Le celle vuote non cancellano nulla. Vedrai l'anteprima prima di salvare.",
      ],
      leggi: (tabella) => righeImport(tabella, tutte),
      cosa: ['attrezzatura', 'attrezzature'],
      modello: () => esportaParco([], true, 'modello-parco-attrezzature.xlsx'),
      testId: 'import-equipment',
    };
    const ref = this.dialog.open<
      ImportaExcelDialog<RigaImportAttrezzatura>,
      DatiImportExcel<RigaImportAttrezzatura>,
      RigaImportAttrezzatura[]
    >(ImportaExcelDialog, { data, width: '720px', maxWidth: '95vw' });
    const righe = await firstValueFrom(ref.afterClosed());
    if (!righe?.length) return;
    await this.service.importa(righe.map((r) => ({ esistente: r.esistente, dati: r.dati! })));
    const nuove = righe.filter((r) => r.esito === 'nuova').length;
    const aggiornate = righe.length - nuove;
    this.avvisi.avvisa(
      [
        nuove ? `${nuove} ${nuove === 1 ? 'attrezzatura aggiunta' : 'attrezzature aggiunte'}` : '',
        aggiornate
          ? `${aggiornate} ${aggiornate === 1 ? 'attrezzatura aggiornata' : 'attrezzature aggiornate'}`
          : '',
      ]
        .filter(Boolean)
        .join(' · '),
    );
    await this.ricarica();
  }

  nuova(origine: Origine): Promise<void> {
    return this.finestra(undefined, origine);
  }

  /**
   * Apre il dettaglio. Nel parco cambia l'indirizzo e il pannello segue; mentre il pannello è già aperto
   * (frecce, clic su un'altra riga) l'indirizzo si sostituisce, così «Indietro» non ripercorre ogni riga.
   */
  async apri(a: Attrezzatura, focus = false): Promise<void> {
    if (this.modo !== 'parco') {
      await this.finestra(a, a.origin);
      return;
    }
    const giaAperto = !!this.attivaId();
    if (a.id !== this.attivaId() && this.modificheAperte()) return;
    if (a.id !== this.attivaId()) {
      await this.router.navigate([a.id], { relativeTo: this.route, replaceUrl: giaAperto });
    }
    if (focus) {
      afterNextRender(
        () => this.host.nativeElement.querySelector<HTMLElement>('.pannello .titolo')?.focus(),
        { injector: this.injector },
      );
    }
  }

  /** Esc chiude il pannello, ma non quando chiude una finestra, un menu o un avviso (sono nel livello sovrapposto). */
  esc(e: Event): void {
    const t = e.target as HTMLElement | null;
    if (!this.attivaId() || this.dialog.openDialogs.length || t?.closest('.cdk-overlay-container'))
      return;
    void this.chiudiDettaglio();
  }

  /** Chiude il pannello e riporta il focus sulla riga che era aperta. */
  async chiudiDettaglio(): Promise<void> {
    const id = this.attivaId();
    if (!id || this.modificheAperte()) return;
    await this.router.navigate(['.'], { relativeTo: this.route });
    afterNextRender(() => this.elenco()?.focalizzaRiga(id), { injector: this.injector });
  }

  /**
   * Con la scheda in modifica non si cambia riga né si chiude: le modifiche andrebbero perse senza avviso (la finestra
   * modale lo impediva da sé). Si salva o si annulla dal pannello.
   */
  private modificheAperte(): boolean {
    if (!this.scheda()?.inModifica()) return false;
    this.avvisi.avvisa('Prima salva o annulla le modifiche nel dettaglio');
    return true;
  }

  /** Esito della scheda nel pannello del parco. */
  async esitoPannello(a: Attrezzatura, esito: EsitoSchedaAttrezzatura): Promise<void> {
    if (esito.azione === 'elimina') {
      // La scheda è in modifica (il pulsante sta nel modulo): si chiude senza il controllo delle modifiche.
      const id = this.attivaId();
      await this.router.navigate(['.'], { relativeTo: this.route });
      afterNextRender(() => this.elenco()?.focalizzaRiga(id), { injector: this.injector });
    }
    await this.applica(a, esito);
  }

  /** La scheda in finestra: nuove attrezzature, inventario e noleggi. */
  private async finestra(a: Attrezzatura | undefined, origine: Origine): Promise<void> {
    const data: DatiSchedaAttrezzatura = {
      attrezzatura: a,
      origine,
      cantiere: this.modo === 'parco' ? null : this.cantiere() || null,
      cantieri: this.cantieri(),
      categorie: categorie(this.tutte()),
      puoModificare: this.puoModificare(origine),
      segnalazioni: a ? this.segnalazioni().filter((s) => s.equipmentId === a.id) : [],
    };
    const ref = this.dialog.open<
      AttrezzaturaDialog,
      DatiSchedaAttrezzatura,
      EsitoSchedaAttrezzatura
    >(AttrezzaturaDialog, {
      data,
      width: '720px',
      maxWidth: '95vw',
      autoFocus: a ? 'dialog' : 'first-tabbable',
    });
    const esito = await firstValueFrom(ref.afterClosed());
    if (!esito) return;
    await this.applica(a, esito);
  }

  private async applica(
    a: Attrezzatura | undefined,
    esito: EsitoSchedaAttrezzatura,
  ): Promise<void> {
    if (esito.azione === 'elimina' && a) {
      // Niente conferma preventiva: la rimozione si annulla dal messaggio (voce 4.2 della roadmap).
      const rimozione = await this.service.remove(a);
      await this.ricarica();
      await this.avvisi.annullabile(
        `«${a.name}» tolta dall'inventario`,
        () => this.service.annullaRimozione(rimozione),
        "Rimessa nell'inventario",
      );
    } else if (esito.azione === 'salva') {
      if (a) {
        await this.service.save(a, esito.dati);
      } else {
        await this.service.create(esito.dati);
      }
      this.avvisi.avvisa('Salvato');
    }
    await this.ricarica();
  }

  async carica(scelta?: Attrezzatura): Promise<void> {
    const sito = this.cantiere();
    if (!sito) return;
    const data: DatiDialogoCarica = {
      parco: this.tutte().filter((a) => a.origin === 'owned' && !a.soldOn),
      siteId: sito,
      cantiere: this.nomeCantiere(sito),
      scelta,
    };
    const ref = this.dialog.open<CaricaDialog, DatiDialogoCarica, EsitoDialogoCarica>(
      CaricaDialog,
      {
        data,
        width: '520px',
        maxWidth: '95vw',
      },
    );
    const esito = await firstValueFrom(ref.afterClosed());
    if (!esito) return;
    await this.service.carica(esito.attrezzatura, sito, esito.quantita);
    this.avvisi.avvisa(esito.quantita > 0 ? 'Caricata sul cantiere' : 'Rilasciata dal cantiere');
    // La copia locale è già aggiornata; il server conferma (o rifiuta, tra i conflitti) quando c'è rete.
    this.tutte.set((await this.service.load()).attrezzature);
  }
}
