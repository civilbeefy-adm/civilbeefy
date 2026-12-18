import { BreakpointObserver } from '@angular/cdk/layout';
import {
  Component,
  ElementRef,
  Injector,
  OnInit,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, NavigationEnd, Router } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatSidenavModule } from '@angular/material/sidenav';
import { filter, firstValueFrom, map, startWith } from 'rxjs';
import { CantiereCorrenteService } from '../../core/cantiere-corrente/cantiere-corrente.service';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { AvvisiService } from '../../shared/avvisi';
import { openConfirm } from '../../shared/dialogo-conferma';
import {
  CellaElenco,
  ColonnaElenco,
  ElencoComponent,
  FiltroElenco,
} from '../../shared/elenco/elenco.component';
import { euro } from '../../shared/euro';
import { DatiImportExcel, ImportaExcelDialog } from '../../shared/importa-excel.dialog';
import { UtentiService } from '../utenti/utenti.service';
import { CantieriService } from '../cantieri/cantieri.service';
import {
  DatiSchedaPersona,
  EsitoSchedaPersona,
  Opzione,
  PersonaScheda,
} from './persona-scheda.component';
import { PersonaDialog } from './persona.dialog';
import {
  ContestoImport,
  RigaImportPersona,
  esportaPersonale,
  righeImport,
} from './personale.excel';
import {
  Gruppo,
  corrisponde,
  nelGruppo,
  statoImpegno,
  testoImpegno,
  testoSquadra,
} from './personale.filtri';
import { Persona, PersonaleService, nomeCompleto, oggiIso } from './personale.service';

const GRUPPI: readonly { chiave: Gruppo; etichetta: string }[] = [
  { chiave: '', etichetta: 'Tutti' },
  { chiave: 'company', etichetta: 'Ditta' },
  { chiave: 'subcontract', etichetta: 'Subappalto' },
  { chiave: 'piecework', etichetta: 'Cottimo' },
  { chiave: 'impegnati', etichetta: 'Impegnati' },
  { chiave: 'disponibili', etichetta: 'Disponibili' },
  { chiave: 'inattivi', etichetta: 'Non attivi' },
];

/** Iniziali per il riquadro accanto al nome: cognome e nome, come l'elenco li mostra. */
export function iniziali(p: Pick<Persona, 'firstName' | 'lastName'>): string {
  return ((p.lastName.trim()[0] ?? '') + (p.firstName.trim()[0] ?? '')).toLocaleUpperCase('it');
}

/**
 * Elenco personale (voce 1.12a): filtri e ricerca, scheda in sola lettura con «Modifica», «Aggiungi persona»,
 * «Impegna su questo cantiere» e «Rilascia» sulle persone selezionate, export e import in Excel (1.12i). L'elenco è
 * tutto il personale dell'azienda, qualunque sia il cantiere corrente: questo serve solo a «Impegna su questo
 * cantiere» (1.12x).
 *
 * Dalla voce 4.6b usa l'elenco unico (`app-elenco`, ADR 0068) e la scheda si apre nel pannello laterale con la rotta
 * figlia `/maestranze/elenco/:id` (indirizzo da copiare, ↑ ↓ seguono la riga); la finestra resta solo per
 * «Aggiungi persona». La paginazione della 1.12y non c'è più: l'elenco scorre.
 */
