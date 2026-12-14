import { Component, computed, inject, input } from '@angular/core';
import { BrandingService, DEFAULT_BRANDING } from './branding.service';

/**
 * Logo dell'applicazione. Con il marchio di prodotto disegna l'esagono e il nome in due parti
 * («civil» + «beefy» nel riquadro giallo); i colori vengono dalle variabili di sistema, quindi
 * funziona in chiaro, in scuro e con l'accento del cliente. Con un logo del cliente (config.json)
 * mostra l'immagine e il nome. L'altezza si regola con `--logo-size` (default 36px).
 */
@Component({
  selector: 'app-logo',
  template: `
    @if (prodotto()) {
      <svg class="mark" viewBox="18 18.4 64 64" aria-hidden="true">
        <polygon
          class="top"
          points="50.00,20.45 63.42,28.20 63.42,43.70 50.00,51.45 36.58,43.70 36.58,28.20"
        />
        <polygon
          class="base"
          points="33.78,48.55 47.20,56.30 47.20,71.80 33.78,79.55 20.35,71.80 20.35,56.30"
        />
        <polygon
          class="base"
          points="66.22,48.55 79.65,56.30 79.65,71.80 66.22,79.55 52.80,71.80 52.80,56.30"
        />
        <circle class="dot" cx="50" cy="35.95" r="4.6" />
      </svg>
    } @else {
      <img [src]="branding.logoUrl()" alt="" class="img" />
    }
    <span class="wordmark" [class.product]="prodotto()">
      @if (parti().resto) {
        <span class="first">{{ parti().inizio }}</span>
        <span class="pill">{{ parti().resto }}</span>
      } @else {
        <span class="first">{{ parti().inizio }}</span>
      }
    </span>
  `,
  host: {
    role: 'img',
    '[attr.aria-label]': 'branding.name()',
    '[class.solo-simbolo]': 'soloSimbolo()',
  },
  styles: `
    :host {
      display: inline-flex;
      align-items: center;
      gap: calc(var(--logo-size, 36px) * 0.3);
      height: var(--logo-size, 36px);
      line-height: 1;
    }
    :host(.solo-simbolo) .wordmark {
      display: none;
    }
    .mark,
    .img {
      height: 100%;
      width: auto;
      flex: none;
    }
    .top {
      fill: var(--mat-sys-tertiary);
      stroke: var(--mat-sys-tertiary);
    }
    .base {
      fill: var(--mat-sys-on-surface);
      stroke: var(--mat-sys-on-surface);
    }
    .dot {
      fill: var(--mat-sys-on-tertiary);
    }
    .top,
    .base {
      stroke-width: 3;
      stroke-linejoin: round;
    }
    .wordmark {
      display: inline-flex;
      align-items: center;
      gap: 0.22em;
      font-size: calc(var(--logo-size, 36px) * 0.62);
      font-weight: 800;
      letter-spacing: -0.02em;
      white-space: nowrap;
      color: var(--mat-sys-on-surface);
    }
    .product {
      text-transform: lowercase;
    }
    .pill {
      padding: 0.12em 0.4em 0.16em;
      border-radius: 0.3em;
      background: var(--mat-sys-tertiary);
      color: var(--mat-sys-on-tertiary);
    }
  `,
})
export class LogoComponent {
  /** Solo il simbolo, senza il nome (pulsanti tondi e spazi stretti). */
  readonly soloSimbolo = input(false);
  readonly branding = inject(BrandingService);
  readonly prodotto = computed(() => this.branding.logoUrl() === DEFAULT_BRANDING.logoUrl);
  /** Nome diviso in «inizio» e ultima parola (quella nel riquadro giallo). */
  readonly parti = computed(() => {
    const parole = this.branding.name().trim().split(/\s+/);
    return parole.length > 1
      ? { inizio: parole.slice(0, -1).join(' '), resto: parole[parole.length - 1] }
      : { inizio: parole[0], resto: '' };
  });
}
