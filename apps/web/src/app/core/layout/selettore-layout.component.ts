import { Component, inject } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { DisposizioneMenu, LayoutService } from './layout.service';

const SCELTE: { valore: DisposizioneMenu; etichetta: string; icona: string; aiuto: string }[] = [
  {
    valore: 'laterale',
    etichetta: 'Laterale',
    icona: 'view_sidebar',
    aiuto: 'Menu in una barra a sinistra, riducibile alle icone',
  },
  {
    valore: 'superiore',
    etichetta: 'Superiore',
    icona: 'web_asset',
    aiuto: 'Menu in una barra orizzontale sotto la testata',
  },
  {
    valore: 'pannello',
    etichetta: 'Pannello',
    icona: 'left_panel_open',
    aiuto: 'Menu in un pannello a colori, apribile, ridotto alle icone o chiuso',
  },
];

/**
 * Selettore della disposizione del menu: controllo segmentato con icona che richiama i due schemi,
 * etichetta «Layout» e suggerimento al passaggio del mouse, così si capisce che la pagina è adattabile.
 */
@Component({
  selector: 'app-selettore-layout',
  imports: [MatIconModule, MatTooltipModule],
  template: `
    <div
      class="gruppo"
      role="radiogroup"
      aria-label="Disposizione del menu"
      data-testid="selettore-layout"
    >
      <span class="titolo" aria-hidden="true">
        <mat-icon>dashboard_customize</mat-icon>
        <span class="parola">Layout</span>
      </span>
      @for (s of scelte; track s.valore) {
        <button
          type="button"
          role="radio"
          class="scelta"
          [attr.aria-checked]="layout.disposizione() === s.valore"
          [class.attiva]="layout.disposizione() === s.valore"
          [matTooltip]="s.aiuto"
          [attr.aria-label]="'Menu ' + s.etichetta.toLowerCase() + ': ' + s.aiuto"
          [attr.data-testid]="'layout-' + s.valore"
          (click)="layout.scegli(s.valore)"
        >
          <mat-icon aria-hidden="true">{{ s.icona }}</mat-icon>
          <span class="testo">{{ s.etichetta }}</span>
        </button>
      }
    </div>
  `,
  styles: `
    :host {
      display: inline-flex;
      margin-right: 8px;
    }
    .gruppo {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      padding: 3px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-surface-container-low);
    }
    .titolo {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 0 8px 0 8px;
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-label-medium);
    }
    mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
    .scelta {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 30px;
      padding: 0 12px 0 10px;
      border: 0;
      border-radius: var(--mat-sys-corner-full);
      background: none;
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-label-large);
      cursor: pointer;
      transition:
        background 0.15s,
        color 0.15s;
    }
    .scelta:hover {
      background: var(--mat-sys-surface-container-high);
    }
    .scelta.attiva {
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .scelta:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 1px;
    }
    @media (max-width: 1280px) {
      .parola,
      .testo {
        display: none;
      }
      .scelta {
        padding: 0 8px;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .scelta {
        transition: none;
      }
    }
  `,
})
export class SelettoreLayoutComponent {
  protected readonly layout = inject(LayoutService);
  protected readonly scelte = SCELTE;
}
