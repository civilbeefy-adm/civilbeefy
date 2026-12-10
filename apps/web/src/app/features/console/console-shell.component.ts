import { Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatToolbarModule } from '@angular/material/toolbar';
import { RouterLink, RouterOutlet } from '@angular/router';
import { BrandingService } from '../../core/branding/branding.service';
import { LogoComponent } from '../../core/branding/logo.component';
import { SelettoreTemaComponent } from '../../core/tema/selettore-tema.component';
import { NotificheConsoleComponent } from './notifiche-console.component';
import { SelettoreVersioneComponent } from './selettore-versione.component';
import { ConsoleAuthService } from './console-auth.service';

/** Cornice della console di piattaforma: separata dall'app delle aziende. */
@Component({
  selector: 'app-console-shell',
  host: { class: 'console' },
  imports: [
    LogoComponent,
    MatButtonModule,
    MatIconModule,
    MatToolbarModule,
    RouterLink,
    RouterOutlet,
    SelettoreTemaComponent,
    SelettoreVersioneComponent,
    NotificheConsoleComponent,
  ],
  template: `
    <mat-toolbar class="topbar">
      <a routerLink="/console" class="brand">
        <app-logo />
        <span class="area">Console di piattaforma</span>
      </a>
      <a mat-button routerLink="/console" data-testid="nav-aziende"
        ><mat-icon>business</mat-icon>Aziende</a
      >
      <a mat-button routerLink="/console/dashboard" data-testid="nav-dashboard"
        ><mat-icon>monitoring</mat-icon>Dashboard</a
      >
      <a mat-button routerLink="/console/costi" data-testid="nav-costi"
        ><mat-icon>payments</mat-icon>Costi</a
      >
      <a mat-button routerLink="/console/preventivo" data-testid="nav-preventivo"
        ><mat-icon>request_quote</mat-icon>Preventivo</a
      >
      <a mat-button routerLink="/console/errori" data-testid="nav-errori"
        ><mat-icon>bug_report</mat-icon>Errori</a
      >
      <span class="spacer"></span>
      <span class="admin" data-testid="console-admin"
        ><mat-icon>shield_person</mat-icon>{{ auth.name() }}</span
      >
      <app-notifiche-console />
      <app-selettore-versione />
      <app-selettore-tema />
      <button mat-button (click)="auth.logout()" data-testid="console-logout">
        <mat-icon>logout</mat-icon>Esci
      </button>
    </mat-toolbar>
    <main><router-outlet /></main>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      min-height: 100vh;
    }
    .topbar {
      gap: 8px;
      background: var(--mat-sys-surface);
      border-bottom: 3px solid var(--mat-sys-tertiary);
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
    .admin {
      display: flex;
      align-items: center;
      gap: 6px;
      font: var(--mat-sys-body-medium);
    }
  `,
})
export class ConsoleShellComponent {
  readonly auth = inject(ConsoleAuthService);
  readonly branding = inject(BrandingService);
}

/** Console non disponibile (app desktop o installazione senza console). */
@Component({
  selector: 'app-console-unavailable',
  imports: [MatButtonModule, RouterLink],
  template: `
    <div class="centered">
      <p>
        La console di piattaforma è disponibile solo dal browser, sul server di amministrazione.
      </p>
      <a mat-button routerLink="/">Torna all'applicazione</a>
    </div>
  `,
})
export class ConsoleUnavailablePage {}
