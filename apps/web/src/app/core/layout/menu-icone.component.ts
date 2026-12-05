import { Component, computed, inject, input, output, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatIconModule } from '@angular/material/icon';
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { filter, map } from 'rxjs';
import { VoceMenu } from './menu.config';
import { contieneRotta, righeGruppo } from './menu.filter';

/** Variante C: colonna stretta di icone (un gruppo ciascuna) con un pannello che mostra le voci del gruppo. */
@Component({
  selector: 'app-menu-icone',
  imports: [MatIconModule, RouterLink, RouterLinkActive],
  template: `
    <nav class="rail" aria-label="Gruppi del menu">
      @if (espandibile()) {
        <button
          type="button"
          class="gruppo espandi"
          aria-label="Espandi il menu"
          aria-expanded="false"
          (click)="espandi.emit()"
          data-testid="espandi-menu"
        >
          <mat-icon aria-hidden="true">chevron_right</mat-icon>
        </button>
      }
      @for (g of voci(); track g.etichetta) {
        @if (!g.figli) {
          <a
            class="gruppo"
            [routerLink]="g.rotta"
            routerLinkActive="attivo"
            ariaCurrentWhenActive="page"
            [routerLinkActiveOptions]="{ exact: !g.prefisso }"
            (click)="chiudi(); scelta.emit()"
          >
            <mat-icon aria-hidden="true">{{ g.icona }}</mat-icon>
            <span>{{ g.etichetta }}</span>
          </a>
        } @else {
        <button
          type="button"
          class="gruppo"
          [class.attivo]="contieneRotta(g, url())"
          [class.aperto]="aperto()?.etichetta === g.etichetta"
          [attr.aria-expanded]="aperto()?.etichetta === g.etichetta"
          [attr.aria-controls]="'pannello-menu'"
          [attr.aria-current]="contieneRotta(g, url()) ? 'true' : null"
          (click)="alterna(g)"
        >
          <mat-icon aria-hidden="true">{{ g.icona }}</mat-icon>
          <span>{{ g.etichetta }}</span>
        </button>
        }
      }
    </nav>
    @if (aperto(); as g) {
      <nav id="pannello-menu" class="pannello" [attr.aria-label]="g.etichetta" (keydown.escape)="chiudi()">
        <h2>{{ g.etichetta }}</h2>
        @for (r of righe(); track $index) {
          @if (r.tipo === 'titolo') {
            <div class="titolo">{{ r.etichetta }}</div>
          } @else {
            <a
              class="voce"
              [routerLink]="r.voce.rotta"
              routerLinkActive="corrente"
              ariaCurrentWhenActive="page"
              [routerLinkActiveOptions]="{ exact: !r.voce.prefisso }"
              (click)="chiudi(); scelta.emit()"
            >
              {{ r.voce.etichetta }}
              @if (r.voce.rotta === '/notifiche' && badgeNotifiche() > 0) {
                <span class="count">{{ badgeNotifiche() }}</span>
              }
            </a>
          }
        }
      </nav>
    }
  `,
  styles: `
    :host {
      display: flex;
      height: 100%;
      --rail-sfondo: var(--mat-sys-inverse-surface);
      --rail-testo: var(--mat-sys-inverse-on-surface);
      --rail-passaggio: color-mix(in srgb, var(--mat-sys-inverse-on-surface) 12%, transparent);
      --rail-selezione: var(--mat-sys-surface);
      --rail-selezione-testo: var(--mat-sys-on-surface);
      --rail-fuoco: var(--mat-sys-inverse-primary);
    }
    :host(.primario) {
      --rail-sfondo: var(--mat-sys-primary);
      --rail-testo: var(--mat-sys-on-primary);
      --rail-passaggio: color-mix(in srgb, var(--mat-sys-on-primary) 14%, transparent);
      --rail-selezione: var(--mat-sys-tertiary);
      --rail-selezione-testo: var(--mat-sys-on-tertiary);
      --rail-fuoco: var(--mat-sys-on-primary);
    }
    .rail {
      width: 88px;
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding: 12px 8px;
      overflow-y: auto;
      background: var(--rail-sfondo);
      color: var(--rail-testo);
    }
    .gruppo {
      text-decoration: none;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 2px;
      padding: 8px 2px;
      border: 0;
      border-radius: var(--mat-sys-corner-medium);
      background: none;
      color: inherit;
      font: var(--mat-sys-label-small);
      text-align: center;
      cursor: pointer;
    }
    .gruppo:hover {
      background: var(--rail-passaggio);
    }
    .gruppo:focus-visible {
      outline: 2px solid var(--rail-fuoco);
    }
    .gruppo.aperto {
      background: var(--rail-selezione);
      color: var(--rail-selezione-testo);
    }
    .espandi {
      align-self: center;
      width: 40px;
      height: 40px;
      justify-content: center;
      padding: 0;
      margin-bottom: 4px;
    }
    /* Gruppo della pagina corrente: barra di accento a sinistra. */
    .gruppo.attivo {
      box-shadow: inset 3px 0 0 var(--mat-sys-tertiary);
    }
    .pannello {
      width: 232px;
      padding: 12px 8px;
      overflow-y: auto;
      background: var(--mat-sys-surface);
      color: var(--mat-sys-on-surface);
      border-right: 1px solid var(--mat-sys-outline-variant);
    }
    h2 {
      margin: 4px 12px 8px;
      padding-bottom: 12px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
      font: var(--mat-sys-title-medium);
    }
    .titolo {
      padding: 14px 12px 4px;
      font: var(--mat-sys-title-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .voce {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 10px 12px;
      border-radius: var(--mat-sys-corner-small);
      color: var(--mat-sys-on-surface);
      text-decoration: none;
      font: var(--mat-sys-label-large);
    }
    .voce:hover {
      background: var(--mat-sys-surface-container-high);
    }
    .voce:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
    }
    .voce.corrente {
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
      font-weight: 600;
    }
    .count {
      padding: 2px 6px;
      background: var(--mat-sys-tertiary);
      color: var(--mat-sys-on-tertiary);
      border-radius: var(--mat-sys-corner-full);
      font: var(--mat-sys-label-medium);
    }
  `,
})
export class MenuIconeComponent {
  readonly voci = input.required<VoceMenu[]>();
  readonly badgeNotifiche = input(0);
  readonly scelta = output<void>();
  /** Usata dalla variante A compressa: stesso colore del tema e pulsante per riaprire il menu. */
  readonly espandibile = input(false);
  readonly espandi = output<void>();

  protected readonly contieneRotta = contieneRotta;
  private readonly router = inject(Router);
  protected readonly url = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );
  private readonly scelto = signal<string | null>(null);
  protected readonly aperto = computed(() => this.voci().find((g) => g.etichetta === this.scelto()) ?? null);
  protected readonly righe = computed(() => {
    const g = this.aperto();
    return g ? righeGruppo(g) : [];
  });

  protected alterna(g: VoceMenu): void {
    this.scelto.update((s) => (s === g.etichetta ? null : g.etichetta));
  }

  protected chiudi(): void {
    this.scelto.set(null);
  }
}
