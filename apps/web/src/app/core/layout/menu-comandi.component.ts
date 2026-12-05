import { NgTemplateOutlet } from '@angular/common';
import { Component, HostListener, computed, inject, input, output, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { filter, map } from 'rxjs';
import { LogoutService } from '../autenticazione/logout.service';
import { ProfiloService } from '../profilo/profilo.service';
import { VoceMenu } from './menu.config';
import { contieneRotta, vociNavigabili } from './menu.filter';
import { PaletteComandiDialog } from './palette-comandi.dialog';

/**
 * Variante D: barra laterale chiara e sobria, con ricerca rapida (Ctrl+K), gruppi a fisarmonica con
 * icona in un riquadro tonale, voce attiva evidenziata e blocco utente in fondo. Stile da applicazione
 * di ultima generazione, solo CSS proprio e colori del tema (segue il marchio del cliente).
 */
@Component({
  selector: 'app-menu-comandi',
  imports: [NgTemplateOutlet, MatIconModule, RouterLink, RouterLinkActive],
  template: `
    <button type="button" class="cerca" (click)="cerca()" data-testid="menu-cerca">
      <mat-icon aria-hidden="true">search</mat-icon>
      <span class="etichetta">Cerca o vai a…</span>
      <kbd aria-hidden="true">Ctrl K</kbd>
      <span class="solo-lettori">Cerca una pagina, scorciatoia Ctrl K</span>
    </button>

    <nav aria-label="Menu principale" class="menu">
      <ng-container *ngTemplateOutlet="livello; context: { $implicit: voci() }" />
    </nav>

    <div class="utente">
      <span class="avatar" aria-hidden="true">{{ iniziali() }}</span>
      <div class="dati">
        <strong>{{ nome() }}</strong>
        <a routerLink="/profilo" (click)="scelta.emit()">Profilo</a>
      </div>
      <button type="button" class="esci" aria-label="Esci" (click)="logout.logout()">
        <mat-icon aria-hidden="true">logout</mat-icon>
      </button>
    </div>

    <ng-template #livello let-elenco>
      @for (v of elenco; track v.etichetta) {
        @if (v.figli) {
          <button
            type="button"
            class="gruppo"
            [class.attivo]="!aperto(v) && contieneRotta(v, url())"
            [attr.aria-expanded]="aperto(v)"
            [attr.aria-controls]="'menu-d-' + idDi(v)"
            (click)="alterna(v)"
          >
            <span class="riquadro" aria-hidden="true"><mat-icon>{{ v.icona }}</mat-icon></span>
            <span class="testo">{{ v.etichetta }}</span>
            <mat-icon class="freccia" aria-hidden="true">expand_more</mat-icon>
          </button>
          @if (aperto(v)) {
            <div [id]="'menu-d-' + idDi(v)" role="group" [attr.aria-label]="v.etichetta" class="figli">
              <ng-container *ngTemplateOutlet="livello; context: { $implicit: v.figli }" />
            </div>
          }
        } @else {
          <a
            class="voce"
            [routerLink]="v.rotta"
            routerLinkActive="corrente"
            ariaCurrentWhenActive="page"
            [routerLinkActiveOptions]="{ exact: !v.prefisso }"
            (click)="scelta.emit()"
          >
            <span class="testo">{{ v.etichetta }}</span>
            @if (v.rotta === '/notifiche' && badgeNotifiche() > 0) {
              <span class="conteggio">{{ badgeNotifiche() }}</span>
            }
          </a>
        }
      }
    </ng-template>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 12px;
      min-height: 100%;
      box-sizing: border-box;
      padding: 16px 12px 12px;
      padding-left: calc(12px + var(--app-safe-left));
      padding-bottom: calc(12px + var(--app-safe-bottom));
      background: var(--mat-sys-surface-container-lowest);
      color: var(--mat-sys-on-surface);
    }
    button,
    a {
      font-family: inherit;
    }
    .solo-lettori {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }
    .cerca {
      display: flex;
      align-items: center;
      gap: 10px;
      min-height: 40px;
      padding: 0 10px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface-container-low);
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-medium);
      cursor: pointer;
      transition: border-color 0.15s, background 0.15s;
    }
    .cerca:hover {
      border-color: var(--mat-sys-outline);
      background: var(--mat-sys-surface-container);
    }
    .cerca mat-icon {
      font-size: 20px;
      width: 20px;
      height: 20px;
    }
    .etichetta {
      flex: 1;
      text-align: left;
    }
    kbd {
      padding: 1px 6px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-extra-small);
      background: var(--mat-sys-surface);
      font: var(--mat-sys-label-small);
    }
    .menu {
      display: flex;
      flex-direction: column;
      gap: 2px;
      flex: 1;
    }
    .gruppo,
    .voce {
      display: flex;
      align-items: center;
      gap: 12px;
      width: 100%;
      min-height: 40px;
      box-sizing: border-box;
      padding: 0 10px;
      border: 0;
      border-radius: var(--mat-sys-corner-medium);
      background: none;
      color: var(--mat-sys-on-surface);
      font: var(--mat-sys-label-large);
      text-align: left;
      text-decoration: none;
      cursor: pointer;
      transition: background 0.15s, color 0.15s;
    }
    .gruppo:hover,
    .voce:hover {
      background: var(--mat-sys-surface-container-high);
    }
    .gruppo:focus-visible,
    .voce:focus-visible,
    .cerca:focus-visible,
    .esci:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 2px;
    }
    .riquadro {
      display: grid;
      place-items: center;
      flex: none;
      width: 28px;
      height: 28px;
      border-radius: var(--mat-sys-corner-small);
      background: var(--mat-sys-surface-container-high);
      color: var(--mat-sys-on-surface-variant);
      transition: background 0.15s, color 0.15s;
    }
    .riquadro mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
    .gruppo.attivo .riquadro,
    .gruppo[aria-expanded='true'] .riquadro {
      background: var(--mat-sys-primary);
      color: var(--mat-sys-on-primary);
    }
    .testo {
      flex: 1;
    }
    .freccia {
      font-size: 20px;
      width: 20px;
      height: 20px;
      color: var(--mat-sys-on-surface-variant);
      transition: transform 0.2s cubic-bezier(0.22, 1, 0.36, 1);
    }
    .gruppo[aria-expanded='true'] .freccia {
      transform: rotate(180deg);
    }
    .figli {
      display: flex;
      flex-direction: column;
      gap: 2px;
      margin: 2px 0 6px 24px;
      padding-left: 12px;
      border-left: 1px solid var(--mat-sys-outline-variant);
    }
    .voce {
      min-height: 36px;
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-medium);
    }
    .voce.corrente {
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
      font: var(--mat-sys-label-large);
    }
    .voce.corrente::before {
      content: '';
      flex: none;
      width: 6px;
      height: 6px;
      margin-right: -4px;
      border-radius: 50%;
      background: var(--mat-sys-tertiary);
    }
    .conteggio {
      min-width: 20px;
      padding: 0 6px;
      border-radius: 10px;
      background: var(--mat-sys-tertiary);
      color: var(--mat-sys-on-tertiary);
      font: var(--mat-sys-label-small);
      font-variant-numeric: tabular-nums;
      text-align: center;
    }
    .utente {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 12px 8px 0;
      border-top: 1px solid var(--mat-sys-outline-variant);
    }
    .avatar {
      display: grid;
      place-items: center;
      flex: none;
      width: 36px;
      height: 36px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
      font: var(--mat-sys-label-large);
    }
    .dati {
      display: flex;
      flex-direction: column;
      flex: 1;
      min-width: 0;
    }
    .dati strong {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font: var(--mat-sys-label-large);
    }
    .dati a {
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-small);
    }
    .esci {
      display: grid;
      place-items: center;
      width: 36px;
      height: 36px;
      border: 0;
      border-radius: var(--mat-sys-corner-full);
      background: none;
      color: var(--mat-sys-on-surface-variant);
      cursor: pointer;
    }
    .esci:hover {
      background: var(--mat-sys-surface-container-high);
    }
    @media (prefers-reduced-motion: reduce) {
      * {
        transition: none !important;
      }
    }
  `,
})
export class MenuComandiComponent {
  readonly voci = input.required<VoceMenu[]>();
  readonly badgeNotifiche = input(0);
  /** Emesso quando si sceglie una voce (il menu a scomparsa si chiude). */
  readonly scelta = output<void>();

  protected readonly profilo = inject(ProfiloService);
  protected readonly logout = inject(LogoutService);
  protected readonly contieneRotta = contieneRotta;
  private readonly dialog = inject(MatDialog);
  private readonly router = inject(Router);
  protected readonly nome = computed(() => this.profilo.me()?.name ?? this.profilo.me()?.username ?? '');
  protected readonly iniziali = computed(() =>
    this.nome()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0].toUpperCase())
      .join(''),
  );
  protected readonly url = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );
  /** Scelte esplicite dell'utente; finché manca, un gruppo è aperto se contiene la pagina corrente. */
  private readonly scelte = signal<Record<string, boolean>>({});

  protected aperto(v: VoceMenu): boolean {
    return this.scelte()[v.etichetta] ?? contieneRotta(v, this.url());
  }

  protected alterna(v: VoceMenu): void {
    this.scelte.update((s) => ({ ...s, [v.etichetta]: !this.aperto(v) }));
  }

  protected idDi(v: VoceMenu): string {
    return v.etichetta.toLowerCase().replace(/[^a-z0-9]+/g, '-');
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
    if (this.dialog.openDialogs.length > 0) {
      return;
    }
    this.dialog.open(PaletteComandiDialog, {
      data: vociNavigabili(this.voci()),
      width: '560px',
      maxWidth: '92vw',
      position: { top: '12vh' },
      autoFocus: 'first-tabbable',
    });
  }
}
