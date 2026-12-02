import { BreakpointObserver } from '@angular/cdk/layout';
import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDividerModule } from '@angular/material/divider';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatListModule } from '@angular/material/list';
import { MatMenuModule } from '@angular/material/menu';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatSidenavModule } from '@angular/material/sidenav';
import { MatToolbarModule } from '@angular/material/toolbar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { map } from 'rxjs';
import { AllegatiService } from '../allegati/allegati.service';
import { AutenticazioneService } from '../autenticazione/autenticazione.service';
import { LogoutService } from '../autenticazione/logout.service';
import { isPackagedDesktopApp } from '../platform';
import { BrandingService } from '../branding/branding.service';
import { LogoComponent } from '../branding/logo.component';
import { SelettoreTemaComponent } from '../tema/selettore-tema.component';
import { AbilitazioniService } from '../abilitazioni/abilitazioni.service';
import { CampanellaNotificheComponent } from '../notifiche/campanella-notifiche.component';
import { NotificheService } from '../notifiche/notifiche.service';
import { ProfiloService, ROLE_LABELS } from '../profilo/profilo.service';
import { ConflittiDialog } from '../sincronizzazione/conflitti-dialog';
import { SincronizzazioneService } from '../sincronizzazione/sincronizzazione.service';

/** Voce del menu laterale, mostrata solo se l'utente ha il permesso e il piano la include. */
interface NavItem {
  label: string;
  icon: string;
  link: string;
  permission?: string;
  feature?: string;
  exact?: boolean;
}

const NAV: NavItem[] = [
  { label: 'Home', icon: 'home', link: '/', exact: true },
  // Le voci di un'entità di dominio si aggiungono qui, con il permesso di lettura.
  { label: 'Notifiche', icon: 'notifications', link: '/notifiche' },
  { label: 'Comunicazioni', icon: 'campaign', link: '/comunicazioni', permission: 'notifications:send' },
  { label: 'Utenti', icon: 'manage_accounts', link: '/utenti', permission: 'users:manage' },
  { label: 'Assistente', icon: 'smart_toy', link: '/assistente', permission: 'assistant:use', feature: 'aiAssistant' },
];

/**
 * Layout principale (pensato per il PC): barra superiore con logo, azienda, notifiche e menu
 * utente; menu laterale fisso. Su schermi stretti il menu diventa a scomparsa.
 */
