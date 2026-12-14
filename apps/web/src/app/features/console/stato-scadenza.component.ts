import { Component, computed, input } from '@angular/core';
import { StatoScadenza } from './console-api.service';
import { DUE_STATE_LABELS } from './console-labels';

/** Stato di una scadenza: sempre con il testo, il colore lo rafforza soltanto. */
@Component({
  selector: 'app-stato-scadenza',
  template: `<span class="stato" [class]="'stato ' + stato()" data-testid="due-state">{{
    testo()
  }}</span>`,
  styles: `
    .stato {
      display: inline-block;
      padding: 2px 10px;
      border-radius: var(--mat-sys-corner-full);
      font: var(--mat-sys-label-medium);
      white-space: nowrap;
      background: var(--mat-sys-surface-container-high);
      color: var(--mat-sys-on-surface-variant);
    }
    .paid {
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
    }
    .partial,
    .to_collect {
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .overdue {
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
    .cancelled {
      text-decoration: line-through;
    }
  `,
})
export class StatoScadenzaComponent {
  readonly stato = input.required<StatoScadenza>();
  readonly giorni = input(0);
  readonly testo = computed(() => {
    const base = DUE_STATE_LABELS[this.stato()] ?? this.stato();
    const g = this.giorni();
    return this.stato() === 'overdue' && g > 0
      ? `${base} · ${g} ${g === 1 ? 'giorno' : 'giorni'}`
      : base;
  });
}
