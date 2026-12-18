import { OreDaVerificareService } from '../../features/maestranze/ore-da-verificare.service';
import { DaGestireAttrezzatureService } from '../../features/attrezzature/da-gestire.service';
import { DatiAziendaDialog } from '../../features/azienda/dati-azienda.dialog';
import { BreakpointObserver } from '@angular/cdk/layout';
import { Component, computed, inject, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDividerModule } from '@angular/material/divider';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatSidenav, MatSidenavModule } from '@angular/material/sidenav';
import { MatToolbarModule } from '@angular/material/toolbar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { RouterLink, RouterOutlet } from '@angular/router';
import { map } from 'rxjs';
import { AllegatiService } from '../allegati/allegati.service';
import { AutenticazioneService } from '../autenticazione/autenticazione.service';
import { LogoutService } from '../autenticazione/logout.service';
import { isPackagedDesktopApp } from '../platform';
import { BrandingService } from '../branding/branding.service';
import { LogoComponent } from '../branding/logo.component';
import { SelettoreCantiereComponent } from '../cantiere-corrente/selettore-cantiere.component';
import { SelettoreTemaComponent } from '../tema/selettore-tema.component';
import { AbilitazioniService } from '../abilitazioni/abilitazioni.service';
import { CampanellaNotificheComponent } from '../notifiche/campanella-notifiche.component';
import { NotificheService } from '../notifiche/notifiche.service';
import { ProfiloService, ROLE_LABELS } from '../profilo/profilo.service';
import { MENU } from './menu.config';
import { filtraMenu } from './menu.filter';
import { MenuBarraComponent } from './menu-barra.component';
import { MenuComandiComponent } from './menu-comandi.component';
import { MenuPannelloComponent } from './menu-pannello.component';
import { LayoutService } from './layout.service';
import { SelettoreLayoutComponent } from './selettore-layout.component';
import { ConflittiDialog } from '../sincronizzazione/conflitti-dialog';
import { SincronizzazioneService } from '../sincronizzazione/sincronizzazione.service';

/**
 * Layout principale (pensato per il PC): barra superiore con logo, azienda, notifiche e menu
 * utente (il profilo sta solo qui, in alto a destra). Il menu si sceglie tra due disposizioni
 * (ADR 0039): barra laterale chiara, riducibile alle icone, oppure barra orizzontale con tendine.
 * Su schermi stretti il menu diventa a scomparsa.
 */