@Component({
  selector: 'app-shell',
  imports: [
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    MatButtonModule,
    MatDividerModule,
    MatIconModule,
    MatListModule,
    MatMenuModule,
    MatSidenavModule,
    MatToolbarModule,
    MatTooltipModule,
    CampanellaNotificheComponent,
    LogoComponent,
    SelettoreTemaComponent,
  ],
  template: `
    <mat-toolbar class="topbar">
      @if (handset()) {
        <button mat-icon-button (click)="drawer.toggle()" aria-label="Menu"><mat-icon>menu</mat-icon></button>
      }
      <a routerLink="/" class="brand">
        <app-logo />
      </a>
      <span class="spacer"></span>
      @if (profile.me()?.tenant; as tenant) {
        <span class="tenant" data-testid="tenant">{{ tenant.name }}</span>
      }
      @if (sync.conflicts() > 0) {
        <button
          mat-button
          class="conflicts"
          (click)="openConflicts()"
          data-testid="conflicts"
          [attr.aria-label]="sync.conflicts() + ' modifiche in conflitto da risolvere'"
        >
          <mat-icon aria-hidden="true">warning</mat-icon>
          {{ sync.conflicts() }} da risolvere
        </button>
      }
      @if (sync.pending() > 0) {
        <button
          type="button"
          class="pending-changes"
          matTooltip="Modifiche non ancora inviate al server: tocca per riprovare"
          [attr.aria-label]="sync.pending() + ' modifiche non ancora inviate al server, tocca per riprovare'"
          data-testid="pending-changes"
          (click)="riprovaInvio()"
        >
          <mat-icon aria-hidden="true">cloud_off</mat-icon>
          {{ sync.pending() }}
        </button>
      }
      <app-selettore-tema />
      <app-notification-bell />
      <button mat-button [matMenuTriggerFor]="userMenu" class="user" data-testid="user-menu">
        <mat-icon>account_circle</mat-icon>
        <span class="user-name">{{ displayName() }}</span>
      </button>
      <mat-menu #userMenu="matMenu" xPosition="before">
        <div class="menu-header">
          <strong>{{ displayName() }}</strong>
          <span class="muted">{{ roles() }}</span>
        </div>
        <mat-divider />
        <a mat-menu-item routerLink="/profilo"><mat-icon>person</mat-icon>Profilo</a>
        <a mat-menu-item [href]="auth.accountUrl()" target="_blank" rel="noopener">
          <mat-icon>manage_accounts</mat-icon>Account e password
        </a>
        @if (!desktop) {
          <a mat-menu-item routerLink="/app-desktop"><mat-icon>devices</mat-icon>App per Windows e Android</a>
        }
        <a mat-menu-item routerLink="/privacy"><mat-icon>policy</mat-icon>Privacy e cookie</a>
        <button mat-menu-item (click)="logout.logout()" data-testid="logout"><mat-icon>logout</mat-icon>Esci</button>
      </mat-menu>
    </mat-toolbar>

    <mat-sidenav-container class="container">
      <mat-sidenav #drawer [mode]="handset() ? 'over' : 'side'" [opened]="!handset()" class="sidenav">
        <mat-nav-list>
          @for (item of nav(); track item.link) {
            <a
              mat-list-item
              [routerLink]="item.link"
              routerLinkActive
              #rla="routerLinkActive"
              [routerLinkActiveOptions]="{ exact: !!item.exact }"
              [activated]="rla.isActive"
              (click)="handset() && drawer.close()"
            >
              <mat-icon matListItemIcon>{{ item.icon }}</mat-icon>
              <span matListItemTitle>{{ item.label }}</span>
              @if (item.link === '/notifiche' && notifications.badge() > 0) {
                <span matListItemMeta><span class="count">{{ notifications.badge() }}</span></span>
              }
            </a>
          }
        </mat-nav-list>
      </mat-sidenav>
      <mat-sidenav-content>
        <router-outlet />
      </mat-sidenav-content>
    </mat-sidenav-container>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      height: 100vh;
      /*
       * Nell'app Android la finestra arriva sotto la barra di stato: lo spazio si aggiunge qui,
       * sopra la barra superiore, così la barra conserva l'altezza prevista da Material.
       * Nel browser e nell'app desktop l'inset è 0 e non cambia nulla.
       */
      box-sizing: border-box;
      padding-top: var(--app-safe-top);
      background: var(--mat-sys-surface);
    }
    .topbar {
      position: relative;
      z-index: 2;
      gap: 8px;
      background: var(--mat-sys-surface);
      /* Linea di accento del marchio (giallo). */
      border-bottom: 3px solid var(--mat-sys-tertiary);
      /*
       * Aree sicure in orizzontale (notch sul lato). L'altezza resta quella di Material
       * (64px, 56px sotto i 600px): lo spazio della barra di stato lo aggiunge :host.
       * Nel browser e nell'app desktop gli inset sono 0 e il margine resta 16px.
       */
      padding-left: calc(16px + var(--app-safe-left));
      padding-right: calc(16px + var(--app-safe-right));
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 12px;
      color: inherit;
      text-decoration: none;
    }
    .spacer {
      flex: 1;
    }
    .tenant {
      font: var(--mat-sys-label-large);
      color: var(--mat-sys-on-surface-variant);
      margin-right: 8px;
    }
    .pending-changes {
      background: none;
      border: 0;
      cursor: pointer;
      padding: 4px;
      display: flex;
      align-items: center;
      gap: 4px;
      font: var(--mat-sys-label-large);
      color: var(--mat-sys-on-surface-variant);
      margin-right: 4px;
    }
    .pending-changes mat-icon {
      font-size: 20px;
      height: 20px;
      width: 20px;
    }
    .user-name {
      margin-left: 4px;
    }
    .menu-header {
      display: flex;
      flex-direction: column;
      padding: 8px 16px 12px;
    }
    .container {
      flex: 1;
    }
    .sidenav {
      width: 240px;
      border-right: 1px solid var(--mat-sys-outline-variant);
      background: var(--mat-sys-surface);
    }
    .sidenav mat-nav-list {
      padding: 8px;
      padding-left: calc(8px + var(--app-safe-left));
      padding-bottom: calc(8px + var(--app-safe-bottom));
    }
    .count {
      display: inline-block;
      min-width: 20px;
      padding: 2px 6px;
      box-sizing: border-box;
      text-align: center;
      background: var(--mat-sys-tertiary);
      color: var(--mat-sys-on-tertiary);
      font-weight: 600;
      border-radius: var(--mat-sys-corner-full);
      font: var(--mat-sys-label-medium);
      line-height: 16px;
    }
    @media (max-width: 700px) {
      app-logo {
        --logo-size: 30px;
      }
      .tenant,
      .user-name {
        display: none;
      }
    }
  `,
})
export class ShellComponent {
  readonly auth = inject(AutenticazioneService);
  readonly logout = inject(LogoutService);
  /** Nell'app installata (desktop o Android) non si propone di scaricarla. */
  readonly desktop = isPackagedDesktopApp();
  readonly branding = inject(BrandingService);
  readonly profile = inject(ProfiloService);
  readonly notifications = inject(NotificheService);
  readonly sync = inject(SincronizzazioneService);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);
  private readonly entitlements = inject(AbilitazioniService);
  private readonly attachments = inject(AllegatiService);

  readonly handset = toSignal(
    inject(BreakpointObserver)
      .observe('(max-width: 900px)')
      .pipe(map((state) => state.matches)),
    { initialValue: false },
  );

  readonly nav = computed(() =>
    NAV.filter(
      (item) =>
        (!item.permission || this.profile.permissions().has(item.permission)) &&
        (!item.feature || this.entitlements.features().has(item.feature)),
    ),
  );

  readonly displayName = computed(() => this.profile.me()?.name ?? this.profile.me()?.username ?? '');
  readonly roles = computed(() => (this.profile.me()?.roles ?? []).map((r) => ROLE_LABELS[r] ?? r).join(', '));

  /** Riprova subito l'invio e dice com'è andata: sui telefoni non c'è un tooltip da leggere. */
  async riprovaInvio(): Promise<void> {
    const inviate = await this.sync.flush();
    await this.sync.pullChanges();
    const messaggio =
      this.sync.esitoInvio() ??
      (this.sync.pending() === 0 ? 'Tutto sincronizzato' : `Inviate ${inviate} modifiche, altre sono in attesa`);
    this.snackBar.open(messaggio, 'OK', { duration: 8000 });
  }

  openConflicts(): void {
    this.dialog.open(ConflittiDialog, { width: '640px', maxWidth: '95vw' });
  }

  constructor() {
    void this.profile.load();
    void this.entitlements.load();
    void this.sync.refreshPending();
    this.sync.startPullPolling();
    // Foto scattate senza campo nella sessione precedente: partono appena c'è connessione.
    void this.attachments.uploadPending();
  }
}