@Component({
  selector: 'app-personale',
  host: { '(document:keydown.escape)': 'esc($event)' },
  imports: [
    MatButtonModule,
    MatIconModule,
    MatMenuModule,
    MatSidenavModule,
    CellaElenco,
    ElencoComponent,
    PersonaScheda,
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
            <h1>Elenco personale</h1>
            <span class="subtitle">{{ sottotitolo() }}</span>
            <span class="spacer"></span>
            <button mat-stroked-button [matMenuTriggerFor]="menuExcel" data-testid="workers-excel">
              <mat-icon>table_view</mat-icon>Excel<mat-icon iconPositionEnd
                >arrow_drop_down</mat-icon
              >
            </button>
            <mat-menu #menuExcel="matMenu">
              <button mat-menu-item [disabled]="daEsportare().length === 0" (click)="esporta()">
                <mat-icon>download</mat-icon>
                <span
                  >Esporta in Excel ({{ daEsportare().length }}
                  {{ daEsportare().length === 1 ? 'persona' : 'persone' }})</span
                >
              </button>
              @if (puoModificare()) {
                <button mat-menu-item (click)="importa()" data-testid="import-workers">
                  <mat-icon>upload</mat-icon><span>Importa da Excel</span>
                </button>
              }
            </mat-menu>
            @if (puoModificare()) {
              <button mat-flat-button (click)="nuova()" data-testid="new-worker">
                <mat-icon>person_add</mat-icon>Aggiungi persona
              </button>
            }
          </div>

          @if (!caricamento() && persone().length === 0) {
            <section class="vuoto">
              <mat-icon aria-hidden="true">engineering</mat-icon>
              <h2>Nessuna persona in elenco</h2>
              @if (puoModificare()) {
                <p>
                  Aggiungi operai, capisquadra e personale dei subappaltatori: serviranno per
                  segnare le ore in cantiere.
                </p>
                <button mat-flat-button (click)="nuova()">
                  <mat-icon>person_add</mat-icon>Aggiungi la prima persona
                </button>
              } @else {
                <p>Il personale inserito dall'ufficio comparirà qui.</p>
              }
            </section>
          } @else {
            <app-elenco
              [righe]="persone()"
              [colonne]="colonne"
              [filtri]="filtri"
              etichettaFiltri="Filtra il personale"
              [cerca]="cerca"
              segnapostoRicerca="Cerca nome, qualifica o ditta"
              descrizione="Elenco personale: una riga per persona. Invio apre la scheda, Spazio seleziona."
              [nomi]="['persona', 'persone']"
              [etichettaRiga]="nome"
              [spenta]="nonAttiva"
              [selezionabile]="puoModificare()"
              [caricamento]="caricamento()"
              [attiva]="attivaId()"
              [ridotto]="!!attivaId() && !stretto()"
              (apri)="apri($event.riga, $event.focus)"
            >
              <button
                mat-button
                azioniGruppo
                [disabled]="!cantiere() || impegnabili().length === 0"
                (click)="impegna(cantiere())"
              >
                <mat-icon>construction</mat-icon>Impegna su questo cantiere
              </button>
              <button
                mat-button
                azioniGruppo
                [disabled]="rilasciabili().length === 0"
                (click)="impegna(null)"
              >
                <mat-icon>logout</mat-icon>Rilascia
              </button>
              <button mat-button azioniGruppo (click)="esportaSelezionate()">
                <mat-icon>download</mat-icon>Esporta in Excel
              </button>

              <ng-template appCella="nome" [appCellaRighe]="persone()" let-p>
                <span class="col-nome">
                  <span class="iniziali" [class.spente]="!p.active" aria-hidden="true">{{
                    iniziali(p)
                  }}</span>
                  <span class="testi">
                    <span class="titolo">
                      {{ nome(p) }}
                      @if (p.teamLeader) {
                        <span class="etichetta"
                          ><mat-icon aria-hidden="true">star</mat-icon>Caposquadra</span
                        >
                      }
                    </span>
                    <span class="sotto"
                      >{{ p.qualification || 'Qualifica non indicata'
                      }}{{ p.companyName ? ' · ' + p.companyName : '' }}</span
                    >
                  </span>
                </span>
              </ng-template>

              <ng-template appCella="cantiere" [appCellaRighe]="persone()" let-p>
                <span class="col-cantiere">
                  @if (!p.active) {
                    <span class="stato-spento"
                      ><mat-icon aria-hidden="true">person_off</mat-icon>Non attiva</span
                    >
                  } @else if (p.siteId) {
                    <span>{{ nomeCantiere(p.siteId) }}</span>
                    <span class="sotto" [class.scaduto]="stato(p) === 'scaduto'">{{
                      impegno(p)
                    }}</span>
                  } @else {
                    <span class="libero"
                      ><mat-icon aria-hidden="true">event_available</mat-icon>Disponibile</span
                    >
                  }
                  @if (p.active && p.kind === 'company') {
                    <span class="sotto squadra">
                      <mat-icon aria-hidden="true">{{
                        p.squadId ? 'groups' : 'person_off'
                      }}</mat-icon>
                      {{ squadra(p) }}
                    </span>
                  }
                </span>
              </ng-template>

              <ng-template appCella="costo" [appCellaRighe]="persone()" let-p>
                <span class="num">{{ euro(p.hourlyCost) }}/h</span>
              </ng-template>
            </app-elenco>
          }
        </div>
      </mat-drawer-content>

      <mat-drawer
        class="pannello"
        position="end"
        [mode]="stretto() ? 'over' : 'side'"
        [opened]="!!attivaId()"
        [autoFocus]="false"
        disableClose
        aria-label="Scheda della persona"
      >
        @if (datiPannello(); as dati) {
          @for (x of [dati]; track x) {
            <app-persona-scheda
              pannello
              [dati]="x"
              (esito)="esitoPannello(x.persona!, $event)"
              (chiudi)="chiudiDettaglio()"
            />
          }
        } @else if (attivaId() && !caricamento()) {
          <section class="vuoto nel-pannello">
            <mat-icon aria-hidden="true">person_search</mat-icon>
            <h2 class="titolo" tabindex="-1">Persona non trovata</h2>
            <p>Non è nell'elenco o non hai i permessi per vederla. Forse è stata eliminata.</p>
            <button mat-stroked-button (click)="chiudiDettaglio()">Chiudi</button>
          </section>
        }
      </mat-drawer>
    </mat-drawer-container>
  `,
  styles: `
    /*
     * Il contenitore occupa l'altezza sotto la barra superiore (64 px + 3 di accento, 56 sotto i 600 px): così il
     * pannello resta fermo mentre l'elenco scorre (come il Parco attrezzature, ADR 0068).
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
    .col-nome {
      display: flex;
      align-items: center;
      gap: 14px;
      min-width: 0;
      padding: 4px 0;
    }
    .iniziali {
      display: grid;
      place-items: center;
      flex: 0 0 36px;
      height: 36px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
      font: var(--mat-sys-label-large);
      letter-spacing: 0.02em;
    }
    .iniziali.spente {
      background: var(--mat-sys-surface-container-highest);
      color: var(--mat-sys-on-surface-variant);
    }
    .testi {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }
    .titolo {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 4px 8px;
      font: var(--mat-sys-title-small);
    }
    .etichetta {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      padding: 0 8px 0 4px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-tertiary);
      color: var(--mat-sys-on-tertiary);
      font: var(--mat-sys-label-small);
    }
    .etichetta mat-icon {
      font-size: 14px;
      width: 14px;
      height: 14px;
    }
    .sotto {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .sotto.scaduto {
      color: var(--mat-sys-error);
      font-weight: 500;
    }
    .col-cantiere {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
      padding: 6px 0;
    }
    .libero,
    .stato-spento,
    .sotto.squadra {
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
    .libero {
      color: var(--mat-sys-primary);
      font-weight: 500;
    }
    .stato-spento {
      color: var(--mat-sys-on-surface-variant);
    }
    .libero mat-icon,
    .stato-spento mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
    .sotto.squadra mat-icon {
      flex: none;
      font-size: 16px;
      width: 16px;
      height: 16px;
    }
    .num {
      font-variant-numeric: tabular-nums;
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
      max-width: 44ch;
    }
  `,
})
export class PersonalePage implements OnInit {
  private readonly corrente = inject(CantiereCorrenteService);
  private readonly service = inject(PersonaleService);
  private readonly cantieriService = inject(CantieriService);
  private readonly utentiService = inject(UtentiService);
  private readonly profile = inject(ProfiloService);
  private readonly dialog = inject(MatDialog);
  private readonly avvisi = inject(AvvisiService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private utenti: Opzione[] = [];

  readonly euro = euro;
  readonly nome = nomeCompleto;
  readonly iniziali = iniziali;
  readonly cerca = corrisponde;
  readonly nonAttiva = (p: Persona) => !p.active;
  readonly oggi = oggiIso();

  /** Il cantiere scelto nell'intestazione (ADR 0064): serve solo a «Impegna su questo cantiere». */
  readonly cantiere = computed(() => this.corrente.id() ?? '');
  readonly caricamento = signal(true);
  readonly persone = signal<Persona[]>([]);
  readonly cantieri = signal<Opzione[]>([]);

  /** Sotto i 1200 px il pannello copre l'elenco (con lo sfondo) invece di stringerlo. */
  readonly stretto = toSignal(
    inject(BreakpointObserver)
      .observe('(max-width: 1199.98px)')
      .pipe(map((s) => s.matches)),
    { initialValue: false },
  );

  /** La persona aperta nel pannello: viene dall'indirizzo (`/maestranze/elenco/:id`), non da uno stato locale. */
  readonly attivaId = toSignal(
    this.router.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      startWith(null),
      map(() => this.route.snapshot.firstChild?.paramMap.get('id') ?? null),
    ),
    { initialValue: null },
  );

  private readonly elenco = viewChild<ElencoComponent<Persona>>(ElencoComponent);
  private readonly scheda = viewChild(PersonaScheda);

  readonly filtri: FiltroElenco<Persona>[] = GRUPPI.map((g) => ({
    chiave: g.chiave,
    etichetta: g.etichetta,
    prova: (p: Persona) => nelGruppo(p, g.chiave),
  }));

  readonly colonne: ColonnaElenco<Persona>[] = [
    { chiave: 'nome', etichetta: 'Persona', ordina: (p) => nomeCompleto(p) },
    {
      chiave: 'cantiere',
      etichetta: 'Cantiere',
      // Disponibili prima, poi per cantiere, le non attive in fondo.
      ordina: (p) => (!p.active ? '~' : p.siteId ? this.nomeCantiere(p.siteId) : ' '),
    },
    {
      chiave: 'costo',
      etichetta: 'Costo orario',
      numerica: true,
      secondaria: true,
      ordina: (p) => p.hourlyCost,
    },
  ];

  readonly sottotitolo = computed(() => {
    const n = this.persone().filter((p) => p.active).length;
    return n === 1 ? '1 attiva' : `${n} attive`;
  });

  /** Le persone mostrate (con filtri e ricerca): quelle che finiscono nel file. */
  readonly daEsportare = computed(() => this.elenco()?.visibili() ?? this.persone());

  private readonly selezionate = computed(() => this.elenco()?.selezionate() ?? []);

  /**
   * Chi della selezione si può impegnare sul cantiere: attivo, senza cantiere (chi ne ha uno prima va rilasciato,
   * voce 1.12w) e non in una squadra (si sposta da Gestione squadre, ADR 0066).
   */
  readonly impegnabili = computed(() =>
    this.selezionate().filter((p) => p.active && !p.siteId && fuoriSquadra(p)),
  );

  /** Chi della selezione si può rilasciare: attivo, con un cantiere e non nella squadra di un altro. */
  readonly rilasciabili = computed(() =>
    this.selezionate().filter((p) => p.active && !!p.siteId && fuoriSquadra(p)),
  );

  /** I dati della scheda nel pannello; cambiano oggetto a ogni ricarica, così la scheda riparte aggiornata. */
  readonly datiPannello = computed<DatiSchedaPersona | null>(() => {
    const id = this.attivaId();
    const persona = id ? this.persone().find((p) => p.id === id) : undefined;
    if (!persona) return null;
    return {
      persona,
      cantieri: this.cantieri(),
      utenti: this.utenti,
      puoModificare: this.puoModificare(),
    };
  });

  puoModificare(): boolean {
    return this.profile.hasPermission('maestranze-elenco:edit');
  }

  stato(p: Persona) {
    return statoImpegno(p, this.oggi);
  }

  impegno(p: Persona): string {
    return testoImpegno(p, this.oggi);
  }

  squadra(p: Persona): string {
    return testoSquadra(p);
  }

  nomeCantiere(id: string): string {
    return this.cantieri().find((c) => c.id === id)?.etichetta ?? 'Cantiere non visibile';
  }

  async ngOnInit(): Promise<void> {
    try {
      if (this.puoModificare()) {
        await this.service.allineaDagliUtenti();
      }
      const [persone, cantieri, utenti] = await Promise.all([
        this.service.load(),
        this.caricaCantieri(),
        this.caricaUtenti(),
      ]);
      this.utenti = utenti;
      this.cantieri.set(cantieri);
      this.persone.set(persone);
    } finally {
      this.caricamento.set(false);
    }
  }

  /** Utenti collegabili alle schede: solo chi gestisce gli utenti può elencarli. */
  private async caricaUtenti(): Promise<Opzione[]> {
    if (!this.profile.hasPermission('users:manage')) {
      return [];
    }
    try {
      return (await this.utentiService.list())
        .filter((u) => u.enabled)
        .map((u) => ({
          id: u.id,
          etichetta: [u.firstName, u.lastName].filter(Boolean).join(' ').trim() || u.username,
        }));
    } catch {
      return [];
    }
  }

  /** Cantieri non chiusi (per impegnare le persone); chi non vede i cantieri ha un elenco vuoto. */
  private async caricaCantieri(): Promise<Opzione[]> {
    if (!this.profile.hasPermission('cantieri-elenco:view')) {
      return [];
    }
    return (await this.cantieriService.load())
      .filter((c) => c.status !== 'closed')
      .map((c) => ({
        id: c.id,
        etichetta: `${c.code ? c.code + ' · ' : ''}${c.name}`,
        fine: c.endDate,
      }));
  }

  private async ricarica(): Promise<void> {
    this.persone.set(await this.service.load());
  }

  async esporta(): Promise<void> {
    await this.esportaLista(this.daEsportare());
  }

  /** Azione di gruppo: le persone selezionate. */
  async esportaSelezionate(): Promise<void> {
    await this.esportaLista(this.selezionate());
  }

  private async esportaLista(lista: Persona[]): Promise<void> {
    await esportaPersonale(lista, (id) => this.nomeCantiere(id), `personale-${this.oggi}.xlsx`);
  }

  /** Import da Excel con anteprima: le righe confermate si salvano in outbox come le modifiche a mano. */
  async importa(): Promise<void> {
    const contesto: ContestoImport = {
      persone: this.persone(),
      cantieri: this.cantieri(),
      nomeCantiere: (id) => this.nomeCantiere(id),
      oggi: this.oggi,
    };
    const data: DatiImportExcel<RigaImportPersona> = {
      titolo: 'Importa il personale da Excel',
      istruzioni: [
        'Servono almeno le colonne Cognome e Nome; le altre sono quelle di «Esporta in Excel» ' +
          '(Tipo, Ditta, Qualifica, Costo orario, Telefono, Email, Attiva, Cantiere, In cantiere dal, Fino al, Note).',
        "Chi è già in elenco si riconosce dall'email o da cognome, nome e ditta e viene aggiornato, non duplicato. " +
          'Le celle vuote non cancellano nulla; «Disponibile» nella colonna Cantiere rilascia la persona. ' +
          "Vedrai l'anteprima prima di salvare.",
      ],
      leggi: (tabella) => righeImport(tabella, contesto),
      cosa: ['persona', 'persone'],
      testId: 'import-workers',
    };
    const ref = this.dialog.open<
      ImportaExcelDialog<RigaImportPersona>,
      DatiImportExcel<RigaImportPersona>,
      RigaImportPersona[]
    >(ImportaExcelDialog, { data, width: '720px', maxWidth: '95vw' });
    const righe = await firstValueFrom(ref.afterClosed());
    if (!righe?.length) {
      return;
    }
    await this.service.importa(righe.map((r) => ({ esistente: r.esistente, dati: r.dati! })));
    await this.ricarica();
    const nuove = righe.filter((r) => r.esito === 'nuova').length;
    const aggiornate = righe.length - nuove;
    this.avvisi.avvisa(
      [
        nuove ? `${nuove} ${nuove === 1 ? 'persona aggiunta' : 'persone aggiunte'}` : '',
        aggiornate
          ? `${aggiornate} ${aggiornate === 1 ? 'persona aggiornata' : 'persone aggiornate'}`
          : '',
      ]
        .filter(Boolean)
        .join(' · '),
    );
  }

  /** «Aggiungi persona»: la scheda vuota in una finestra (una persona nuova non ha ancora un indirizzo). */
  async nuova(): Promise<void> {
    const ref = this.dialog.open<PersonaDialog, DatiSchedaPersona, EsitoSchedaPersona>(
      PersonaDialog,
      {
        data: {
          cantieri: this.cantieri(),
          utenti: this.utenti,
          puoModificare: this.puoModificare(),
        },
        width: '640px',
        maxWidth: '95vw',
        autoFocus: 'first-tabbable',
      },
    );
    const esito = await firstValueFrom(ref.afterClosed());
    if (esito?.azione !== 'salva') return;
    await this.service.create(esito.dati);
    this.avvisi.avvisa('Salvato');
    await this.ricarica();
  }

  /**
   * Apre la scheda nel pannello cambiando l'indirizzo; mentre il pannello è già aperto (frecce, clic su un'altra
   * riga) l'indirizzo si sostituisce, così «Indietro» non ripercorre ogni riga.
   */
  async apri(p: Persona, focus = false): Promise<void> {
    const giaAperto = !!this.attivaId();
    if (p.id !== this.attivaId() && this.modificheAperte()) return;
    if (p.id !== this.attivaId()) {
      await this.router.navigate([p.id], { relativeTo: this.route, replaceUrl: giaAperto });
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
  async chiudiDettaglio(forza = false): Promise<void> {
    const id = this.attivaId();
    if (!id || (!forza && this.modificheAperte())) return;
    await this.router.navigate(['.'], { relativeTo: this.route });
    afterNextRender(() => this.elenco()?.focalizzaRiga(id), { injector: this.injector });
  }

  /**
   * Con la scheda in modifica non si cambia riga né si chiude: le modifiche andrebbero perse senza avviso. Si salva o
   * si annulla dal pannello.
   */
  private modificheAperte(): boolean {
    if (!this.scheda()?.inModifica()) return false;
    this.avvisi.avvisa('Prima salva o annulla le modifiche nella scheda');
    return true;
  }

  /** Esito della scheda nel pannello. */
  async esitoPannello(persona: Persona, esito: EsitoSchedaPersona): Promise<void> {
    if (esito.azione === 'elimina') {
      // La conferma resta finché l'eliminazione non si annulla dal messaggio (voce 4.2b).
      const ok = await openConfirm(this.dialog, {
        title: 'Eliminare questa persona?',
        message: `${nomeCompleto(persona)} non comparirà più nell'elenco.`,
        confirm: 'Elimina',
      });
      if (!ok) return;
      // La scheda è in modifica (il pulsante sta nel modulo): si chiude senza il controllo delle modifiche.
      await this.chiudiDettaglio(true);
      await this.service.remove(persona);
      this.avvisi.avvisa('Persona eliminata');
    } else {
      await this.service.save(persona, esito.dati);
      this.avvisi.avvisa('Salvato');
    }
    await this.ricarica();
  }

  async impegna(siteId: string | null): Promise<void> {
    // Chi è nella squadra di un caposquadra ha il suo cantiere: si sposta dalla pagina Gestione squadre. Il
    // caposquadra invece si rilascia da qui, e la sua squadra si scioglie (voce 1.12w).
    const attive = this.selezionate().filter((p) => p.active);
    const libere = attive.filter(fuoriSquadra);
    const inSquadra = attive.length - libere.length;
    const scelte = libere.filter((p) => (siteId ? !p.siteId : !!p.siteId));
    const giaImpegnate = siteId ? libere.length - scelte.length : 0;
    const fine = this.cantieri().find((c) => c.id === siteId)?.fine ?? null;
    await this.service.assegnaCantiere(scelte, siteId, fine);
    this.elenco()?.deseleziona();
    await this.ricarica();
    const note = [
      inSquadra > 0 ? `${inSquadra} in squadra: si cambiano da Gestione squadre` : '',
      giaImpegnate > 0 ? `${giaImpegnate} già su un cantiere: prima vanno rilasciate` : '',
    ].filter(Boolean);
    if (scelte.length === 0) {
      this.avvisi.avvisa(note.join('; ') || 'Nessuna persona da impegnare');
      return;
    }
    const una = scelte.length === 1;
    const chi = una ? '1 persona' : `${scelte.length} persone`;
    const cosa = siteId
      ? una
        ? 'impegnata sul cantiere'
        : 'impegnate sul cantiere'
      : una
        ? 'rilasciata'
        : 'rilasciate';
    const sciolte = siteId ? 0 : scelte.filter((p) => p.teamLeader).length;
    const squadre =
      sciolte === 1 ? '; la squadra è sciolta' : sciolte > 1 ? '; le squadre sono sciolte' : '';
    this.avvisi.avvisa(`${chi} ${cosa}${squadre}${note.length ? ` (${note.join('; ')})` : ''}`);
  }
}

/** Fuori dalla squadra di un altro: senza squadra, o caposquadra della propria. */
function fuoriSquadra(p: Persona): boolean {
  return !p.squadId || p.squadId === p.id;
}
