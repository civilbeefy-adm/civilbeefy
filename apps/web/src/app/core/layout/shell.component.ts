import { OreDaVerificareService } from '../../features/maestranze/ore-da-verificare.service';
import { DaGestireAttrezzatureService } from '../../features/attrezzature/da-gestire.service';
import { BreakpointObserver } from '@angular/cdk/layout';
import { Component, computed, inject, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatSidenav, MatSidenavModule } from '@angular/material/sidenav';
import { MatToolbarModule } from '@angular/material/toolbar';
import { map } from 'rxjs';
import { AllegatiService } from '../allegati/allegati.service';
import { BrandingService } from '../branding/branding.service';
import { LogoComponent } from '../branding/logo.component';
import { SelettoreCantiereComponent } from '../cantiere-corrente/selettore-cantiere.component';
import { AbilitazioniService } from '../abilitazioni/abilitazioni.service';
import { CampanellaNotificheComponent } from '../notifiche/campanella-notifiche.component';
import { NotificheService } from '../notifiche/notifiche.service';
import { ProfiloService } from '../profilo/profilo.service';
import { MENU } from './menu.config';
import { filtraMenu } from './menu.filter';
import { MenuBarraComponent } from './menu-barra.component';
import { MenuComandiComponent } from './menu-comandi.component';
import { MenuPannelloComponent } from './menu-pannello.component';
import { LayoutService } from './layout.service';
import { MenuProfiloComponent } from './menu-profilo.component';
import { NavigazioneBassoComponent } from './navigazione-basso.component';
import { RouterLink, RouterOutlet } from '@angular/router';
import { IndicatoreSincronizzazioneComponent } from '../sincronizzazione/indicatore-sincronizzazione.component';
import { SincronizzazioneService } from '../sincronizzazione/sincronizzazione.service';

/**
 * Layout principale (pensato per il PC). Barra superiore con al massimo cinque elementi (voce 4.7a):
 * logo, cantiere corrente, indicatore di sincronizzazione, notifiche e menu del profilo, che contiene
 * azienda, tema e disposizione del menu. Il menu si sceglie tra tre disposizioni (ADR 0039,
 * ADR 0061): barra laterale chiara, barra orizzontale con tendine oppure pannello. Su schermi stretti
 * il menu diventa a scomparsa; sotto i 760 px si aggiunge la barra in basso con le destinazioni di tutti
 * i giorni (voce 4.7b).
 */
@Component({
  selector: 'app-shell',
  imports: [
    RouterOutlet,
    RouterLink,
    MatButtonModule,
    MatIconModule,
    MatSidenavModule,
    MatToolbarModule,
    CampanellaNotificheComponent,
    IndicatoreSincronizzazioneComponent,
    MenuProfiloComponent,
    LogoComponent,
    MenuBarraComponent,
    MenuComandiComponent,
    MenuPannelloComponent,
    NavigazioneBassoComponent,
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
      <app-indicatore-sincronizzazione [compatto]="handset()" />
      <app-notification-bell />
      <app-menu-profilo [compatto]="handset()" />
    </mat-toolbar>

    @if (barraSuperiore()) {
      <app-menu-barra
        [voci]="nav()"
        [badgeNotifiche]="notifications.badge()"
        [badgeVoci]="badgeVoci()"
      />
    }
    <mat-sidenav-container class="container" [class.sopra-barra-basso]="telefono()" autosize>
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
    @if (telefono()) {
      <app-navigazione-basso [voci]="nav()" [badgeVoci]="badgeVoci()" />
    }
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
    .container {
      flex: 1;
    }
    /*
     * Con la barra in basso (voce 4.7b) l'area sicura in basso la occupa la barra: il contenuto,
     * che finisce sopra la barra, non aggiunge un secondo margine.
     */
    .container.sopra-barra-basso {
      --app-safe-bottom: 0px;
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
      .topbar {
        gap: 4px;
        padding-left: calc(8px + var(--app-safe-left));
        padding-right: calc(8px + var(--app-safe-right));
      }
      .cantiere-corrente {
        margin-left: 0;
      }
    }
  `,
})
export class ShellComponent {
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
  private readonly entitlements = inject(AbilitazioniService);
  private readonly attachments = inject(AllegatiService);

  readonly handset = toSignal(
    inject(BreakpointObserver)
      .observe('(max-width: 900px)')
      .pipe(map((state) => state.matches)),
    { initialValue: false },
  );

  /** Telefono vero e proprio (sotto i 760 px): navigazione in basso a portata di pollice (voce 4.7b). */
  readonly telefono = toSignal(
    inject(BreakpointObserver)
      .observe('(max-width: 760px)')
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
