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
import { toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatSidenavModule } from '@angular/material/sidenav';
import { ActivatedRoute, NavigationEnd, Router } from '@angular/router';
import { filter, firstValueFrom, map, startWith } from 'rxjs';
import { AllegatoNonAmmessoError, TIPI_AMMESSI } from '../../core/allegati/allegati.service';
import { CantiereCorrenteService } from '../../core/cantiere-corrente/cantiere-corrente.service';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { AvvisiService } from '../../shared/avvisi';
import {
  CellaElenco,
  ColonnaElenco,
  ElencoComponent,
  FiltroElenco,
} from '../../shared/elenco/elenco.component';
import { Cantiere, CantieriService } from '../cantieri/cantieri.service';
import { DdtNuovoDialog } from './ddt-nuovo.dialog';
import { DatiSchedaDdt, DdtScheda, EsitoSchedaDdt } from './ddt-scheda.component';
import { materialiPerScheda } from './ddt-scheda.page';
import { Ddt, DdtService, Materiale, MaterialiService } from './materiali.service';

const FORMATO_GIORNO = new Intl.DateTimeFormat('it-IT', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

/** Giorno del DDT, o del caricamento finché la data non è letta: per ordinare e per la colonna «Data». */
function giornoDdt(d: Ddt): string {
  return d.noteDate ?? d.createdAt.slice(0, 10);
}

/**
 * DDT (voce 1.14a) per chi controlla e conferma: filtri «Da controllare», «Confermati», «Possibili doppioni»,
 * ricerca, «Fotografa il DDT» (il capocantiere carica e conferma in un passo) e «DDT senza foto».
 *
 * Dalla voce 4.6c usa l'elenco unico (`app-elenco`, ADR 0068): la scheda del DDT si apre nel pannello laterale con la
 * rotta figlia `/materiali/ddt/:id` (indirizzo da copiare, ↑ ↓ seguono la riga); la finestra resta solo per «DDT
 * senza foto». I DDT da controllare stanno in cima, poi i più recenti.
 */
@Component({
  selector: 'app-ddt',
  host: { '(document:keydown.escape)': 'esc($event)' },
  imports: [
    MatButtonModule,
    MatIconModule,
    MatSidenavModule,
    CellaElenco,
    ElencoComponent,
    DdtScheda,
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
            <h1>DDT</h1>
            <span class="subtitle">{{ sottotitolo() }}</span>
            <span class="spacer"></span>
            @if (gestisce()) {
              <input
                #camera
                hidden
                type="file"
                accept="image/*"
                capture="environment"
                (change)="fotografa($event)"
              />
              <input
                #file
                hidden
                type="file"
                multiple
                [accept]="accetta"
                (change)="fotografa($event)"
              />
              <button mat-stroked-button type="button" (click)="file.click()">
                <mat-icon>upload_file</mat-icon>Foto o PDF
              </button>
              <button mat-stroked-button type="button" (click)="nuovo()">
                <mat-icon>edit_note</mat-icon>DDT senza foto
              </button>
              <button mat-flat-button type="button" (click)="camera.click()" [disabled]="!siteId()">
                <mat-icon>photo_camera</mat-icon>Fotografa il DDT
              </button>
            }
          </div>

          @if (offline()) {
            <p class="avviso" role="status">
              <mat-icon aria-hidden="true">cloud_off</mat-icon>Server non raggiungibile: vedi i DDT
              salvati sul dispositivo.
            </p>
          }
          @if (errore()) {
            <p class="errore" role="alert">{{ errore() }}</p>
          }

          @if (!caricamento() && elenco().length === 0) {
            <section class="vuoto">
              <mat-icon aria-hidden="true">receipt_long</mat-icon>
              <h2>Nessun DDT</h2>
              <p>
                Quando qualcuno fotografa un DDT in cantiere, lo trovi qui da controllare.
                @if (gestisce()) {
                  Puoi anche caricarlo tu, con una foto o a mano.
                }
              </p>
            </section>
          } @else {
            <app-elenco
              [righe]="elenco()"
              [colonne]="colonne"
              [filtri]="filtri"
              etichettaFiltri="Filtra i DDT"
              [cerca]="cerca"
              segnapostoRicerca="Cerca fornitore, numero, cantiere o chi l'ha caricato"
              descrizione="DDT: una riga per documento di trasporto. Invio apre la scheda."
              [nomi]="['DDT', 'DDT']"
              [etichettaRiga]="nome"
              [caricamento]="caricamento()"
              [attiva]="attivaId()"
              [ridotto]="!!attivaId() && !stretto()"
              (apri)="apri($event.riga, $event.focus)"
            >
              <ng-template appCella="ddt" [appCellaRighe]="elenco()" let-d>
                <span class="col-ddt">
                  <span
                    class="icona"
                    [class.confermato]="d.status === 'confirmed'"
                    aria-hidden="true"
                  >
                    <mat-icon>{{
                      d.status === 'confirmed' ? 'inventory' : 'receipt_long'
                    }}</mat-icon>
                  </span>
                  <span class="testi">
                    <span class="titolo">{{ d.supplierName || 'Fornitore da leggere' }}</span>
                    <span class="sotto"
                      >{{ d.number ? 'n. ' + d.number + ' · ' : ''
                      }}{{ nomeCantiere(d.siteId) }}</span
                    >
                  </span>
                </span>
              </ng-template>

              <ng-template appCella="data" [appCellaRighe]="elenco()" let-d>
                <span class="col-data">
                  <span class="num">{{ giorno(giornoDdt(d)) }}</span>
                  @if (!d.noteDate) {
                    <span class="sotto">data da leggere</span>
                  }
                </span>
              </ng-template>

              <ng-template appCella="righe" [appCellaRighe]="elenco()" let-d>
                <span class="num">{{ d.lines.length }}</span>
              </ng-template>

              <ng-template appCella="caricato" [appCellaRighe]="elenco()" let-d>
                <span class="sotto">{{ d.uploadedByName || '–' }}</span>
              </ng-template>

              <ng-template appCella="stato" [appCellaRighe]="elenco()" let-d>
                <span class="col-stato">
                  <span class="chip" [class.confermato]="d.status === 'confirmed'">
                    <mat-icon aria-hidden="true">{{
                      d.status === 'confirmed' ? 'check_circle' : 'hourglass_top'
                    }}</mat-icon>
                    {{ d.status === 'confirmed' ? 'Confermato' : 'Da controllare' }}
                  </span>
                  @if (d.duplicates > 0) {
                    <span class="chip doppione"
                      ><mat-icon aria-hidden="true">content_copy</mat-icon>Doppione?</span
                    >
                  }
                </span>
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
        aria-label="Scheda del DDT"
      >
        @if (datiPannello(); as dati) {
          @for (x of [dati]; track x.id) {
            <app-ddt-scheda
              pannello
              [dati]="x"
              (esito)="esitoPannello($event)"
              (chiudi)="chiudiDettaglio()"
            />
          }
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
    /* Più largo della scheda persona: foto e righe del DDT hanno bisogno di spazio. */
    .pannello {
      width: min(600px, 100vw);
      background: var(--mat-sys-surface-container-low);
      border-left: 1px solid var(--mat-sys-outline-variant);
    }
    .page-header {
      flex-wrap: wrap;
      gap: 8px;
    }
    .spacer {
      flex: 1;
    }
    .avviso {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 12px 16px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface-container-high);
    }
    .errore {
      color: var(--mat-sys-error);
    }
    .vuoto {
      max-width: 52ch;
      margin: 48px auto;
      text-align: center;
      color: var(--mat-sys-on-surface-variant);
    }
    .vuoto mat-icon {
      font-size: 48px;
      width: 48px;
      height: 48px;
    }
    .vuoto h2 {
      font: var(--mat-sys-title-large);
      color: var(--mat-sys-on-surface);
    }
    .col-ddt {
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
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
    }
    .icona.confermato {
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .icona mat-icon {
      font-size: 20px;
      width: 20px;
      height: 20px;
    }
    .testi,
    .col-data {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }
    .titolo {
      font: var(--mat-sys-title-small);
      overflow-wrap: anywhere;
    }
    .sotto {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .num {
      font-variant-numeric: tabular-nums;
    }
    .col-stato {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
    }
    .chip {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 10px;
      border-radius: var(--mat-sys-corner-full);
      font: var(--mat-sys-label-medium);
      white-space: nowrap;
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
    }
    .chip.confermato {
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .chip.doppione {
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
    .chip mat-icon {
      font-size: 14px;
      width: 14px;
      height: 14px;
    }
  `,
})
export class DdtPage implements OnInit {
  private readonly corrente = inject(CantiereCorrenteService);
  private readonly service = inject(DdtService);
  private readonly cantieriService = inject(CantieriService);
  private readonly materialiService = inject(MaterialiService);
  private readonly profilo = inject(ProfiloService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly dialog = inject(MatDialog);
  private readonly avvisi = inject(AvvisiService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  protected readonly accetta = TIPI_AMMESSI.join(',');
  protected readonly giornoDdt = giornoDdt;
  /** I DDT del cantiere scelto nell'intestazione (ADR 0064). */
  protected readonly siteId = this.corrente.id;
  protected readonly elenco = signal<Ddt[]>([]);
  private readonly cantieri = signal<Cantiere[]>([]);
  private readonly materiali = signal<Materiale[]>([]);
  protected readonly offline = signal(false);
  protected readonly caricamento = signal(true);
  protected readonly errore = signal<string | null>(null);
  protected readonly gestisce = computed(() =>
    this.profilo.permissions().has('materiali-ddt:edit'),
  );

  private readonly nomi = computed(
    () => new Map(this.corrente.cantieri().map((c) => [c.id, c.name])),
  );

  /** Sotto i 1200 px il pannello copre l'elenco (con lo sfondo) invece di stringerlo. */
  protected readonly stretto = toSignal(
    inject(BreakpointObserver)
      .observe('(max-width: 1199.98px)')
      .pipe(map((s) => s.matches)),
    { initialValue: false },
  );

  /** Il DDT aperto nel pannello: viene dall'indirizzo (`/materiali/ddt/:id`), non da uno stato locale. */
  protected readonly attivaId = toSignal(
    this.router.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      startWith(null),
      map(() => this.route.snapshot.firstChild?.paramMap.get('id') ?? null),
    ),
    { initialValue: null },
  );

  private readonly elencoRef = viewChild<ElencoComponent<Ddt>>(ElencoComponent);
  private readonly scheda = viewChild(DdtScheda);

  protected readonly filtri: FiltroElenco<Ddt>[] = [
    { chiave: '', etichetta: 'Tutti', prova: () => true },
    { chiave: 'to_review', etichetta: 'Da controllare', prova: (d) => d.status === 'to_review' },
    { chiave: 'confirmed', etichetta: 'Confermati', prova: (d) => d.status === 'confirmed' },
    { chiave: 'doppioni', etichetta: 'Possibili doppioni', prova: (d) => d.duplicates > 0 },
  ];

  protected readonly colonne: ColonnaElenco<Ddt>[] = [
    { chiave: 'ddt', etichetta: 'DDT', ordina: (d) => this.nome(d) },
    { chiave: 'data', etichetta: 'Data', ordina: giornoDdt },
    {
      chiave: 'righe',
      etichetta: 'Righe',
      numerica: true,
      secondaria: true,
      ordina: (d) => d.lines.length,
    },
    {
      chiave: 'caricato',
      etichetta: 'Caricato da',
      secondaria: true,
      ordina: (d) => d.uploadedByName ?? '',
    },
    {
      chiave: 'stato',
      etichetta: 'Stato',
      ordina: (d) => (d.status === 'to_review' ? 0 : 1) - (d.duplicates > 0 ? 0.5 : 0),
    },
  ];

  protected readonly cerca = (d: Ddt, testo: string): boolean =>
    [d.supplierName, d.number, this.nomeCantiere(d.siteId), d.uploadedByName]
      .join(' ')
      .toLocaleLowerCase('it')
      .includes(testo.toLocaleLowerCase('it'));

  protected readonly nome = (d: Ddt): string =>
    `${d.supplierName || 'Fornitore da leggere'}${d.number ? ' · n. ' + d.number : ''}`;

  protected readonly sottotitolo = computed(() => {
    const n = this.elenco().filter((d) => d.status === 'to_review').length;
    return n === 0 ? 'Tutti controllati' : n === 1 ? '1 da controllare' : `${n} da controllare`;
  });

  /** I dati della scheda nel pannello; la scheda riparte solo quando cambia il DDT aperto. */
  protected readonly datiPannello = computed<DatiSchedaDdt | null>(() => {
    const id = this.attivaId();
    if (!id) return null;
    return { id, cantieri: this.cantieri(), materiali: this.materiali() };
  });

  constructor() {
    effect(() => {
      this.siteId();
      if (this.corrente.pronto()) {
        untracked(() => void this.carica());
      }
    });
  }

  async ngOnInit(): Promise<void> {
    const [cantieri, materiali] = await Promise.all([
      this.cantieriService.load().catch(() => [] as Cantiere[]),
      materialiPerScheda(this.profilo, this.materialiService),
    ]);
    this.cantieri.set(cantieri);
    this.materiali.set(materiali);
  }

  protected async carica(): Promise<void> {
    const r = await this.service.elenco({ siteId: this.siteId(), status: null });
    // Da controllare in cima, poi dal più recente: l'ordine con cui si lavora.
    this.elenco.set(
      [...r.ddt].sort(
        (a, b) =>
          (a.status === 'to_review' ? 0 : 1) - (b.status === 'to_review' ? 0 : 1) ||
          giornoDdt(b).localeCompare(giornoDdt(a)) ||
          b.createdAt.localeCompare(a.createdAt),
      ),
    );
    this.offline.set(r.offline);
    this.caricamento.set(false);
  }

  /** Il capocantiere fotografa: il DDT si crea subito con le foto e si apre nel pannello per controllarlo. */
  protected async fotografa(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = Array.from(input.files ?? []);
    input.value = '';
    const siteId = this.siteId();
    if (file.length === 0 || this.modificheAperte()) return;
    if (!siteId) {
      this.avvisi.avvisa('Scegli prima il cantiere');
      return;
    }
    try {
      const d = await this.service.carica(siteId, null, file);
      await this.carica();
      await this.apri(d, true);
    } catch (e) {
      this.errore.set(
        e instanceof AllegatoNonAmmessoError ? e.message : 'Non è stato possibile salvare il DDT.',
      );
    }
  }

  /** «DDT senza foto»: la scheda vuota in una finestra (un DDT nuovo non ha ancora un indirizzo). */
  protected async nuovo(): Promise<void> {
    if (this.modificheAperte()) return;
    const ref = this.dialog.open<DdtNuovoDialog, DatiSchedaDdt, EsitoSchedaDdt>(DdtNuovoDialog, {
      data: {
        id: null,
        cantiere: this.siteId(),
        cantieri: this.cantieri(),
        materiali: this.materiali(),
      },
      width: '600px',
      maxWidth: '95vw',
      height: 'min(90dvh, 960px)',
      disableClose: true,
      autoFocus: 'first-tabbable',
    });
    const esito = await firstValueFrom(ref.afterClosed());
    if (!esito) return;
    await this.dopoIlSalvataggio();
    await this.apri(esito.ddt);
  }

  /**
   * Apre la scheda nel pannello cambiando l'indirizzo; mentre il pannello è già aperto (frecce, clic su un'altra
   * riga) l'indirizzo si sostituisce, così «Indietro» non ripercorre ogni riga.
   */
  protected async apri(d: Ddt, focus = false): Promise<void> {
    const giaAperto = !!this.attivaId();
    if (d.id !== this.attivaId() && this.modificheAperte()) return;
    if (d.id !== this.attivaId()) {
      await this.router.navigate([d.id], { relativeTo: this.route, replaceUrl: giaAperto });
    }
    if (focus) {
      afterNextRender(
        () => this.host.nativeElement.querySelector<HTMLElement>('.pannello .titolo')?.focus(),
        { injector: this.injector },
      );
    }
  }

  /**
   * Esc chiude il pannello, ma non quando chiude una finestra, un menu, un elenco a tendina o un avviso (sono nel
   * livello sovrapposto, o hanno già usato il tasto).
   */
  protected esc(e: Event): void {
    const t = e.target as HTMLElement | null;
    if (
      !this.attivaId() ||
      e.defaultPrevented ||
      this.dialog.openDialogs.length ||
      t?.closest('.cdk-overlay-container')
    )
      return;
    void this.chiudiDettaglio();
  }

  /** Chiude il pannello e riporta il focus sulla riga che era aperta. */
  protected async chiudiDettaglio(forza = false): Promise<void> {
    const id = this.attivaId();
    if (!id || (!forza && this.modificheAperte())) return;
    await this.router.navigate(['.'], { relativeTo: this.route });
    afterNextRender(() => this.elencoRef()?.focalizzaRiga(id), { injector: this.injector });
  }

  /** Con modifiche non salvate nella scheda non si cambia riga né si chiude: si salva o si annulla dal pannello. */
  private modificheAperte(): boolean {
    if (!this.scheda()?.inModifica()) return false;
    this.avvisi.avvisa('Prima salva o annulla le modifiche del DDT');
    return true;
  }

  /** Esito della scheda nel pannello: si ricarica l'elenco; un DDT scartato chiude il pannello. */
  protected async esitoPannello(esito: EsitoSchedaDdt): Promise<void> {
    if (esito.azione === 'scartato') await this.chiudiDettaglio(true);
    await this.dopoIlSalvataggio();
  }

  /** Dopo un salvataggio: l'elenco, e i materiali (la conferma crea quelli nuovi, da abbinare nei DDT seguenti). */
  private async dopoIlSalvataggio(): Promise<void> {
    await this.carica();
    this.materiali.set(await materialiPerScheda(this.profilo, this.materialiService));
  }

  protected nomeCantiere(id: string): string {
    return this.nomi().get(id) ?? 'Cantiere';
  }

  protected giorno(iso: string): string {
    return FORMATO_GIORNO.format(new Date(iso + 'T12:00:00'));
  }
}
