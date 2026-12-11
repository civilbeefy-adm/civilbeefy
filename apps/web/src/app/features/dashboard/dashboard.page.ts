import {
  CdkDrag,
  CdkDragDrop,
  CdkDragHandle,
  CdkDropList,
  moveItemInArray,
} from '@angular/cdk/drag-drop';
import { NgComponentOutlet } from '@angular/common';
import { Component, HostListener, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { AbilitazioniService } from '../../core/abilitazioni/abilitazioni.service';
import { MENU } from '../../core/layout/menu.config';
import { filtraMenu, vociNavigabili } from '../../core/layout/menu.filter';
import { apriRicercaMenu } from '../../core/layout/palette-comandi.dialog';
import { ProfiloService } from '../../core/profilo/profilo.service';
import {
  BLOCCHI,
  BloccoDisposto,
  DIMENSIONI,
  DimensioneBlocco,
  bloccoVisibile,
  disponi,
  layoutDa,
} from './blocchi.registro';
import { PreferenzeDashboardService } from './dati/preferenze-dashboard.service';

const NOMI_DIMENSIONE: Record<DimensioneBlocco, string> = {
  piccolo: 'Stretto',
  medio: 'Medio',
  grande: 'Largo',
};

/**
 * Dashboard: pagina iniziale. I blocchi mostrati dipendono dai permessi e dal piano (voce 1.8a), con i numeri veri
 * dei moduli (1.8d); quelli di moduli non ancora esistenti stanno in una sezione a parte, come segnaposto.
 * «Personalizza» (1.8b): sposta (trascinando o con i pulsanti), nascondi e allarga i blocchi; la disposizione si
 * salva per utente sul server, dalla outbox, ed è la stessa su PC, telefono e app.
 */
@Component({
  selector: 'app-dashboard',
  imports: [
    CdkDrag,
    CdkDragHandle,
    CdkDropList,
    MatButtonModule,
    MatButtonToggleModule,
    MatIconModule,
    MatSlideToggleModule,
    MatTooltipModule,
    NgComponentOutlet,
  ],
  template: `
    <div class="page">
      <header class="hero">
        <div class="saluto">
          <h1>{{ saluto() }}{{ nome() ? ', ' + nome() : '' }}</h1>
          <span class="subtitle">{{ profile.me()?.tenant?.name ?? '' }} · {{ oggi }}</span>
        </div>
        <button type="button" class="cerca" (click)="cerca()" data-testid="dashboard-cerca">
          <mat-icon aria-hidden="true">search</mat-icon>
          <span class="etichetta">Cerca una pagina…</span>
          <kbd aria-hidden="true">Ctrl K</kbd>
          <span class="solo-lettori">Cerca una pagina, scorciatoia Ctrl K</span>
        </button>
        @if (!personalizza()) {
          <button
            mat-stroked-button
            type="button"
            class="personalizza"
            (click)="inizia()"
            data-testid="dashboard-personalizza"
          >
            <mat-icon>tune</mat-icon>Personalizza
          </button>
        }
      </header>

      @if (personalizza()) {
        <div class="barra-personalizza" role="region" aria-label="Personalizza la dashboard">
          <p>
            <mat-icon aria-hidden="true">dashboard_customize</mat-icon>
            Trascina i blocchi dalla maniglia o usa le frecce; scegli larghezza e blocchi da
            mostrare. Vale su tutti i tuoi dispositivi.
          </p>
          <span class="azioni">
            <button
              mat-button
              type="button"
              (click)="ripristina()"
              data-testid="dashboard-ripristina"
            >
              Ripristina
            </button>
            <button mat-flat-button type="button" (click)="fine()" data-testid="dashboard-fatto">
              Fatto
            </button>
          </span>
        </div>
      }

      <section
        class="griglia"
        aria-label="Blocchi della dashboard"
        cdkDropList
        cdkDropListOrientation="mixed"
        [cdkDropListDisabled]="!personalizza()"
        (cdkDropListDropped)="trascinato($event)"
      >
        @for (
          d of mostrati();
          track d.blocco.id;
          let i = $index;
          let primo = $first;
          let ultimo = $last
        ) {
          <section
            class="blocco"
            cdkDrag
            [cdkDragDisabled]="!personalizza()"
            [class]="d.dimensione"
            [class.nascosto]="!d.visibile"
            [class.modifica]="personalizza()"
            [style.--i]="i"
            [attr.aria-labelledby]="'blocco-' + d.blocco.id"
            [attr.data-testid]="'blocco-' + d.blocco.id"
          >
            <header>
              @if (personalizza()) {
                <button
                  mat-icon-button
                  type="button"
                  cdkDragHandle
                  class="maniglia"
                  [attr.aria-label]="'Trascina ' + d.blocco.titolo"
                  matTooltip="Trascina"
                >
                  <mat-icon>drag_indicator</mat-icon>
                </button>
              }
              <h2 [id]="'blocco-' + d.blocco.id">
                <mat-icon aria-hidden="true">{{ d.blocco.icona }}</mat-icon>{{ d.blocco.titolo }}
              </h2>
              @if (personalizza()) {
                <span class="comandi">
                  <button
                    mat-icon-button
                    type="button"
                    [disabled]="primo"
                    (click)="sposta(i, -1)"
                    [attr.aria-label]="'Sposta prima ' + d.blocco.titolo"
                    matTooltip="Sposta prima"
                  >
                    <mat-icon>arrow_upward</mat-icon>
                  </button>
                  <button
                    mat-icon-button
                    type="button"
                    [disabled]="ultimo"
                    (click)="sposta(i, 1)"
                    [attr.aria-label]="'Sposta dopo ' + d.blocco.titolo"
                    matTooltip="Sposta dopo"
                  >
                    <mat-icon>arrow_downward</mat-icon>
                  </button>
                </span>
              }
            </header>
            @if (personalizza()) {
              <div class="opzioni">
                <mat-button-toggle-group
                  [value]="d.dimensione"
                  (change)="dimensione(i, $event.value)"
                  [attr.aria-label]="'Larghezza di ' + d.blocco.titolo"
                  hideSingleSelectionIndicator
                >
                  @for (x of dimensioni; track x) {
                    <mat-button-toggle [value]="x">{{ nomiDimensione[x] }}</mat-button-toggle>
                  }
                </mat-button-toggle-group>
                <mat-slide-toggle
                  [checked]="d.visibile"
                  (change)="visibile(i, $event.checked)"
                  [attr.data-testid]="'mostra-' + d.blocco.id"
                >
                  {{ d.visibile ? 'Mostrato' : 'Nascosto' }}
                </mat-slide-toggle>
              </div>
            }
            @if (d.visibile && !personalizza()) {
              <ng-container
                *ngComponentOutlet="d.blocco.componente; inputs: d.blocco.ingressi ?? {}"
              />
            }
          </section>
        }
      </section>

      @if (inArrivo().length > 0) {
        <h2 class="prossimamente">In arrivo con i prossimi moduli</h2>
        <section class="griglia" aria-label="Blocchi in arrivo">
          @for (b of inArrivo(); track b.id; let i = $index) {
            <section
              class="blocco segnaposto"
              [class]="b.dimensione"
              [style.--i]="i"
              [attr.aria-labelledby]="'blocco-' + b.id"
              [attr.data-testid]="'blocco-' + b.id"
            >
              <h2 [id]="'blocco-' + b.id">
                <mat-icon aria-hidden="true">{{ b.icona }}</mat-icon>{{ b.titolo }}
              </h2>
              <ng-container *ngComponentOutlet="b.componente; inputs: b.ingressi ?? {}" />
            </section>
          }
        </section>
      }
    </div>
  `,
  styles: `
    .hero {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 16px 24px;
      margin-bottom: 24px;
      padding: 28px 24px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
      background-color: var(--mat-sys-surface-container-lowest);
      background-image:
        linear-gradient(
          color-mix(in srgb, var(--mat-sys-primary) 9%, transparent) 1px,
          transparent 1px
        ),
        linear-gradient(
          90deg,
          color-mix(in srgb, var(--mat-sys-primary) 9%, transparent) 1px,
          transparent 1px
        );
      background-size: 24px 24px;
    }
    .saluto h1 {
      margin: 0;
      font: var(--mat-sys-headline-medium);
      font-stretch: 88%;
      font-weight: 650;
      letter-spacing: -0.01em;
    }
    .cerca {
      display: flex;
      align-items: center;
      gap: 10px;
      width: min(100%, 360px);
      min-height: 44px;
      padding: 0 14px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-surface);
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-medium);
      cursor: pointer;
      transition: border-color 0.15s;
    }
    .cerca:hover {
      border-color: var(--mat-sys-outline);
    }
    .cerca:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 2px;
    }
    .etichetta {
      flex: 1;
      text-align: left;
    }
    kbd {
      padding: 1px 6px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-extra-small);
      font: var(--mat-sys-label-small);
    }
    .solo-lettori {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }
    .griglia {
      display: grid;
      grid-template-columns: repeat(12, minmax(0, 1fr));
      gap: 16px;
    }
    .blocco {
      grid-column: span 6;
      min-width: 0;
      padding: 16px 20px 20px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface-container-lowest);
      animation: entra 480ms cubic-bezier(0.22, 1, 0.36, 1) both;
      animation-delay: calc(var(--i, 0) * 60ms);
    }
    .blocco.piccolo {
      grid-column: span 4;
    }
    .blocco.grande {
      grid-column: span 12;
    }
    .blocco.segnaposto {
      border-style: dashed;
      background: transparent;
    }
    .blocco header {
      display: flex;
      align-items: center;
      gap: 4px;
      margin: 0 0 16px;
    }
    .blocco h2 {
      display: flex;
      flex: 1;
      align-items: center;
      gap: 10px;
      min-width: 0;
      margin: 0;
      font: var(--mat-sys-title-medium);
      text-wrap: balance;
    }
    .segnaposto h2 {
      margin-bottom: 16px;
    }
    .personalizza {
      flex-shrink: 0;
    }
    .barra-personalizza {
      position: sticky;
      top: 8px;
      z-index: 2;
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px 16px;
      margin-bottom: 16px;
      padding: 10px 12px 10px 16px;
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
      box-shadow: var(--mat-sys-level2);
    }
    .barra-personalizza p {
      display: flex;
      align-items: center;
      gap: 10px;
      margin: 0;
      font: var(--mat-sys-body-medium);
    }
    .barra-personalizza .azioni {
      display: flex;
      gap: 8px;
    }
    .blocco.modifica {
      border-style: dashed;
      border-color: var(--mat-sys-outline);
    }
    .blocco.nascosto {
      background: transparent;
    }
    .blocco.nascosto h2 {
      color: var(--mat-sys-on-surface-variant);
    }
    .maniglia {
      cursor: grab;
      margin-left: -8px;
    }
    .comandi {
      display: flex;
      flex-shrink: 0;
    }
    .opzioni {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 12px;
    }
    .cdk-drag-preview {
      border-radius: var(--mat-sys-corner-large);
      box-shadow: var(--mat-sys-level3);
    }
    .cdk-drag-placeholder {
      opacity: 0.35;
    }
    .cdk-drag-animating,
    .griglia.cdk-drop-list-dragging .blocco:not(.cdk-drag-placeholder) {
      transition: transform 250ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    .blocco h2 mat-icon {
      color: var(--mat-sys-primary);
    }
    .prossimamente {
      margin: 32px 0 12px;
      font: var(--mat-sys-title-small);
      color: var(--mat-sys-on-surface-variant);
    }
    @keyframes entra {
      from {
        opacity: 0;
        transform: translateY(10px);
      }
      to {
        opacity: 1;
        transform: none;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .blocco {
        animation: none;
      }
    }
    @media (max-width: 1100px) {
      .blocco.piccolo {
        grid-column: span 6;
      }
    }
    @media (max-width: 700px) {
      .opzioni mat-button-toggle-group {
        display: none;
      }
      .hero {
        padding: 20px 16px;
      }
      .blocco,
      .blocco.piccolo,
      .blocco.grande {
        grid-column: 1 / -1;
      }
    }
  `,
})
export class DashboardPage {
  protected readonly profile = inject(ProfiloService);
  private readonly abilitazioni = inject(AbilitazioniService);
  private readonly dialog = inject(MatDialog);

  protected readonly oggi = new Date().toLocaleDateString('it-IT', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
  protected readonly nome = computed(() => (this.profile.me()?.name ?? '').split(' ')[0]);
  protected readonly saluto = computed(() => {
    const ora = new Date().getHours();
    return ora < 13 ? 'Buongiorno' : ora < 18 ? 'Buon pomeriggio' : 'Buonasera';
  });

  private readonly preferenze = inject(PreferenzeDashboardService);
  private readonly snackBar = inject(MatSnackBar);

  protected readonly dimensioni = DIMENSIONI;
  protected readonly nomiDimensione = NOMI_DIMENSIONE;

  private readonly visibili = computed(() =>
    BLOCCHI.filter((b) =>
      bloccoVisibile(b, {
        permessi: this.profile.permissions(),
        funzionalita: this.abilitazioni.features(),
      }),
    ),
  );
  private readonly attivi = computed(() => this.visibili().filter((b) => !b.moduloAtteso));
  protected readonly inArrivo = computed(() => this.visibili().filter((b) => b.moduloAtteso));

  /** Disposizione salvata applicata ai blocchi dell'utente. */
  private readonly disposti = computed(() => disponi(this.attivi(), this.preferenze.layout()));
  /** Copia di lavoro durante «Personalizza»; `null` fuori dalla modalità. */
  private readonly bozza = signal<BloccoDisposto[] | null>(null);
  protected readonly personalizza = computed(() => this.bozza() !== null);
  /** In modalità «Personalizza» anche i blocchi nascosti (per rimostrarli); altrimenti solo i visibili. */
  protected readonly mostrati = computed(
    () => this.bozza() ?? this.disposti().filter((d) => d.visibile),
  );

  constructor() {
    void this.preferenze.load();
  }

  protected inizia(): void {
    this.bozza.set(this.disposti().map((d) => ({ ...d })));
  }

  protected trascinato(evento: CdkDragDrop<unknown>): void {
    this.cambia((elenco) => moveItemInArray(elenco, evento.previousIndex, evento.currentIndex));
  }

  protected sposta(indice: number, verso: -1 | 1): void {
    this.cambia((elenco) => moveItemInArray(elenco, indice, indice + verso));
  }

  protected dimensione(indice: number, valore: DimensioneBlocco): void {
    this.cambia((elenco) => (elenco[indice] = { ...elenco[indice], dimensione: valore }));
  }

  protected visibile(indice: number, valore: boolean): void {
    this.cambia((elenco) => (elenco[indice] = { ...elenco[indice], visibile: valore }));
  }

  /** «Fatto»: salva solo se qualcosa è cambiato. */
  protected async fine(): Promise<void> {
    const bozza = this.bozza();
    this.bozza.set(null);
    if (!bozza) {
      return;
    }
    const prima = layoutDa(this.disposti(), this.preferenze.layout());
    const dopo = layoutDa(bozza, this.preferenze.layout());
    if (JSON.stringify(prima) !== JSON.stringify(dopo)) {
      await this.preferenze.salva(dopo);
    }
  }

  /** «Ripristina» con la possibilità di annullare: torna alla disposizione salvata prima. */
  protected async ripristina(): Promise<void> {
    const prima = this.preferenze.layout();
    this.bozza.set(null);
    await this.preferenze.ripristina();
    if (prima) {
      const avviso = this.snackBar.open('Disposizione predefinita ripristinata', 'Annulla', {
        duration: 8000,
      });
      avviso.onAction().subscribe(() => void this.preferenze.salva(prima));
    }
  }

  private cambia(modifica: (elenco: BloccoDisposto[]) => void): void {
    const elenco = [...(this.bozza() ?? [])];
    modifica(elenco);
    this.bozza.set(elenco);
  }

  /** Scorciatoia Ctrl+K (Cmd+K su Mac) anche se il menu in uso non è la variante D. */
  @HostListener('document:keydown', ['$event'])
  protected tastiera(evento: KeyboardEvent): void {
    if (evento.key.toLowerCase() === 'k' && (evento.ctrlKey || evento.metaKey)) {
      evento.preventDefault();
      this.cerca();
    }
  }

  protected cerca(): void {
    const voci = filtraMenu(MENU, {
      permessi: this.profile.permissions(),
      funzionalita: this.abilitazioni.features(),
    });
    apriRicercaMenu(this.dialog, vociNavigabili(voci));
  }
}
