import { Component, computed, input } from '@angular/core';

export interface Barra {
  etichetta: string;
  valore: number;
  /** Valore già formattato (es. «312 h»), per la descrizione e il suggerimento. */
  testo: string;
}

/**
 * Istogramma piccolo, una sola serie: barre sottili con l'estremità arrotondata sulla base, l'ultima piena (il
 * periodo in corso) e le altre più tenui. Ogni barra ha la sua descrizione (lettori di schermo e suggerimento al
 * passaggio); sotto, le etichette del periodo. Nessun colore porta da solo un significato.
 */
@Component({
  selector: 'app-barre',
  template: `
    <ol class="grafico" [attr.aria-label]="titolo()">
      @for (b of barre(); track b.etichetta; let ultima = $last) {
        <li [class.ultima]="ultima" [title]="b.etichetta + ': ' + b.testo">
          <span class="colonna">
            <span class="barra" [style.height.%]="altezza(b.valore)"></span>
          </span>
          <span class="etichetta" aria-hidden="true">{{ b.etichetta }}</span>
          <span class="solo-lettori">{{ b.etichetta }}: {{ b.testo }}</span>
        </li>
      }
    </ol>
  `,
  styles: `
    .grafico {
      display: grid;
      grid-auto-flow: column;
      grid-auto-columns: minmax(0, 1fr);
      gap: 4px;
      margin: 0;
      padding: 0;
      list-style: none;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    li {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 4px;
      min-width: 0;
    }
    .colonna {
      display: flex;
      align-items: flex-end;
      justify-content: center;
      width: 100%;
      height: var(--altezza-grafico, 72px);
    }
    .barra {
      width: min(100%, 18px);
      min-height: 2px;
      border-radius: 4px 4px 0 0;
      background: color-mix(in srgb, var(--mat-sys-primary) 45%, transparent);
    }
    .ultima .barra {
      background: var(--mat-sys-primary);
    }
    .etichetta {
      margin-bottom: 4px;
      font: var(--mat-sys-label-small);
      color: var(--mat-sys-on-surface-variant);
      white-space: nowrap;
    }
    .solo-lettori {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }
  `,
})
export class BarreComponent {
  readonly barre = input.required<Barra[]>();
  readonly titolo = input.required<string>();
  private readonly massimo = computed(() => Math.max(0, ...this.barre().map((b) => b.valore)));

  protected altezza(v: number): number {
    const max = this.massimo();
    return max > 0 ? Math.max(0, (v / max) * 100) : 0;
  }
}