@Component({
  selector: 'app-shell',
  imports: [
    RouterOutlet,
    RouterLink,
    MatButtonModule,
    MatDividerModule,
    MatIconModule,
    MatMenuModule,
    MatSidenavModule,
    MatToolbarModule,
    MatTooltipModule,
    CampanellaNotificheComponent,
    LogoComponent,
    MenuBarraComponent,
    MenuComandiComponent,
    MenuPannelloComponent,
    SelettoreLayoutComponent,
    SelettoreTemaComponent,
    SelettoreCantiereComponent,
  ],
  template: `
    <a class="skip-link" href="#contenuto" (click)="vaiAlContenuto($event)">Vai al contenuto</a>
    <mat-toolbar class="topbar">
      @if (handset()) {
        <button mat-icon-button (click)="sidenav()?.toggle()" aria-label="Menu">
          <mat-icon>menu</mat-icon>
        </button>
      }
      <a routerLink="/" class="brand">
        <!-- Sul telefono solo il simbolo: lo spazio serve al cantiere corrente. -->
        <app-logo [soloSimbolo]="handset()" />
      </a>
      @if (profile.me()?.tenant) {
        <app-selettore-cantiere class="cantiere-corrente" />
      }
      <span class="spacer"></span>
      @if (profile.me()?.tenant; as tenant) {
        @if (profile.hasPermission('company:manage')) {
          <button
            type="button"
            class="tenant tenant-modificabile"
            data-testid="tenant"
            aria-haspopup="dialog"
            aria-label="Dati dell'azienda {{ tenant.name }}: apri per modificarli"
            (click)="apriDatiAzienda()"
          >
            <mat-icon aria-hidden="true">apartment</mat-icon>{{ tenant.name }}
            <mat-icon aria-hidden="true" class="modifica">edit</mat-icon>
          </button>
        } @else {
          <span class="tenant" data-testid="tenant">
            <mat-icon aria-hidden="true">apartment</mat-icon>{{ tenant.name }}
          </span>
        }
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
          [attr.aria-label]="
            sync.pending() + ' modifiche non ancora inviate al server, tocca per riprovare'
          "
          data-testid="pending-changes"
          (click)="riprovaInvio()"
        >
          <mat-icon aria-hidden="true">cloud_off</mat-icon>
          {{ sync.pending() }}
        </button>
      }
      @if (!handset()) {
        <app-selettore-layout />
      }
      <app-selettore-tema />
      <app-notification-bell />
      @if (handset()) {
        <!-- Sul telefono il nome non c'è: un pulsante tondo, che non esce dallo schermo. -->
        <button
          mat-icon-button
          [matMenuTriggerFor]="userMenu"
          class="user"
          data-testid="user-menu"
          [attr.aria-label]="'Profilo di ' + displayName()"
        >
          <mat-icon>account_circle</mat-icon>
        </button>
      } @else {
        <button mat-button [matMenuTriggerFor]="userMenu" class="user" data-testid="user-menu">
          <mat-icon>account_circle</mat-icon>
          <span class="user-text">
            <span class="user-name">{{ displayName() }}</span>
            @if (roles()) {
              <span class="user-role" data-testid="user-role">{{ roles() }}</span>
            }
          </span>
        </button>
      }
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
          <a mat-menu-item routerLink="/app-desktop"
            ><mat-icon>devices</mat-icon>App per Windows e Android</a
          >
        }
        <a mat-menu-item routerLink="/privacy"><mat-icon>policy</mat-icon>Privacy e cookie</a>
        <button mat-menu-item (click)="logout.logout()" data-testid="logout">
          <mat-icon>logout</mat-icon>Esci
        </button>
      </mat-menu>
    </mat-toolbar>

    @if (barraSuperiore()) {
      <app-menu-barra
        [voci]="nav()"
        [badgeNotifiche]="notifications.badge()"
        [badgeVoci]="badgeVoci()"
      />
    }
    <mat-sidenav-container class="container" autosize>
      @if (!barraSuperiore()) {
        <mat-sidenav
          #drawer
          [mode]="handset() ? 'over' : 'side'"
          [opened]="!handset()"
          class="sidenav"
          [class.ridotto]="ridotto()"
          [class.pannello]="pannello()"
          [class.pannello-ridotto]="pannello() && statoPannello() === 'ridotto'"
          [class.pannello-chiuso]="pannello() && statoPannello() === 'chiuso'"
        >
          @if (pannello()) {
            <app-menu-pannello
              [voci]="nav()"
              [badgeNotifiche]="notifications.badge()"
              [badgeVoci]="badgeVoci()"
              [stato]="statoPannello()"
              (statoCambiato)="layout.impostaPannello($event)"
            />
          } @else {
            <app-menu-comandi
              [voci]="nav()"
              [badgeNotifiche]="notifications.badge()"
              [badgeVoci]="badgeVoci()"
              [ridotto]="ridotto()"
              [riducibile]="!handset()"
              (alterna)="layout.alternaRiduzione()"
              (scelta)="handset() && sidenav()?.close()"
            />
          }
        </mat-sidenav>
      }
      <mat-sidenav-content>
        <main id="contenuto" tabindex="-1">
          <router-outlet />
        </main>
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
    main:focus {
      outline: none;
    }
    .cantiere-corrente {
      margin-left: 16px;
      min-width: 0;
    }
    .tenant {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-right: 8px;
      padding-right: 16px;
      border-right: 1px solid var(--mat-sys-outline-variant);
      font: var(--mat-sys-label-large);
      color: var(--mat-sys-on-surface-variant);
    }
    .tenant-modificabile {
      appearance: none;
      background: none;
      border-top: 0;
      border-left: 0;
      border-bottom: 0;
      cursor: pointer;
    }
    .tenant-modificabile:hover .modifica,
    .tenant-modificabile:focus-visible .modifica {
      opacity: 1;
    }
    .tenant-modificabile .modifica {
      opacity: 0.6;
      font-size: 16px;
      width: 16px;
      height: 16px;
    }
    .tenant mat-icon {
      font-size: 20px;
      width: 20px;
      height: 20px;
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
    .user-text {
      display: inline-flex;
      flex-direction: column;
      align-items: flex-start;
      margin-left: 4px;
      line-height: 1.15;
      text-align: left;
    }
    .user-name {
      max-width: 220px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .user-role {
      max-width: 220px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font: var(--mat-sys-label-small);
      color: var(--mat-sys-on-surface-variant);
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
      width: 264px;
      background: var(--mat-sys-surface-container-lowest);
      border-right: 1px solid var(--mat-sys-outline-variant);
      transition: width 0.2s cubic-bezier(0.22, 1, 0.36, 1);
    }
    .sidenav.ridotto {
      width: 72px;
    }
    /* Pannello (ADR 0061): il pannello ha già il proprio sfondo e i propri bordi. */
    .sidenav.pannello {
      width: 312px;
      background: var(--mat-sys-surface);
      border-right: 0;
    }
    .sidenav.pannello,
    .sidenav.pannello-ridotto,
    .sidenav.pannello-chiuso {
      transition: width 0.45s cubic-bezier(0.22, 1, 0.36, 1);
    }
    .sidenav.pannello-ridotto {
      width: 84px;
    }
    .sidenav.pannello-chiuso {
      width: 68px;
    }
    @media (prefers-reduced-motion: reduce) {
      .sidenav {
        transition: none;
      }
    }
    @media (max-width: 700px) {
      app-logo {
        --logo-size: 30px;
      }
      .cantiere-corrente {
        margin-left: 4px;
      }
      .tenant,
      .user-text {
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
  private readonly oreDaVerificare = inject(OreDaVerificareService);
  private readonly attrezzatureDaGestire = inject(DaGestireAttrezzatureService);
  /** Pallini con un numero sulle voci di menu diverse dalle notifiche. */
  protected readonly badgeVoci = computed(() => ({
    '/maestranze/subappalto': this.oreDaVerificare.conteggio(),
    '/attrezzature/ore': this.attrezzatureDaGestire.oreDaConfermare(),
    '/attrezzature/segnalazioni': this.attrezzatureDaGestire.segnalazioniAperte(),
  }));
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

  readonly sidenav = viewChild<MatSidenav>('drawer');

  /** Link «Vai al contenuto»: sposta il focus sul contenuto senza cambiare l'URL (l'app usa le rotte). */
  vaiAlContenuto(event: Event): void {
    event.preventDefault();
    document.getElementById('contenuto')?.focus();
  }
  readonly layout = inject(LayoutService);
  /** Sul telefono il menu è sempre a scomparsa: la disposizione superiore vale solo su schermi larghi. */
  readonly barraSuperiore = computed(
    () => !this.handset() && this.layout.disposizione() === 'superiore',
  );
  /** Disposizione «pannello»: solo su schermi larghi (sul telefono il menu resta a scomparsa). */
  readonly pannello = computed(() => !this.handset() && this.layout.disposizione() === 'pannello');
  readonly statoPannello = this.layout.statoPannello;
  readonly ridotto = computed(
    () => !this.handset() && this.layout.disposizione() !== 'pannello' && this.layout.ridotto(),
  );

  readonly nav = computed(() =>
    filtraMenu(MENU, {
      permessi: this.profile.permissions(),
      funzionalita: this.entitlements.features(),
    }),
  );

  readonly displayName = computed(
    () => this.profile.me()?.name ?? this.profile.me()?.username ?? '',
  );
  readonly roles = computed(() =>
    (this.profile.me()?.roles ?? []).map((r) => ROLE_LABELS[r] ?? r).join(', '),
  );

  /** Riprova subito l'invio e dice com'è andata: sui telefoni non c'è un tooltip da leggere. */
  async riprovaInvio(): Promise<void> {
    const inviate = await this.sync.flush();
    await this.sync.pullChanges();
    const messaggio =
      this.sync.esitoInvio() ??
      (this.sync.pending() === 0
        ? 'Tutto sincronizzato'
        : `Inviate ${inviate} modifiche, altre sono in attesa`);
    this.snackBar.open(messaggio, 'OK', { duration: 8000 });
  }

  apriDatiAzienda(): void {
    this.dialog.open(DatiAziendaDialog, { maxWidth: '95vw' });
  }

  openConflicts(): void {
    this.dialog.open(ConflittiDialog, { width: '640px', maxWidth: '95vw' });
  }

  constructor() {
    void this.profile.load();
    void this.entitlements.load();
    void this.sync.refreshPending();
    this.sync.startPullPolling();
    this.oreDaVerificare.avvia();
    this.attrezzatureDaGestire.avvia();
    // Foto scattate senza campo nella sessione precedente: partono appena c'è connessione.
    void this.attachments.uploadPending();
  }
}
