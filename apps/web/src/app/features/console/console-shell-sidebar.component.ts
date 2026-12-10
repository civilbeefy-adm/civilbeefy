import { Component, effect, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { BreakpointObserver } from '@angular/cdk/layout';
import { MatButtonModule } from '@angular/material/button';
import { MatDividerModule } from '@angular/material/divider';
import { MatIconModule } from '@angular/material/icon';
import { MatListModule } from '@angular/material/list';
import { MatSidenavModule } from '@angular/material/sidenav';
import { MatToolbarModule } from '@angular/material/toolbar';
import { RouterLink, RouterOutlet } from '@angular/router';
import { map } from 'rxjs';
import { LogoComponent } from '../../core/branding/logo.component';
import { SelettoreTemaComponent } from '../../core/tema/selettore-tema.component';
import { NotificheConsoleComponent } from './notifiche-console.component';
import { SelettoreVersioneComponent } from './selettore-versione.component';
import { ConsoleAuthService } from './console-auth.service';
import { navigazioneConsole } from './console-nav';

/** Variante 1 della console: barra laterale fissa con le sezioni; su schermi stretti si apre da un pulsante. */
@Component({
  selector: 'app-console-shell-sidebar',
  host: { class: 'console' },
  imports: [
    LogoComponent,
    MatButtonModule,
    MatDividerModule,
    MatIconModule,
    MatListModule,
    MatSidenavModule,
    MatToolbarModule,
    RouterLink,
    RouterOutlet,
    SelettoreTemaComponent,
    SelettoreVersioneComponent,
    NotificheConsoleComponent,
  ],
  template: `
    <mat-sidenav-container class="contenitore">
      <mat-sidenav
        #menu
        class="laterale"
        [mode]="stretto() ? 'over' : 'side'"
        [opened]="aperta()"
        (openedChange)="aperta.set($event)"
        [fixedInViewport]="true"
      >
        <a [routerLink]="base" class="brand">
          <app-logo />
          <span class="area">Console</span>
        </a>
        <mat-divider />
        <mat-nav-list>
          @for (v of voci; track v.testid) {
            <a
              mat-list-item
              [routerLink]="v.percorso"
              [activated]="attiva(v)"
              [attr.data-testid]="v.testid"
              (click)="stretto() && menu.close()"
            >
              <mat-icon matListItemIcon>{{ v.icona }}</mat-icon>
              <span matListItemTitle>{{ v.etichetta }}</span>
            </a>
          }
        </mat-nav-list>
        <div class="spazio"></div>
        <mat-divider />
        <div class="utente">
          <div class="admin" data-testid="console-admin">
            <mat-icon>shield_person</mat-icon>
            <span>{{ auth.name() }}</span>
          </div>
          <app-selettore-versione />
          <div class="azioni">
            <app-selettore-tema />
            <button mat-button (click)="auth.logout()" data-testid="console-logout">
              <mat-icon>logout</mat-icon>Esci
            </button>
          </div>
        </div>
      </mat-sidenav>
      <mat-sidenav-content>
        <mat-toolbar class="barra">
          <button
            mat-icon-button
            (click)="menu.toggle()"
            [attr.aria-label]="aperta() ? 'Chiudi il menu' : 'Apri il menu'"
            [attr.aria-expanded]="aperta()"
            data-testid="nav-toggle"
          >
            <mat-icon>{{ aperta() ? 'menu_open' : 'menu' }}</mat-icon>
          </button>
          @if (!aperta()) {
            <span class="area">Console di piattaforma</span>
          }
          <span class="spazio"></span>
          <app-notifiche-console />
        </mat-toolbar>
        <main><router-outlet /></main>
      </mat-sidenav-content>
    </mat-sidenav-container>
  `,
  styles: `
    :host {
      display: block;
      min-height: 100vh;
    }
    .contenitore {
      min-height: 100vh;
      background: var(--mat-sys-surface);
    }
    .laterale {
      width: 248px;
      display: flex;
      flex-direction: column;
      border-right: 3px solid var(--mat-sys-tertiary);
    }
    .laterale ::ng-deep .mat-drawer-inner-container {
      display: flex;
      flex-direction: column;
    }
    .brand {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 2px;
      padding: 16px;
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
    mat-nav-list {
      padding: 8px;
    }
    .spazio {
      flex: 1;
    }
    .utente {
      padding: 12px 16px 16px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .admin {
      display: flex;
      align-items: center;
      gap: 8px;
      font: var(--mat-sys-body-medium);
      overflow-wrap: anywhere;
    }
    .azioni {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .barra {
      gap: 12px;
      min-height: 48px;
      height: 48px;
      background: var(--mat-sys-surface);
    }
  `,
})
export class ConsoleShellSidebarComponent {
  readonly auth = inject(ConsoleAuthService);
  private readonly nav = navigazioneConsole();
  readonly base = this.nav.base;
  readonly voci = this.nav.voci;
  readonly attiva = this.nav.attiva;
  /** Barra laterale aperta: all'inizio sì sugli schermi larghi, no su quelli stretti. */
  readonly aperta = signal(true);
  readonly stretto = toSignal(
    inject(BreakpointObserver)
      .observe('(max-width: 959.98px)')
      .pipe(map((s) => s.matches)),
    { initialValue: false },
  );

  constructor() {
    effect(() => this.aperta.set(!this.stretto()));
  }
}
