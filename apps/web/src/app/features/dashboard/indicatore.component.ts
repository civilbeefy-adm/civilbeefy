import { Component, DestroyRef, effect, inject, input, signal } from '@angular/core';
import { MIGLIAIA_SEMPRE } from '../../shared/euro';

export type FormatoIndicatore = 'numero' | 'euro' | 'percentuale';

/**
 * Indicatore numerico: il valore sale in modo fluido fino al dato (se l'utente non ha chiesto di ridurre
 * il movimento). Senza dato mostra «—». Cifre a larghezza fissa, così il numero non «balla».
 */
@Component({
  selector: 'app-indicatore',
  template: `
    <span class="etichetta">{{ etichetta() }}</span>
    <span class="valore" [attr.aria-label]="etichetta() + ': ' + testo()">{{ testo() }}</span>
    @if (nota()) {
      <span class="nota">{{ nota() }}</span>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }
    .etichetta {
      font: var(--mat-sys-label-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .valore {
      font: var(--mat-sys-headline-medium);
      font-stretch: 88%;
      font-weight: 650;
      font-variant-numeric: tabular-nums;
      letter-spacing: -0.01em;
    }
    .nota {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
  `,
})
export class IndicatoreComponent {
  readonly etichetta = input.required<string>();
  /** Valore da mostrare; `null` quando il dato non c'è ancora. */
  readonly valore = input<number | null>(null);
  readonly formato = input<FormatoIndicatore>('numero');
  readonly nota = input<string>('');

  private readonly mostrato = signal<number | null>(null);
  private fotogramma = 0;

  protected testo(): string {
    const v = this.mostrato();
    if (v === null) {
      return '—';
    }
    switch (this.formato()) {
      case 'euro':
        return new Intl.NumberFormat('it-IT', {
          style: 'currency',
          currency: 'EUR',
          maximumFractionDigits: 0,
          ...MIGLIAIA_SEMPRE,
        }).format(v);
      case 'percentuale':
        return `${new Intl.NumberFormat('it-IT', { maximumFractionDigits: 1 }).format(v)}%`;
      default:
        return new Intl.NumberFormat('it-IT').format(Math.round(v));
    }
  }

  constructor() {
    inject(DestroyRef).onDestroy(() => cancelAnimationFrame(this.fotogramma));
    effect(() => {
      const fine = this.valore();
      cancelAnimationFrame(this.fotogramma);
      if (fine === null) {
        this.mostrato.set(null);
        return;
      }
      const ridotto =
        typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (ridotto) {
        this.mostrato.set(fine);
        return;
      }
      const inizio = performance.now();
      const durata = 900;
      const passo = (ora: number): void => {
        const t = Math.min(1, (ora - inizio) / durata);
        this.mostrato.set(fine * (1 - Math.pow(1 - t, 3)));
        if (t < 1) {
          this.fotogramma = requestAnimationFrame(passo);
        }
      };
      this.fotogramma = requestAnimationFrame(passo);
    });
  }
}
