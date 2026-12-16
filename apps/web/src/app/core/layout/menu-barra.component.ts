import { Component, inject, input } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatDividerModule } from '@angular/material/divider';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { filter, map } from 'rxjs';
import { VoceMenu } from './menu.config';
import { contieneRotta, righeGruppo } from './menu.filter';

/** Variante B: barra orizzontale sotto la testata, un menu a tendina per ogni gruppo. */
@Component({
  selector: 'app-menu-barra',
  imports: [MatDividerModule, MatIconModule, MatMenuModule, RouterLink, RouterLinkActive],
  template: `
    <nav class="barra" aria-label="Menu principale">
      @for (g of voci(); track g.etichetta) {
        @if (!g.figli) {
          <a
            class="gruppo"
            [routerLink]="g.rotta"
            routerLinkActive="attivo"
            ariaCurrentWhenActive="page"
            [routerLinkActiveOptions]="{ exact: !g.prefisso }"
          >
            <mat-icon aria-hidden="true">{{ g.icona }}</mat-icon>
            <span>{{ g.etichetta }}</span>
          </a>
        } @else {
          <button
            type="button"
            class="gruppo"
            [matMenuTriggerFor]="tendina"
            [matMenuTriggerData]="{ gruppo: g }"
            [class.attivo]="contieneRotta(g, url())"
            [attr.aria-current]="contieneRotta(g, url()) ? 'true' : null"
          >
            <mat-icon aria-hidden="true">{{ g.icona }}</mat-icon>
            <span>{{ g.etichetta }}</span>
            <mat-icon class="freccia" aria-hidden="true">arrow_drop_down</mat-icon>
          </button>
        }
      }
    </nav>

    <mat-menu #tendina="matMenu">
      <ng-template matMenuContent let-gruppo="gruppo">
        <div class="intestazione" role="presentation">
          <mat-icon aria-hidden="true">{{ gruppo.icona }}</mat-icon>
          {{ gruppo.etichetta }}
        </div>
        <mat-divider />
        @for (r of righe(gruppo); track $index) {
          @if (r.tipo === 'titolo') {
            <div class="titolo" role="presentation">{{ r.etichetta }}</div>
          } @else {
            <a
              mat-menu-item
              [routerLink]="r.voce.rotta"
              routerLinkActive="corrente"
              ariaCurrentWhenActive="page"
              [routerLinkActiveOptions]="{ exact: !r.voce.prefisso }"
            >
              {{ r.voce.etichetta }}
              @if (r.voce.rotta === '/notifiche' && badgeNotifiche() > 0) {
                <span class="count">{{ badgeNotifiche() }}</span>
              } @else if (conteggioVoce(r.voce.rotta) > 0) {
                <span class="count">{{ conteggioVoce(r.voce.rotta) }}</span>
              }
            </a>
          }
        }
      </ng-template>
    </mat-menu>
  `,
  styles: `
    .barra {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
      padding: 6px 12px;
      background: var(--mat-sys-inverse-surface);
      color: var(--mat-sys-inverse-on-surface);
    }
    .gruppo {
      text-decoration: none;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 8px 8px 8px 12px;
      border: 0;
      border-radius: var(--mat-sys-corner-small);
      background: none;
      color: inherit;
      font: var(--mat-sys-label-large);
      cursor: pointer;
    }
    .gruppo mat-icon {
      font-size: 20px;
      height: 20px;
      width: 20px;
    }
    .freccia {
      opacity: 0.75;
      margin-left: -4px;
    }
    .gruppo:hover {
      background: color-mix(in srgb, var(--mat-sys-inverse-on-surface) 12%, transparent);
    }
    .gruppo:focus-visible {
      outline: 2px solid var(--mat-sys-inverse-primary);
    }
    /* Gruppo della pagina corrente: pillola chiara con barra di accento sotto. */
    .gruppo.attivo {
      background: var(--mat-sys-surface);
      color: var(--mat-sys-on-surface);
      box-shadow: inset 0 -3px 0 var(--mat-sys-tertiary);
    }
    .intestazione {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 12px 16px;
      font: var(--mat-sys-title-small);
    }
    .titolo {
      padding: 12px 16px 4px;
      font: var(--mat-sys-title-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .corrente {
      background: var(--mat-sys-secondary-container);
      font-weight: 600;
    }
    .count {
      margin-left: 8px;
      padding: 2px 6px;
      background: var(--mat-sys-tertiary);
      color: var(--mat-sys-on-tertiary);
      border-radius: var(--mat-sys-corner-full);
      font: var(--mat-sys-label-medium);
    }
  `,
})
export class MenuBarraComponent {
  readonly voci = input.required<VoceMenu[]>();
  readonly badgeNotifiche = input(0);
  /** Pallini con un numero su altre voci, per rotta (es. ore da verificare, voce 1.12f). */
  readonly badgeVoci = input<Record<string, number>>({});

  protected conteggioVoce(rotta: string | undefined): number {
    return rotta ? (this.badgeVoci()[rotta] ?? 0) : 0;
  }

  protected readonly contieneRotta = contieneRotta;
  protected readonly righe = righeGruppo;
  private readonly router = inject(Router);
  protected readonly url = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );
}
