import { Component, inject } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { NotificheService } from '../../../core/notifiche/notifiche.service';

/** «Da fare»: ciò che richiede un'azione dell'utente adesso. */
@Component({
  selector: 'app-blocco-da-fare',
  imports: [MatIconModule, RouterLink],
  template: `
    @let conferme = notifiche.counts().toAcknowledge;
    @let daLeggere = notifiche.counts().unread;
    @if (conferme === 0 && daLeggere === 0) {
      <p class="tutto-ok" data-testid="da-fare-vuoto">
        <mat-icon aria-hidden="true">check_circle</mat-icon>
        Tutto in ordine: niente da confermare né da leggere.
      </p>
    } @else {
      <ul>
        @if (conferme > 0) {
          <li>
            <a routerLink="/notifiche" data-testid="ack-banner">
              <span class="numero">{{ conferme }}</span>
              <span class="testo">comunicazion{{ conferme === 1 ? 'e' : 'i' }} da confermare</span>
              <span class="azione">Conferma ora<mat-icon aria-hidden="true">chevron_right</mat-icon></span>
            </a>
          </li>
        }
        @if (daLeggere > 0) {
          <li>
            <a routerLink="/notifiche">
              <span class="numero">{{ daLeggere }}</span>
              <span class="testo">notific{{ daLeggere === 1 ? 'a' : 'he' }} da leggere</span>
              <span class="azione">Apri<mat-icon aria-hidden="true">chevron_right</mat-icon></span>
            </a>
          </li>
        }
      </ul>
    }
  `,
  styles: `
    ul {
      margin: 0;
      padding: 0;
      list-style: none;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    a {
      display: flex;
      align-items: center;
      gap: 12px;
      min-height: 48px;
      padding: 8px 12px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--app-warning-container);
      color: var(--app-on-warning-container);
      text-decoration: none;
    }
    li:nth-child(n + 2) a {
      background: var(--mat-sys-surface-container);
      color: var(--mat-sys-on-surface);
    }
    a:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 2px;
    }
    .numero {
      min-width: 28px;
      font: var(--mat-sys-title-large);
      font-stretch: 88%;
      font-variant-numeric: tabular-nums;
    }
    .testo {
      flex: 1;
      font: var(--mat-sys-body-medium);
    }
    .azione {
      display: flex;
      align-items: center;
      font: var(--mat-sys-label-large);
      white-space: nowrap;
    }
    .tutto-ok {
      display: flex;
      align-items: center;
      gap: 12px;
      margin: 0;
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-medium);
    }
    .tutto-ok mat-icon {
      color: var(--app-success);
    }
  `,
})
export class DaFareBlocco {
  protected readonly notifiche = inject(NotificheService);
}
