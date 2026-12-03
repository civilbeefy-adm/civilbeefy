import { Component, inject, input } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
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
  imports: [MatButtonModule, MatDividerModule, MatIconModule, MatMenuModule, RouterLink, RouterLinkActive],
  template: `
    <nav class="barra" aria-label="Menu principale">
      @for (g of voci(); track g.etichetta) {
        <button
          mat-button
          type="button"
          [matMenuTriggerFor]="tendina"
          [matMenuTriggerData]="{ gruppo: g }"
          [class.attivo]="contieneRotta(g, url())"
          [attr.aria-current]="contieneRotta(g, url()) ? 'true' : null"
        >
          <mat-icon aria-hidden="true">{{ g.icona }}</mat-icon>
          {{ g.etichetta }}
          <mat-icon iconPositionEnd aria-hidden="true">arrow_drop_down</mat-icon>
        </button>
      }
    </nav>

    <mat-menu #tendina="matMenu">
      <ng-template matMenuContent let-gruppo="gruppo">
        @for (r of righe(gruppo); track $index) {
          @if (r.tipo === 'titolo') {
            <mat-divider />
            <div class="titolo" role="presentation">{{ r.etichetta }}</div>
          } @else {
            <a
              mat-menu-item
              [routerLink]="r.voce.rotta"
              routerLinkActive
              ariaCurrentWhenActive="page"
              [routerLinkActiveOptions]="{ exact: !r.voce.prefisso }"
            >
              {{ r.voce.etichetta }}
              @if (r.voce.rotta === '/notifiche' && badgeNotifiche() > 0) {
                <span class="count">{{ badgeNotifiche() }}</span>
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
      padding: 4px 12px;
      background: var(--mat-sys-surface-container);
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .attivo {
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .titolo {
      padding: 8px 16px 4px;
      font: var(--mat-sys-label-large);
      color: var(--mat-sys-on-surface-variant);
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
