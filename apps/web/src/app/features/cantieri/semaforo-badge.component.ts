import { Component, computed, input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { ETICHETTE_LIVELLO, Livello } from './semaforo';

const ICONE: Record<Livello | 'chiuso', string> = {
  ok: 'check_circle',
  attenzione: 'warning',
  critico: 'error',
  chiuso: 'lock',
};

/** Indicatore del semaforo: colore, icona e testo insieme, così non si affida al solo colore (accessibilità). */
@Component({
  selector: 'app-semaforo-badge',
  imports: [MatIconModule],
  template: `<span class="badge" [class]="'badge ' + livello()"
    ><mat-icon aria-hidden="true">{{ icona() }}</mat-icon
    >{{ testo() }}</span
  >`,
  styles: `
    .badge {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 10px 2px 6px;
      border-radius: var(--mat-sys-corner-full);
      font: var(--mat-sys-label-medium);
      white-space: nowrap;
    }
    .badge mat-icon {
      font-size: 16px;
      width: 16px;
      height: 16px;
    }
    .ok {
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
    }
    .attenzione {
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
    }
    .critico {
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
    .chiuso {
      background: var(--mat-sys-surface-container-high);
      color: var(--mat-sys-on-surface-variant);
    }
  `,
})
export class SemaforoBadge {
  readonly livello = input.required<Livello | 'chiuso'>();
  /** Testo al posto dell'etichetta predefinita (es. «Costi +7,2%»). */
  readonly etichetta = input<string | null>(null);
  readonly icona = computed(() => ICONE[this.livello()]);
  readonly testo = computed(() => this.etichetta() ?? ETICHETTE_LIVELLO[this.livello()]);
}
