import { NgTemplateOutlet } from '@angular/common';
import { Component, inject, input, output, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatIconModule } from '@angular/material/icon';
import { MatListModule } from '@angular/material/list';
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { filter, map } from 'rxjs';
import { VoceMenu } from './menu.config';
import { contieneRotta } from './menu.filter';

/** Variante A: barra laterale con gruppi a fisarmonica (i sottogruppi si aprono nello stesso modo). */
@Component({
  selector: 'app-menu-fisarmonica',
  imports: [NgTemplateOutlet, MatIconModule, MatListModule, RouterLink, RouterLinkActive],
  template: `
    <nav aria-label="Menu principale">
      <mat-nav-list>
        <ng-container *ngTemplateOutlet="livello; context: { $implicit: voci(), profondita: 0 }" />
      </mat-nav-list>
    </nav>

    <ng-template #livello let-elenco let-profondita="profondita">
      @for (v of elenco; track v.etichetta) {
        @if (v.figli) {
          <button
            mat-list-item
            type="button"
            class="gruppo"
            [class.annidato]="profondita > 0"
            [attr.aria-expanded]="aperto(v)"
            [attr.aria-controls]="'menu-' + idDi(v)"
            [activated]="!aperto(v) && contieneRotta(v, url())"
            (click)="alterna(v)"
          >
            @if (v.icona) {
              <mat-icon matListItemIcon>{{ v.icona }}</mat-icon>
            }
            <span matListItemTitle>{{ v.etichetta }}</span>
            <mat-icon matListItemMeta aria-hidden="true">{{ aperto(v) ? 'expand_less' : 'expand_more' }}</mat-icon>
          </button>
          @if (aperto(v)) {
            <div [id]="'menu-' + idDi(v)" role="group" [attr.aria-label]="v.etichetta" class="figli">
              <ng-container *ngTemplateOutlet="livello; context: { $implicit: v.figli, profondita: profondita + 1 }" />
            </div>
          }
        } @else {
          <a
            mat-list-item
            [class.annidato]="profondita > 0"
            [routerLink]="v.rotta"
            routerLinkActive
            #rla="routerLinkActive"
            ariaCurrentWhenActive="page"
            [routerLinkActiveOptions]="{ exact: !v.prefisso }"
            [activated]="rla.isActive"
            (click)="scelta.emit()"
          >
            <span matListItemTitle>{{ v.etichetta }}</span>
            @if (v.rotta === '/notifiche' && badgeNotifiche() > 0) {
              <span matListItemMeta><span class="count">{{ badgeNotifiche() }}</span></span>
            }
          </a>
        }
      }
    </ng-template>
  `,
  styles: `
    :host {
      display: block;
      padding: 8px;
      padding-left: calc(8px + var(--app-safe-left));
      padding-bottom: calc(8px + var(--app-safe-bottom));
    }
    .annidato {
      padding-left: 24px;
    }
    .figli .figli .annidato {
      padding-left: 40px;
    }
    .count {
      display: inline-block;
      min-width: 20px;
      padding: 2px 6px;
      box-sizing: border-box;
      text-align: center;
      background: var(--mat-sys-tertiary);
      color: var(--mat-sys-on-tertiary);
      border-radius: var(--mat-sys-corner-full);
      font: var(--mat-sys-label-medium);
      line-height: 16px;
    }
  `,
})
export class MenuFisarmonicaComponent {
  readonly voci = input.required<VoceMenu[]>();
  readonly badgeNotifiche = input(0);
  /** Emesso quando si sceglie una voce (il menu a scomparsa si chiude). */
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
