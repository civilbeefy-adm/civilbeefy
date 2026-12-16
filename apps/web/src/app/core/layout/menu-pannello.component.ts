import {
  Component,
  DestroyRef,
  ElementRef,
  HostListener,
  NgZone,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import {
  NavigationCancel,
  NavigationEnd,
  NavigationError,
  Router,
  RouterLink,
} from '@angular/router';
import { filter, map } from 'rxjs';
import { LogoComponent } from '../branding/logo.component';
import { StatoPannello } from './layout.service';
import { VoceMenu } from './menu.config';
import { contieneRotta, idVoce, righeGruppo, vociNavigabili } from './menu.filter';
import { apriRicercaMenu } from './palette-comandi.dialog';

/** Molla dei due bordi dell'indicatore: posizione, velocità. */
interface Molla {
  x: number;
  v: number;
}

/**
 * Variante «pannello»: barra laterale tonale (colore del marchio) a tre stati, aperta, ridotta alle icone
 * o chiusa in un pulsante tondo con il logo. Sul bordo sinistro sta una barra chiara con il nome del gruppo
 * attivo; la voce attiva è una «goccia» chiara che scorre fino alla voce scelta (due bordi con molle diverse)
 * e si raccorda alla barra. Adattata dalla libreria `pa-sidebar` condivisa dal committente (ADR 0061):
 * stesso schema di interazione, ma solo Material, colori del tema (`--mat-sys-*`) e i dati di `MENU`.
 */
@Component({
  selector: 'app-menu-pannello',
  host: { '[attr.data-stato]': 'stato()' },
  imports: [LogoComponent, MatIconModule, MatTooltipModule, RouterLink],
  template: `
    <aside
      class="pannello"
      [class.ridotto]="stato() === 'ridotto'"
      [class.chiuso]="stato() === 'chiuso'"
    >
      <button
        type="button"
        class="pulsante-tondo"
        aria-label="Apri il menu"
        data-testid="pannello-apri"
        [attr.tabindex]="stato() === 'chiuso' ? 0 : -1"
        (click)="imposta('aperto')"
      >
        <span class="disco"><app-logo [soloSimbolo]="true" style="--logo-size: 26px" /></span>
        @if (badgeNotifiche() > 0) {
          <span class="puntino" aria-hidden="true"></span>
        }
      </button>

      <div class="barra" [attr.inert]="stato() !== 'aperto' ? '' : null" aria-hidden="true">
        <span class="nome-gruppo">{{ gruppoAttivo() }}</span>
      </div>

      <div class="colonna" [attr.inert]="stato() === 'chiuso' ? '' : null">
        <div class="testata">
          <button
            type="button"
            class="disco logo"
            data-testid="pannello-logo"
            [attr.aria-label]="stato() === 'ridotto' ? 'Espandi il menu' : 'Chiudi il menu'"
            [matTooltip]="stato() === 'ridotto' ? 'Espandi il menu' : 'Chiudi il menu'"
            matTooltipPosition="right"
            (click)="clicLogo()"
          >
            <app-logo [soloSimbolo]="true" style="--logo-size: 26px" />
          </button>
          <div class="azioni dissolve" [attr.inert]="stato() !== 'aperto' ? '' : null">
            <button
              type="button"
              class="tondo"
              aria-label="Riduci il menu a icone"
              data-testid="pannello-riduci"
              (click)="imposta('ridotto')"
            >
              <mat-icon aria-hidden="true">chevron_left</mat-icon>
            </button>
            <button
              type="button"
              class="tondo"
              aria-label="Chiudi il menu"
              data-testid="pannello-chiudi"
              (click)="imposta('chiuso')"
            >
              <mat-icon aria-hidden="true">close</mat-icon>
            </button>
          </div>
        </div>

        <button
          type="button"
          class="cerca"
          data-testid="menu-cerca"
          (click)="cerca()"
          [matTooltip]="stato() === 'ridotto' ? 'Cerca o vai a… (Ctrl K)' : ''"
          matTooltipPosition="right"
        >
          <mat-icon aria-hidden="true">search</mat-icon>
          <span class="testo dissolve">Cerca…</span>
          <kbd class="dissolve" aria-hidden="true">Ctrl K</kbd>
          <span class="solo-lettori">Cerca una pagina, scorciatoia Ctrl K</span>
        </button>

        <nav aria-label="Menu principale" class="menu" #menu>
          <div class="goccia" #goccia aria-hidden="true"></div>
          @for (v of voci(); track v.etichetta) {
            @if (v.figli) {
              <button
                type="button"
                class="voce gruppo"
                [class.on]="attivo(v)"
                [attr.aria-expanded]="aperto(v) && stato() === 'aperto'"
                [attr.aria-controls]="'pannello-' + idDi(v)"
                [attr.aria-label]="stato() === 'ridotto' ? v.etichetta : null"
                [matTooltip]="stato() === 'ridotto' ? v.etichetta : ''"
                matTooltipPosition="right"
                (click)="clicGruppo(v)"
              >
                <mat-icon aria-hidden="true">{{ v.icona }}</mat-icon>
                <span class="testo dissolve">{{ v.etichetta }}</span>
                <mat-icon class="freccia dissolve" [class.su]="aperto(v)" aria-hidden="true"
                  >expand_more</mat-icon
                >
              </button>
              <div class="sotto" [class.aperto]="aperto(v) && stato() === 'aperto'">
                <div
                  class="figli"
                  role="group"
                  [id]="'pannello-' + idDi(v)"
                  [attr.aria-label]="v.etichetta"
                  [attr.inert]="aperto(v) && stato() === 'aperto' ? null : ''"
                >
                  @for (r of righe(v); track $index) {
                    @if (r.tipo === 'titolo') {
                      <span class="titolo">{{ r.etichetta }}</span>
                    } @else {
                      <a
                        class="voce figlio"
                        [routerLink]="r.voce.rotta"
                        [class.corrente]="contieneRotta(r.voce, url())"
                        [attr.aria-current]="contieneRotta(r.voce, url()) ? 'page' : null"
                        (click)="vai(r.voce)"
                      >
                        <span class="testo">{{ r.voce.etichetta }}</span>
                      </a>
                    }
                  }
                </div>
              </div>
            } @else {
              <a
                class="voce"
                [class.on]="attivo(v)"
                [routerLink]="v.rotta"
                [attr.aria-current]="contieneRotta(v, url()) ? 'page' : null"
                [matTooltip]="stato() === 'ridotto' ? v.etichetta : ''"
                matTooltipPosition="right"
                [attr.aria-label]="stato() === 'ridotto' ? v.etichetta : null"
                (click)="vai(v)"
              >
                <mat-icon aria-hidden="true">{{ v.icona }}</mat-icon>
                <span class="testo dissolve">{{ v.etichetta }}</span>
                @if (v.rotta === '/notifiche' && badgeNotifiche() > 0) {
                  <span class="conteggio">{{ badgeNotifiche() }}</span>
                } @else if (conteggioVoce(v.rotta) > 0) {
                  <span class="conteggio">{{ conteggioVoce(v.rotta) }}</span>
                }
              </a>
            }
          }
        </nav>
      </div>
    </aside>
  `,
  styles: `
    :host {
      --t1: color-mix(in srgb, var(--mat-sys-on-primary) 12%, transparent);
      --t2: color-mix(in srgb, var(--mat-sys-on-primary) 20%, transparent);
      --t3: color-mix(in srgb, var(--mat-sys-on-primary) 55%, transparent);
      --molla: cubic-bezier(0.22, 1, 0.36, 1);
      display: block;
      height: 100%;
      box-sizing: border-box;
      padding: 12px 0 calc(12px + var(--app-safe-bottom)) calc(12px + var(--app-safe-left));
      color: var(--mat-sys-on-primary);
    }
    .pannello {
      position: relative;
      display: flex;
      width: 300px;
      height: 100%;
      border-radius: var(--mat-sys-corner-extra-large);
      background: linear-gradient(
        180deg,
        var(--mat-sys-primary),
        color-mix(in srgb, var(--mat-sys-primary) 70%, var(--mat-sys-scrim))
      );
      box-shadow: var(--mat-sys-level2);
      overflow: hidden;
      transition:
        width 0.45s var(--molla),
        height 0.45s var(--molla),
        border-radius 0.45s var(--molla);
    }
    .pannello.ridotto {
      width: 72px;
    }
    .pannello.chiuso {
      width: 56px;
      height: 56px;
      border-radius: 28px;
    }
    button,
    a {
      font-family: inherit;
      color: inherit;
      border: 0;
      background: none;
      text-decoration: none;
      cursor: pointer;
    }
    :focus-visible {
      outline: 2px solid var(--mat-sys-on-primary);
      outline-offset: 2px;
    }
    mat-icon {
      flex: none;
    }
    .solo-lettori {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }
    /* Testi che si dissolvono quando il pannello si riduce o si chiude. */
    .dissolve {
      transition:
        opacity 0.3s ease 0.15s,
        transform 0.4s var(--molla) 0.1s;
    }
    .ridotto .dissolve,
    .chiuso .dissolve {
      opacity: 0;
      transform: translateX(-8px);
      pointer-events: none;
      transition-delay: 0s;
      transition-duration: 0.14s, 0.2s;
    }
    .disco {
      display: grid;
      place-items: center;
      width: 44px;
      height: 44px;
      flex: none;
      border-radius: 50%;
      background: var(--mat-sys-surface);
      transition: transform 0.3s var(--molla);
    }
    .disco.logo:hover {
      transform: scale(1.06);
    }
    .pulsante-tondo {
      position: absolute;
      inset: 0;
      z-index: 3;
      display: grid;
      place-items: center;
      border-radius: inherit;
      opacity: 0;
      pointer-events: none;
      transform: scale(0.5) rotate(-40deg);
      transition:
        opacity 0.25s,
        transform 0.5s var(--molla);
    }
    .pulsante-tondo .disco {
      width: 40px;
      height: 40px;
    }
    .chiuso .pulsante-tondo {
      opacity: 1;
      pointer-events: auto;
      transform: none;
      transition:
        opacity 0.3s 0.2s,
        transform 0.6s var(--molla) 0.15s;
    }
    .chiuso .pulsante-tondo:hover {
      transform: scale(1.06);
    }
    .puntino {
      position: absolute;
      top: 10px;
      right: 10px;
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: var(--mat-sys-tertiary);
      box-shadow: 0 0 0 2px var(--mat-sys-primary);
    }
    /* Barra chiara sul bordo sinistro: nome del gruppo attivo. */
    .barra {
      flex: none;
      display: flex;
      align-items: flex-end;
      justify-content: center;
      width: 44px;
      margin: 8px 0 8px 8px;
      padding-bottom: 16px;
      border-radius: 22px;
      background: var(--mat-sys-surface);
      color: var(--mat-sys-on-surface-variant);
      overflow: hidden;
      transition:
        width 0.45s var(--molla),
        margin 0.45s var(--molla),
        opacity 0.35s;
    }
    .ridotto .barra,
    .chiuso .barra {
      width: 0;
      margin: 0;
      opacity: 0;
    }
    .nome-gruppo {
      writing-mode: vertical-rl;
      transform: rotate(180deg);
      font: var(--mat-sys-label-small);
      letter-spacing: 0.3em;
      text-transform: uppercase;
      white-space: nowrap;
    }
    .colonna {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 12px;
      padding: 12px 8px 12px 10px;
      overflow: hidden;
      white-space: nowrap;
      transition: opacity 0.3s 0.15s;
    }
    .chiuso .colonna {
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.16s;
    }
    .ridotto .colonna {
      padding-right: 10px;
    }
    .testata {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .azioni {
      display: flex;
      gap: 6px;
      margin-left: auto;
    }
    .tondo {
      display: grid;
      place-items: center;
      width: 32px;
      height: 32px;
      border-radius: 50%;
      background: var(--t1);
    }
    .tondo:hover {
      background: var(--t2);
    }
    .tondo mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
    .cerca,
    .voce {
      display: flex;
      align-items: center;
      gap: 12px;
      width: 100%;
      min-height: 42px;
      padding: 0 14px;
      box-sizing: border-box;
      border-radius: 21px;
      font: var(--mat-sys-label-large);
      text-align: left;
    }
    .cerca {
      flex: none;
      background: var(--t1);
      box-shadow: inset 0 0 0 1px var(--t2);
    }
    .testo {
      flex: 1;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    kbd {
      padding: 2px 6px;
      border-radius: 6px;
      background: var(--t2);
      font: var(--mat-sys-label-small);
    }
    .menu {
      position: relative;
      flex: 1;
      min-height: 0;
      display: flex;
      flex-direction: column;
      gap: 6px;
      /* Lo spazio a sinistra e sopra/sotto ospita la goccia e i suoi raccordi fino alla barra. */
      margin-left: -10px;
      padding: 10px 0 10px 10px;
      overflow-y: auto;
      scrollbar-width: none;
    }
    .goccia {
      position: absolute;
      z-index: 0;
      top: 0;
      left: 0;
      right: 0;
      height: 42px;
      border-radius: 0 21px 21px 0;
      background: var(--mat-sys-surface);
      pointer-events: none;
      will-change: transform, height;
      transition:
        left 0.45s var(--molla),
        border-radius 0.45s var(--molla),
        opacity 0.3s;
    }
    /* Raccordi concavi tra la goccia e la barra sul bordo. */
    .goccia::before,
    .goccia::after {
      content: '';
      position: absolute;
      left: 0;
      width: 12px;
      height: 10px;
      transition: opacity 0.25s;
    }
    .goccia::before {
      bottom: 100%;
      background: radial-gradient(circle at 100% 0, transparent 9.5px, var(--mat-sys-surface) 10px);
    }
    .goccia::after {
      top: 100%;
      background: radial-gradient(
        circle at 100% 100%,
        transparent 9.5px,
        var(--mat-sys-surface) 10px
      );
    }
    .ridotto .goccia {
      left: 10px;
      border-radius: 21px;
    }
    .ridotto .goccia::before,
    .ridotto .goccia::after {
      opacity: 0;
    }
    .chiuso .goccia {
      opacity: 0;
    }
    .voce {
      position: relative;
      z-index: 1;
      background: var(--t1);
      box-shadow: inset 0 0 0 1px var(--t1);
      transition:
        background 0.2s,
        color 0.3s,
        transform 0.22s var(--molla);
    }
    .voce:hover {
      background: var(--t2);
    }
    .voce.on {
      background: none;
      box-shadow: none;
      color: var(--mat-sys-on-surface);
      font-weight: 600;
    }
    .freccia {
      transition:
        transform 0.4s var(--molla),
        opacity 0.3s ease 0.15s;
    }
    .freccia.su {
      transform: rotate(180deg);
    }
    .ridotto .freccia.su {
      transform: translateX(-8px) rotate(180deg);
    }
    .sotto {
      display: grid;
      grid-template-rows: 0fr;
      transition: grid-template-rows 0.45s var(--molla);
    }
    .sotto.aperto {
      grid-template-rows: 1fr;
    }
    /* Sottomenu: linea verticale con un puntino per voce; quello della pagina attiva si accende. */
    .figli {
      position: relative;
      min-height: 0;
      display: flex;
      flex-direction: column;
      margin-left: 18px;
      padding-left: 4px;
      overflow: hidden;
    }
    .figli::before {
      content: '';
      position: absolute;
      left: 8px;
      top: 21px;
      bottom: 17px;
      width: 1px;
      background: var(--t2);
    }
    .titolo {
      padding: 10px 12px 2px 20px;
      color: var(--t3);
      font: var(--mat-sys-label-small);
      text-transform: uppercase;
      letter-spacing: 0.06em;
    }
    .voce.figlio {
      width: calc(100% - 16px);
      min-height: 34px;
      margin: 4px 0 0 16px;
      padding: 0 12px;
      border-radius: 12px;
      background: none;
      box-shadow: none;
      font: var(--mat-sys-body-medium);
      opacity: 0.82;
      transition:
        opacity 0.2s,
        background 0.3s,
        box-shadow 0.3s;
    }
    .voce.figlio::before {
      content: '';
      position: absolute;
      left: -15px;
      top: 50%;
      width: 7px;
      height: 7px;
      margin-top: -3.5px;
      border-radius: 50%;
      background: var(--t3);
      transition:
        background 0.3s,
        box-shadow 0.3s;
    }
    .voce.figlio:hover {
      background: var(--t1);
      opacity: 1;
    }
    .voce.figlio.corrente {
      background: linear-gradient(90deg, var(--t2), var(--t1));
      box-shadow: inset 0 0 0 1px var(--t1);
      font-weight: 600;
      opacity: 1;
    }
    .voce.figlio.corrente::before {
      background: var(--mat-sys-tertiary);
      box-shadow: 0 0 0 3px color-mix(in srgb, var(--mat-sys-tertiary) 25%, transparent);
    }
    .conteggio {
      min-width: 20px;
      height: 20px;
      padding: 0 6px;
      box-sizing: border-box;
      border-radius: 10px;
      background: var(--mat-sys-tertiary);
      color: var(--mat-sys-on-tertiary);
      font: var(--mat-sys-label-small);
      line-height: 20px;
      text-align: center;
      transition: all 0.3s var(--molla);
    }
    .ridotto .conteggio {
      position: absolute;
      top: 6px;
      right: 8px;
      min-width: 0;
      width: 10px;
      height: 10px;
      padding: 0;
      font-size: 0;
    }
    @media (prefers-reduced-motion: reduce) {
      * {
        transition: none !important;
      }
    }
  `,
})
export class MenuPannelloComponent {
  readonly voci = input.required<VoceMenu[]>();
  readonly badgeNotifiche = input(0);
  /** Pallini con un numero su altre voci, per rotta (es. ore da verificare, voce 1.12f). */
  readonly badgeVoci = input<Record<string, number>>({});

  protected conteggioVoce(rotta: string | undefined): number {
    return rotta ? (this.badgeVoci()[rotta] ?? 0) : 0;
  }
  readonly stato = input<StatoPannello>('aperto');
  /** Emesso quando si sceglie una voce (il menu a scomparsa si chiude). */
  readonly scelta = output<void>();
  readonly statoCambiato = output<StatoPannello>();

  protected readonly contieneRotta = contieneRotta;
  protected readonly idDi = idVoce;
  private readonly dialog = inject(MatDialog);
  private readonly router = inject(Router);
  private readonly zona = inject(NgZone);
  private readonly distrutto = inject(DestroyRef);
  private readonly urlReale = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );
  /** Destinazione appena cliccata: la voce si accende subito, senza aspettare la fine della navigazione. */
  private readonly inAttesa = signal<string | null>(null);
  protected readonly url = computed(() => this.inAttesa() ?? this.urlReale());
  /** Scelte esplicite dell'utente; finché manca, un gruppo è aperto se contiene la pagina corrente. */
  private readonly scelte = signal<Record<string, boolean>>({});

  /** Gruppo toccato senza ancora aver scelto una pagina: la goccia lo raggiunge subito. */
  private readonly selezionato = signal<string | null>(null);

  protected attivo(v: VoceMenu): boolean {
    const scelto = this.selezionato();
    return scelto ? scelto === v.etichetta : contieneRotta(v, this.url());
  }

  protected readonly gruppoAttivo = computed(
    () => this.voci().find((x) => this.attivo(x))?.etichetta ?? '',
  );

  /** Righe di ogni gruppo, calcolate una volta per cambio di menu e non a ogni controllo. */
  private readonly righePerGruppo = computed(
    () => new Map(this.voci().map((v) => [v, righeGruppo(v)] as const)),
  );

  protected righe(v: VoceMenu) {
    return this.righePerGruppo().get(v) ?? [];
  }

  // ---------- goccia: due bordi con molle diverse ----------
  private readonly menu = viewChild<ElementRef<HTMLElement>>('menu');
  private readonly goccia = viewChild<ElementRef<HTMLElement>>('goccia');
  private raf = 0;
  private finoA = 0;
  private primo = true;
  private alto: Molla = { x: 0, v: 0 };
  private basso: Molla = { x: 0, v: 0 };
  private readonly ridotti =
    typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor() {
    // A navigazione finita, annullata o fallita si torna all'indirizzo vero.
    this.router.events
      .pipe(
        filter(
          (e) =>
            e instanceof NavigationEnd ||
            e instanceof NavigationCancel ||
            e instanceof NavigationError,
        ),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.inAttesa.set(null));
    // Ogni cambio che sposta la voce attiva rimette in moto la goccia.
    effect(() => {
      this.url();
      this.stato();
      this.voci();
      this.scelte();
      this.selezionato();
      this.segui(900);
    });
    afterNextRender(() => {
      const el = this.menu()?.nativeElement;
      if (el && typeof ResizeObserver !== 'undefined') {
        const ro = new ResizeObserver(() => this.segui(150));
        ro.observe(el);
        this.distrutto.onDestroy(() => ro.disconnect());
      }
      this.segui(300);
    });
    this.distrutto.onDestroy(() => cancelAnimationFrame(this.raf));
  }

  private segui(ms: number): void {
    this.finoA = Math.max(this.finoA, performance.now() + ms);
    if (!this.raf && typeof requestAnimationFrame !== 'undefined') {
      this.zona.runOutsideAngular(() => (this.raf = requestAnimationFrame(this.passo)));
    }
  }

  private readonly passo = (): void => {
    this.raf = 0;
    const el = this.goccia()?.nativeElement;
    const voce = this.menu()?.nativeElement.querySelector<HTMLElement>('.voce.on');
    if (!el) return;
    if (!voce || this.stato() === 'chiuso') {
      el.style.opacity = '0';
      if (performance.now() < this.finoA) this.raf = requestAnimationFrame(this.passo);
      return;
    }
    el.style.opacity = '';
    const t = voce.offsetTop;
    const b = t + voce.offsetHeight;
    if (this.primo || this.ridotti) {
      this.alto = { x: t, v: 0 };
      this.basso = { x: b, v: 0 };
      this.primo = false;
    } else {
      // Il bordo che guida va più svelto di quello che segue: la goccia si allunga e poi si ricompone.
      const giu = t > this.alto.x + 0.5;
      const su = t < this.alto.x - 0.5;
      const guida = 0.16;
      const segue = 0.075;
      this.molla(this.alto, t, su ? guida : giu ? segue : guida);
      this.molla(this.basso, b, giu ? guida : su ? segue : guida);
    }
    el.style.transform = `translate3d(0,${this.alto.x}px,0)`;
    el.style.height = `${Math.max(8, this.basso.x - this.alto.x)}px`;
    const ferma =
      Math.abs(this.alto.x - t) < 0.3 &&
      Math.abs(this.basso.x - b) < 0.3 &&
      Math.abs(this.alto.v) < 0.3 &&
      Math.abs(this.basso.v) < 0.3;
    if (!ferma || performance.now() < this.finoA) this.raf = requestAnimationFrame(this.passo);
  };

  private molla(p: Molla, bersaglio: number, k: number): void {
    p.v = (p.v + (bersaglio - p.x) * k) * 0.74;
    p.x += p.v;
  }

  // ---------- gruppi e stato ----------
  protected aperto(v: VoceMenu): boolean {
    return this.scelte()[v.etichetta] ?? contieneRotta(v, this.url());
  }

  /** Da ridotta, un gruppo riapre il pannello aprendo quel gruppo; altrimenti lo apre o lo chiude. */
  protected clicGruppo(v: VoceMenu): void {
    this.selezionato.set(v.etichetta);
    if (this.stato() === 'ridotto') {
      this.scelte.update((s) => ({ ...s, [v.etichetta]: true }));
      this.imposta('aperto');
      return;
    }
    this.scelte.update((s) => ({ ...s, [v.etichetta]: !this.aperto(v) }));
  }

  /** Clic su una pagina: accende subito la voce (il gruppo resta aperto) e avvisa chi ascolta. */
  protected vai(v: VoceMenu): void {
    this.selezionato.set(null);
    if (v.rotta) this.inAttesa.set(v.rotta);
    this.scelta.emit();
  }

  protected imposta(stato: StatoPannello): void {
    this.statoCambiato.emit(stato);
  }

  /** Il logo: da aperto chiude il pannello a pulsante tondo, da ridotto lo riapre. */
  protected clicLogo(): void {
    this.imposta(this.stato() === 'ridotto' ? 'aperto' : 'chiuso');
  }

  /** Scorciatoia Ctrl+K (Cmd+K su Mac) da qualunque punto della pagina. */
  @HostListener('document:keydown', ['$event'])
  protected tastiera(evento: KeyboardEvent): void {
    if (evento.key.toLowerCase() === 'k' && (evento.ctrlKey || evento.metaKey)) {
      evento.preventDefault();
      this.cerca();
    }
  }

  protected cerca(): void {
    apriRicercaMenu(this.dialog, vociNavigabili(this.voci()));
  }
}
