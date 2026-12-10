import { Component, inject } from '@angular/core';
import { MatBadgeModule } from '@angular/material/badge';
import { MatButtonModule } from '@angular/material/button';
import { MatDividerModule } from '@angular/material/divider';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatTabsModule } from '@angular/material/tabs';
import { MatToolbarModule } from '@angular/material/toolbar';
import { RouterLink, RouterOutlet } from '@angular/router';
import { LogoComponent } from '../../core/branding/logo.component';
import { SelettoreTemaComponent } from '../../core/tema/selettore-tema.component';
import { NotificheConsoleComponent } from './notifiche-console.component';
import { SelettoreVersioneComponent } from './selettore-versione.component';
import { ConsoleAuthService } from './console-auth.service';
import { iniziali, navigazioneConsole } from './console-nav';

/** Variante 2 della console: intestazione su due livelli (marchio e utente, poi schede delle sezioni). */
@Component({
  selector: 'app-console-shell-header',
  host: { class: 'console' },
  imports: [
    LogoComponent,
    MatBadgeModule,
    MatButtonModule,
    MatDividerModule,
    MatIconModule,
    MatMenuModule,
    MatTabsModule,
    MatToolbarModule,
    RouterLink,
    RouterOutlet,
    SelettoreTemaComponent,
    SelettoreVersioneComponent,
    NotificheConsoleComponent,
  ],
  template: `
    <header class="testata">
      <mat-toolbar class="alto">
        <a [routerLink]="base" class="brand">
          <app-logo />
          <span class="area">Console di piattaforma</span>
        </a>
        <span class="spacer"></span>
        <app-notifiche-console />
        <app-selettore-versione />
        <app-selettore-tema />
        <button
          mat-button
          class="utente"
          [matMenuTriggerFor]="menuUtente"
          data-testid="console-admin"
          aria-label="Menu dell'amministratore"
        >
          <span class="avatar" aria-hidden="true">{{ sigla }}</span>
          <span class="nome">{{ auth.name() }}</span>
          <mat-icon iconPositionEnd>arrow_drop_down</mat-icon>
        </button>
        <mat-menu #menuUtente="matMenu" xPosition="before">
          <div class="menu-intestazione">
            <mat-icon>shield_person</mat-icon>
            <span>Amministratore di piattaforma</span>
          </div>
          <mat-divider />
          <button mat-menu-item (click)="auth.logout()" data-testid="console-logout">
            <mat-icon>logout</mat-icon>
            <span>Esci</span>
          </button>
        </mat-menu>
      </mat-toolbar>
      <nav mat-tab-nav-bar [tabPanel]="pannello" class="schede" aria-label="Sezioni della console">
        @for (v of voci; track v.testid) {
          <a
            mat-tab-link
            [routerLink]="v.percorso"
            [active]="attiva(v)"
            [attr.data-testid]="v.testid"
          >
            <mat-icon class="icona-scheda">{{ v.icona }}</mat-icon>{{ v.etichetta }}
          </a>
        }
      </nav>
    </header>
    <mat-tab-nav-panel #pannello>
      <main><router-outlet /></main>
    </mat-tab-nav-panel>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      min-height: 100vh;
    }
    .testata {
      position: sticky;
      top: 0;
      z-index: 10;
      background: var(--mat-sys-surface);
      border-bottom: 3px solid var(--mat-sys-tertiary);
    }
    .alto {
      gap: 8px;
      background: transparent;
    }
    .brand {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 2px;
      color: inherit;
      text-decoration: none;
    }
    app-logo {
      --logo-size: 32px;
    }
    .area {
      font: var(--mat-sys-label-small);
      padding: 1px 8px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-tertiary);
      color: var(--mat-sys-on-tertiary);
    }
    .spacer {
      flex: 1;
    }
    .avatar {
      display: inline-grid;
      place-items: center;
      width: 28px;
      height: 28px;
      margin-right: 8px;
      border-radius: 50%;
      background: var(--mat-sys-primary);
      color: var(--mat-sys-on-primary);
      font: var(--mat-sys-label-medium);
    }
    .menu-intestazione {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 12px 16px;
      font: var(--mat-sys-body-medium);
    }
    .schede {
      padding: 0 16px;
    }
    .icona-scheda {
      margin-right: 8px;
    }
    @media (max-width: 599.98px) {
      .nome {
        display: none;
      }
    }
  `,
})
export class ConsoleShellHeaderComponent {
  readonly auth = inject(ConsoleAuthService);
  private readonly nav = navigazioneConsole();
  readonly base = this.nav.base;
  readonly voci = this.nav.voci;
  readonly attiva = this.nav.attiva;
  get sigla(): string {
    return iniziali(this.auth.name());
  }
}
