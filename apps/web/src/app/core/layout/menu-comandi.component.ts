import { NgTemplateOutlet } from '@angular/common';
import { Component, HostListener, inject, input, output, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { filter, map } from 'rxjs';
import { VoceMenu } from './menu.config';
import { contieneRotta, idVoce, vociNavigabili } from './menu.filter';
import { apriRicercaMenu } from './palette-comandi.dialog';

/**
 * Variante D: barra laterale chiara e sobria, con ricerca rapida (Ctrl+K), gruppi a fisarmonica con
 * icona in un riquadro tonale e voce attiva evidenziata. Si può ridurre alle sole icone (`ridotto`): un
 * clic su un gruppo la riespande aprendolo. Il profilo non è qui ma nella testata, in alto a destra.
 * Solo CSS proprio e colori del tema (segue il marchio del cliente).
 */
@Component({
  selector: 'app-menu-comandi',
  host: { '[class.ridotto]': 'ridotto()' },
  imports: [NgTemplateOutlet, MatIconModule, MatTooltipModule, RouterLink, RouterLinkActive],
  template: `
    <div class="testata">
      <button
        type="button"
        class="cerca"
        (click)="cerca()"
        data-testid="menu-cerca"
        [matTooltip]="ridotto() ? 'Cerca o vai a… (Ctrl K)' : ''"
        matTooltipPosition="right"
      >
        <mat-icon aria-hidden="true">search</mat-icon>
        @if (!ridotto()) {
          <span class="etichetta">Cerca…</span>
          <kbd aria-hidden="true">Ctrl K</kbd>
        }
        <span class="solo-lettori">Cerca una pagina, scorciatoia Ctrl K</span>
      </button>
      @if (riducibile()) {
        <button
          type="button"
          class="riduci"
          (click)="alterna.emit()"
          [attr.aria-expanded]="!ridotto()"
          [attr.aria-label]="ridotto() ? 'Espandi il menu' : 'Riduci il menu a icone'"
          [matTooltip]="ridotto() ? 'Espandi il menu' : 'Riduci il menu a icone'"
          matTooltipPosition="right"
          data-testid="menu-riduci"
        >
          <mat-icon aria-hidden="true">{{
            ridotto() ? 'left_panel_open' : 'left_panel_close'
          }}</mat-icon>
        </button>
      }
    </div>

    <nav aria-label="Menu principale" class="menu">
      <ng-container *ngTemplateOutlet="livello; context: { $implicit: voci() }" />
    </nav>

    <ng-template #livello let-elenco>
      @for (v of elenco; track v.etichetta) {
        @if (v.figli) {
          <button
            type="button"
            class="gruppo"
            [class.attivo]="!aperto(v) && contieneRotta(v, url())"
            [attr.aria-expanded]="aperto(v) && !ridotto()"
            [attr.aria-controls]="ridotto() ? null : 'menu-d-' + idDi(v)"
            [matTooltip]="ridotto() ? v.etichetta : ''"
            matTooltipPosition="right"
            (click)="clicGruppo(v)"
          >
            <span class="riquadro" aria-hidden="true"
              ><mat-icon>{{ v.icona }}</mat-icon></span
            >
            @if (!ridotto()) {
              <span class="testo">{{ v.etichetta }}</span>
              <mat-icon class="freccia" aria-hidden="true">expand_more</mat-icon>
            }
          </button>
          @if (aperto(v) && !ridotto()) {
            <div
              [id]="'menu-d-' + idDi(v)"
              role="group"
              [attr.aria-label]="v.etichetta"
              class="figli"
            >
              <ng-container *ngTemplateOutlet="livello; context: { $implicit: v.figli }" />
            </div>
          }
        } @else {
          <a
            class="voce"
            [routerLink]="v.rotta"
            routerLinkActive="corrente"
            ariaCurrentWhenActive="page"
            [routerLinkActiveOptions]="{ exact: !v.prefisso }"
            [matTooltip]="ridotto() ? v.etichetta : ''"
            matTooltipPosition="right"
            [attr.aria-label]="ridotto() ? v.etichetta : null"
            (click)="scelta.emit()"
          >
            @if (v.icona) {
              <span class="riquadro" aria-hidden="true"
                ><mat-icon>{{ v.icona }}</mat-icon></span
              >
            }
            @if (!ridotto()) {
              <span class="testo">{{ v.etichetta }}</span>
            }
            @if (v.rotta === '/notifiche' && badgeNotifiche() > 0) {
              <span class="conteggio" [class.puntino]="ridotto()">{{
                ridotto() ? '' : badgeNotifiche()
              }}</span>
            } @else if (conteggioVoce(v.rotta) > 0) {
              <span class="conteggio" [class.puntino]="ridotto()">{{
                ridotto() ? '' : conteggioVoce(v.rotta)
              }}</span>
            }
          </a>
        }
      }
    </ng-template>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 12px;
      min-height: 100%;
      box-sizing: border-box;
      padding: 16px 12px 12px;
      padding-left: calc(12px + var(--app-safe-left));
      padding-bottom: calc(12px + var(--app-safe-bottom));
      background: var(--mat-sys-surface-container-lowest);
      color: var(--mat-sys-on-surface);
    }
    button,
    a {
      font-family: inherit;
    }
    .solo-lettori {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }
    .cerca {
      display: flex;
      align-items: center;
      gap: 10px;
      min-height: 36px;
      padding: 0 10px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface-container-low);
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-medium);
      cursor: pointer;
      transition:
        border-color 0.15s,
        background 0.15s;
    }
    .cerca:hover {
      border-color: var(--mat-sys-outline);
      background: var(--mat-sys-surface-container);
    }
    .cerca mat-icon {
      font-size: 20px;
      width: 20px;
      height: 20px;
    }
    .etichetta {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-align: left;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    kbd {
      padding: 1px 6px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-extra-small);
      background: var(--mat-sys-surface);
      font: var(--mat-sys-label-small);
    }
    .menu {
      display: flex;
      flex-direction: column;
      gap: 2px;
      flex: 1;
    }
    .gruppo,
    .voce {
      display: flex;
      align-items: center;
      gap: 12px;
      width: 100%;
      min-height: 36px;
      box-sizing: border-box;
      padding: 0 10px;
      border: 0;
      border-radius: var(--mat-sys-corner-medium);
      background: none;
      color: var(--mat-sys-on-surface);
      font: var(--mat-sys-label-large);
      text-align: left;
      text-decoration: none;
      cursor: pointer;
      transition:
        background 0.15s,
        color 0.15s;
    }
    .gruppo:hover,
    .voce:hover {
      background: var(--mat-sys-surface-container-high);
    }
    .gruppo:focus-visible,
    .voce:focus-visible,
    .cerca:focus-visible,
    .esci:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 2px;
    }
    .riquadro {
      display: grid;
      place-items: center;
      flex: none;
      width: 28px;
      height: 28px;
      border-radius: var(--mat-sys-corner-small);
      background: var(--mat-sys-surface-container-high);
      color: var(--mat-sys-on-surface-variant);
      transition:
        background 0.15s,
        color 0.15s;
    }
    .riquadro mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
    .gruppo.attivo .riquadro,
    .gruppo[aria-expanded='true'] .riquadro {
      background: var(--mat-sys-primary);
      color: var(--mat-sys-on-primary);
    }
    .testo {
      flex: 1;
    }
    .freccia {
      font-size: 20px;
      width: 20px;
      height: 20px;
      color: var(--mat-sys-on-surface-variant);
      transition: transform 0.2s cubic-bezier(0.22, 1, 0.36, 1);
    }
    .gruppo[aria-expanded='true'] .freccia {
      transform: rotate(180deg);
    }
    .figli {
      display: flex;
      flex-direction: column;
      gap: 2px;
      margin: 2px 0 6px 24px;
      padding-left: 12px;
      border-left: 1px solid var(--mat-sys-outline-variant);
    }
    .voce {
      min-height: 36px;
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-medium);
    }
    .voce.corrente {
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
      font: var(--mat-sys-label-large);
    }
    .voce.corrente::before {
      content: '';
      flex: none;
      width: 6px;
      height: 6px;
      margin-right: -4px;
      border-radius: 50%;
      background: var(--mat-sys-tertiary);
    }
    .conteggio {
      min-width: 20px;
      padding: 0 6px;
      border-radius: 10px;
      background: var(--mat-sys-tertiary);
      color: var(--mat-sys-on-tertiary);
      font: var(--mat-sys-label-small);
      font-variant-numeric: tabular-nums;
      text-align: center;
    }
    .testata {
      display: flex;
      gap: 6px;
    }
    .testata .cerca {
      flex: 1;
      min-width: 0;
    }
    .riduci {
      display: grid;
      place-items: center;
      flex: none;
      width: 40px;
      height: 40px;
      border: 0;
      border-radius: var(--mat-sys-corner-medium);
      background: none;
      color: var(--mat-sys-on-surface-variant);
      cursor: pointer;
      transition: background 0.15s;
    }
    .riduci:hover {
      background: var(--mat-sys-surface-container-high);
    }
    .riduci:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 2px;
    }
    /* Barra ridotta: solo icone centrate, testata in colonna. */
    :host(.ridotto) {
      padding-inline: 8px;
      padding-left: calc(8px + var(--app-safe-left));
    }
    :host(.ridotto) .testata {
      flex-direction: column;
    }
    :host(.ridotto) .testata .cerca,
    :host(.ridotto) .riduci {
      flex: none;
      width: 100%;
      justify-content: center;
      padding: 0;
    }
    :host(.ridotto) .gruppo,
    :host(.ridotto) .voce {
      position: relative;
      justify-content: center;
      padding: 0;
    }
    .conteggio.puntino {
      position: absolute;
      top: 4px;
      right: 8px;
      min-width: 0;
      width: 10px;
      height: 10px;
      padding: 0;
    }
    @media (prefers-reduced-motion: reduce) {
      * {
        transition: none !important;
      }
    }
  `,
})
export class MenuComandiComponent {
  readonly voci = input.required<VoceMenu[]>();
  readonly badgeNotifiche = input(0);
  /** Pallini con un numero su altre voci, per rotta (es. ore da verificare, voce 1.12f). */
  readonly badgeVoci = input<Record<string, number>>({});

  protected conteggioVoce(rotta: string | undefined): number {
    return rotta ? (this.badgeVoci()[rotta] ?? 0) : 0;
  }
  /** Barra ridotta alle sole icone. */
  readonly ridotto = input(false);
  /** Mostra il pulsante per ridurre/espandere (non sul telefono, dove il menu è a scomparsa). */
  readonly riducibile = input(false);
  /** Emesso quando si sceglie una voce (il menu a scomparsa si chiude). */
  readonly scelta = output<void>();
  /** Richiesta di ridurre o espandere la barra. */
  readonly alterna = output<void>();

  protected readonly contieneRotta = contieneRotta;
  private readonly dialog = inject(MatDialog);
  private readonly router = inject(Router);
  protected readonly url = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );
  /** Scelte esplicite dell'utente; finché manca, un gruppo è aperto se contiene la pagina corrente. */
  private readonly scelte = signal<Record<string, boolean>>({});

  protected aperto(v: VoceMenu): boolean {
    return this.scelte()[v.etichetta] ?? contieneRotta(v, this.url());
  }

  /** Nella barra ridotta un gruppo la espande aprendo quel gruppo; altrimenti lo apre o lo chiude. */
  protected clicGruppo(v: VoceMenu): void {
    if (this.ridotto()) {
      this.scelte.update((s) => ({ ...s, [v.etichetta]: true }));
      this.alterna.emit();
      return;
    }
    this.scelte.update((s) => ({ ...s, [v.etichetta]: !this.aperto(v) }));
  }

  protected readonly idDi = idVoce;

  /** Scorciatoia Ctrl+K (Cmd+K su Mac) da qualunque punto della pagina. */
  @HostListener('document:keydown', ['$event'])
  protected tastiera(evento: KeyboardEvent): void {
    if (evento.key.toLowerCase() === 'k' && (evento.ctrlKey || evento.metaKey)) {
      evento.preventDefault();
      this.cerca();
    }
  }

  protected cerca(): void {
    apriRicercaMenu(this.dialog, vociNavigabili(this.voci()));
  }
}
