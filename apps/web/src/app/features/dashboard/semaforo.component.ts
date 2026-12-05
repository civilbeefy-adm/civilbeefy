import { Component, computed, input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';

export type StatoSemaforo = 'verde' | 'giallo' | 'rosso' | 'nd';

const ICONE: Record<StatoSemaforo, string> = {
  verde: 'check_circle',
  giallo: 'warning',
  rosso: 'error',
  nd: 'remove_circle',
};
const PAROLE: Record<StatoSemaforo, string> = {
  verde: 'In regola',
  giallo: 'Attenzione',
  rosso: 'Critico',
  nd: 'Nessun dato',
};

/** Stato verde/giallo/rosso: mai solo colore, c'è sempre l'icona e la parola. */
@Component({
  selector: 'app-semaforo',
  imports: [MatIconModule],
  template: `
    <mat-icon class="spia" [class]="stato()" aria-hidden="true">{{ icona() }}</mat-icon>
    <span class="nome">{{ etichetta() }}</span>
    <span class="stato">{{ parola() }}</span>
  `,
  styles: `
    :host {
      display: flex;
      align-items: center;
      gap: 12px;
      min-width: 0;
    }
    .nome {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font: var(--mat-sys-body-medium);
    }
    .stato {
      font: var(--mat-sys-label-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .spia.verde {
      color: var(--app-success);
    }
    .spia.giallo {
      color: var(--app-warning);
    }
    .spia.rosso {
      color: var(--mat-sys-error);
    }
    .spia.nd {
      color: var(--mat-sys-outline);
    }
  `,
})
export class SemaforoComponent {
  readonly stato = input<StatoSemaforo>('nd');
  readonly etichetta = input.required<string>();
  protected readonly icona = computed(() => ICONE[this.stato()]);
  protected readonly parola = computed(() => PAROLE[this.stato()]);
}
