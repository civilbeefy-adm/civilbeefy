import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatIconModule } from '@angular/material/icon';
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { filter, map } from 'rxjs';
import { LogoutService } from '../autenticazione/logout.service';
import { ProfiloService } from '../profilo/profilo.service';
import { VoceMenu } from './menu.config';
import { contieneRotta } from './menu.filter';

/**
 * Variante A: barra laterale scura con blocco utente in alto, gruppi a fisarmonica con guida visiva
 * per i sottomenu, voce attiva a pillola e collegamenti Profilo / Esci in fondo.
 */
@Component({
  selector: 'app-menu-fisarmonica',
  imports: [NgTemplateOutlet, MatIconModule, RouterLink, RouterLinkActive],
  template: `
    <div class="utente">
      <span class="avatar" aria-hidden="true">{{ iniziali() }}</span>
      <div class="dati">
        <strong>{{ nome() }}</strong>
        <span>{{ profilo.me()?.email ?? '' }}</span>
      </div>
      @if (comprimibile()) {
        <button
          type="button"
          class="comprimi"
          aria-label="Comprimi il menu"
          aria-expanded="true"
          (click)="comprimi.emit()"
          data-testid="comprimi-menu"
        >
          <mat-icon aria-hidden="true">chevron_left</mat-icon>
        </button>
      }
    </div>

    <nav aria-label="Menu principale" class="menu">
      <ng-container *ngTemplateOutlet="livello; context: { $implicit: voci(), profondita: 0 }" />
    </nav>

    <div class="piede">
      <a routerLink="/profilo" (click)="scelta.emit()">Profilo</a>
      <span aria-hidden="true">|</span>
      <button type="button" (click)="logout.logout()">Esci</button>
    </div>

    <ng-template #livello let-elenco let-profondita="profondita">
      @for (v of elenco; track v.etichetta) {
        @if (v.figli) {
          <button
            type="button"
            class="voce gruppo"
            [class.attivo]="!aperto(v) && contieneRotta(v, url())"
            [attr.aria-expanded]="aperto(v)"
            [attr.aria-controls]="'menu-' + idDi(v)"
            (click)="alterna(v)"
          >
            @if (v.icona) {
              <mat-icon aria-hidden="true">{{ v.icona }}</mat-icon>
            }
            <span class="testo">{{ v.etichetta }}</span>
            <mat-icon class="freccia" aria-hidden="true">{{ aperto(v) ? 'expand_less' : 'expand_more' }}</mat-icon>
          </button>
          @if (aperto(v)) {
            <div [id]="'menu-' + idDi(v)" role="group" [attr.aria-label]="v.etichetta" class="figli">
              <ng-container *ngTemplateOutlet="livello; context: { $implicit: v.figli, profondita: profondita + 1 }" />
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
            @if (v.icona) {
              <mat-icon aria-hidden="true">{{ v.icona }}</mat-icon>
            }
            <span class="testo">{{ v.etichetta }}</span>
            @if (v.rotta === '/notifiche' && badgeNotifiche() > 0) {
              <span class="count">{{ badgeNotifiche() }}</span>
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
      min-height: 100%;
      box-sizing: border-box;
      padding: 16px 12px;
      padding-left: calc(12px + var(--app-safe-left));
      padding-bottom: calc(12px + var(--app-safe-bottom));
      background: var(--mat-sys-primary);
      color: var(--mat-sys-on-primary);
      --guida: color-mix(in srgb, var(--mat-sys-on-primary) 30%, transparent);
      --passaggio: color-mix(in srgb, var(--mat-sys-on-primary) 14%, transparent);
    }
    .utente {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 4px 8px 16px;
      margin-bottom: 8px;
      border-bottom: 1px solid var(--guida);
    }
    .comprimi {
      flex: none;
      display: grid;
      place-items: center;
      width: 32px;
      height: 32px;
      padding: 0;
      border: 0;
      border-radius: var(--mat-sys-corner-full);
      background: none;
      color: inherit;
      cursor: pointer;
    }
    .comprimi:hover {
      background: var(--passaggio);
    }
    .avatar {
      flex: none;
      display: grid;
      place-items: center;
      width: 40px;
      height: 40px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
      font: var(--mat-sys-title-small);
    }
    .dati {
      flex: 1;
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .dati strong {
      font: var(--mat-sys-title-small);
    }
    .dati span {
      font: var(--mat-sys-body-small);
      opacity: 0.75;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .menu {
      flex: 1;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .voce {
      display: flex;
      align-items: center;
      gap: 12px;
      width: 100%;
      box-sizing: border-box;
      padding: 10px 12px;
      border: 0;
      border-radius: var(--mat-sys-corner-small);
      background: none;
      color: inherit;
      font: var(--mat-sys-label-large);
      text-align: left;
      text-decoration: none;
      cursor: pointer;
    }
    .voce:hover {
      background: var(--passaggio);
    }
    .voce:focus-visible {
      outline: 2px solid var(--mat-sys-on-primary);
      outline-offset: 1px;
    }
    .testo {
      flex: 1;
    }
    .freccia {
      opacity: 0.75;
    }
    /* Voce selezionata: accento del marchio come riempimento, ben distinto dallo sfondo del tema. */
    .voce.corrente {
      background: var(--mat-sys-tertiary);
      color: var(--mat-sys-on-tertiary);
      font-weight: 600;
    }
    .voce.corrente .count {
      background: var(--mat-sys-error);
      color: var(--mat-sys-on-error);
    }
    /* Gruppo chiuso che contiene la pagina corrente: barra di accento a sinistra. */
    .voce.attivo {
      background: var(--passaggio);
      box-shadow: inset 3px 0 0 var(--mat-sys-tertiary);
    }
    .figli {
      display: flex;
      flex-direction: column;
      gap: 2px;
      margin: 2px 0 6px 24px;
      padding-left: 8px;
      border-left: 1px solid var(--guida);
    }
    .figli .voce {
      padding: 8px 12px;
      font: var(--mat-sys-body-medium);
    }
    .count {
      padding: 2px 6px;
      background: var(--mat-sys-tertiary);
      color: var(--mat-sys-on-tertiary);
      border-radius: var(--mat-sys-corner-full);
      font: var(--mat-sys-label-medium);
      line-height: 16px;
    }
    .piede {
      display: flex;
      gap: 8px;
      padding: 16px 12px 0;
      margin-top: 8px;
      border-top: 1px solid var(--guida);
      font: var(--mat-sys-body-small);
    }
    .piede a,
    .piede button {
      padding: 0;
      border: 0;
      background: none;
      color: inherit;
      font: inherit;
      opacity: 0.8;
      cursor: pointer;
      text-decoration: none;
    }
    .piede a:hover,
    .piede button:hover {
      opacity: 1;
      text-decoration: underline;
    }
    .piede a:focus-visible,
    .piede button:focus-visible {
      outline: 2px solid var(--mat-sys-on-primary);
    }
  `,
})
export class MenuFisarmonicaComponent {
  readonly voci = input.required<VoceMenu[]>();
  readonly badgeNotifiche = input(0);
  /** Emesso quando si sceglie una voce (il menu a scomparsa si chiude). */
  readonly scelta = output<void>();
  /** Mostra il pulsante che riduce il menu alla barra di icone. */
  readonly comprimibile = input(false);
  readonly comprimi = output<void>();

  protected readonly profilo = inject(ProfiloService);
  protected readonly logout = inject(LogoutService);
  protected readonly contieneRotta = contieneRotta;
  protected readonly nome = computed(() => this.profilo.me()?.name ?? this.profilo.me()?.username ?? '');
  protected readonly iniziali = computed(() =>
    this.nome()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0].toUpperCase())
      .join(''),
  );
  private readonly router = inject(Router);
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
}
