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
      @for (g of voci(); track g.etichetta) {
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
    }
    .rail {
      width: 88px;
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding: 8px 4px;
      overflow-y: auto;
      background: var(--mat-sys-surface-container);
    }
    .gruppo {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 2px;
      padding: 8px 2px;
      border: 0;
      border-radius: var(--mat-sys-corner-medium);
      background: none;
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-label-small);
      text-align: center;
      cursor: pointer;
    }
    .gruppo:hover,
    .gruppo:focus-visible {
      background: var(--mat-sys-surface-container-high);
    }
    .gruppo.attivo,
    .gruppo.aperto {
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .pannello {
      width: 232px;
      padding: 8px;
      overflow-y: auto;
      border-left: 1px solid var(--mat-sys-outline-variant);
      background: var(--mat-sys-surface);
    }
    h2 {
      margin: 8px 12px;
      font: var(--mat-sys-title-medium);
    }
    .titolo {
      padding: 12px 12px 4px;
      font: var(--mat-sys-label-large);
      color: var(--mat-sys-on-surface-variant);
    }
    .voce {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 10px 12px;
      border-radius: var(--mat-sys-corner-full);
      color: var(--mat-sys-on-surface);
      text-decoration: none;
      font: var(--mat-sys-label-large);
    }
    .voce:hover,
    .voce:focus-visible {
      background: var(--mat-sys-surface-container-high);
    }
    .voce.corrente {
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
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
