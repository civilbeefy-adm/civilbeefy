import { DOCUMENT } from '@angular/common';
import { Component, DestroyRef, computed, inject, input } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatRippleModule } from '@angular/material/core';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { filter, map } from 'rxjs';
import { VoceMenu } from './menu.config';
import { contieneRotta, vociMobili, vociNavigabili } from './menu.filter';
import { apriRicercaMenu } from './palette-comandi.dialog';

/** Classe sul `body` mentre la barra è visibile: alza i messaggi in basso sopra la barra. */
const CLASSE_BODY = 'con-navigazione-basso';

/**
 * Barra di navigazione in basso del telefono (voce 4.7b, M3 della revisione UI): le destinazioni
 * di tutti i giorni a portata di pollice. Le voci sono quelle del menu con la proprietà `mobile`,
 * già filtrate per permesso e piano; «Altro» apre la ricerca nel menu (la stessa di Ctrl K).
 */
@Component({
  selector: 'app-navigazione-basso',
  imports: [MatIconModule, MatRippleModule, RouterLink],
  template: `
    <nav aria-label="Navigazione rapida">
      @for (v of destinazioni(); track v.rotta) {
        @let attiva = contieneRotta(v, url());
        <a
          #link
          class="voce"
          [routerLink]="v.rotta"
          [attr.aria-current]="attiva ? 'page' : null"
          [class.attiva]="attiva"
        >
          <span class="pillola" matRipple [matRippleTrigger]="link" aria-hidden="true">
            <mat-icon>{{ v.mobile!.icona }}</mat-icon>
            @if (conteggio(v.rotta) > 0) {
              <span class="conteggio">{{ conteggio(v.rotta) }}</span>
            }
          </span>
          <span class="etichetta">{{ v.mobile!.etichetta }}</span>
          @if (conteggio(v.rotta) > 0) {
            <span class="solo-lettori">, {{ conteggio(v.rotta) }} da gestire</span>
          }
        </a>
      }
      <button
        #altro
        type="button"
        class="voce"
        aria-label="Altro: cerca una pagina"
        aria-haspopup="dialog"
        (click)="cerca()"
        data-testid="navigazione-altro"
      >
        <span class="pillola" matRipple [matRippleTrigger]="altro" aria-hidden="true">
          <mat-icon>search</mat-icon>
        </span>
        <span class="etichetta">Altro</span>
      </button>
    </nav>
  `,
  styles: `
    :host {
      display: block;
      position: relative;
      z-index: 2;
      background: var(--mat-sys-surface-container);
      border-top: 1px solid var(--mat-sys-outline-variant);
      /* Barra dei gesti di Android e iPhone: lo spazio si aggiunge sotto, le voci restano alte 64px. */
      padding: 0 var(--app-safe-right) var(--app-safe-bottom) var(--app-safe-left);
    }
    nav {
      display: flex;
      height: 64px;
    }
    .voce {
      flex: 1 1 0;
      min-width: 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 4px;
      padding: 0 2px;
      border: 0;
      background: none;
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-label-medium);
      text-decoration: none;
      cursor: pointer;
      touch-action: manipulation;
      -webkit-tap-highlight-color: transparent;
    }
    .voce:focus-visible {
      outline: none;
    }
    .voce:focus-visible .pillola {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 2px;
    }
    .pillola {
      position: relative;
      display: grid;
      place-items: center;
      width: 56px;
      height: 32px;
      border-radius: var(--mat-sys-corner-full);
      overflow: visible;
      transition: background-color 0.2s cubic-bezier(0.22, 1, 0.36, 1);
    }
    .voce:hover .pillola {
      background: color-mix(in srgb, var(--mat-sys-on-surface) 8%, transparent);
    }
    .voce.attiva {
      color: var(--mat-sys-on-surface);
      font-weight: 700;
    }
    .voce.attiva .pillola {
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .etichetta {
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .conteggio {
      position: absolute;
      top: -4px;
      left: calc(50% + 6px);
      min-width: 18px;
      height: 18px;
      padding: 0 5px;
      box-sizing: border-box;
      border-radius: 9px;
      background: var(--mat-sys-tertiary);
      color: var(--mat-sys-on-tertiary);
      font: var(--mat-sys-label-small);
      line-height: 18px;
      font-variant-numeric: tabular-nums;
      text-align: center;
      box-shadow: 0 0 0 2px var(--mat-sys-surface-container);
    }
    @media (prefers-reduced-motion: reduce) {
      .pillola {
        transition: none;
      }
    }
  `,
})
export class NavigazioneBassoComponent {
  /** Menu già filtrato per permessi e piano (lo stesso della barra laterale). */
  readonly voci = input.required<VoceMenu[]>();
  /** Numeri da gestire per rotta (gli stessi pallini del menu). */
  readonly badgeVoci = input<Record<string, number>>({});

  protected readonly destinazioni = computed(() => vociMobili(this.voci()));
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

  constructor() {
    const body = inject(DOCUMENT).body;
    body.classList.add(CLASSE_BODY);
    inject(DestroyRef).onDestroy(() => body.classList.remove(CLASSE_BODY));
  }

  protected conteggio(rotta: string | undefined): number {
    return rotta ? (this.badgeVoci()[rotta] ?? 0) : 0;
  }

  protected cerca(): void {
    apriRicercaMenu(this.dialog, vociNavigabili(this.voci()));
  }
}
