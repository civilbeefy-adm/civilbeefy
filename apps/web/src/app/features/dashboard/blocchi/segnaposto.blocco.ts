import { Component, input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { FormatoIndicatore, IndicatoreComponent } from '../indicatore.component';
import { SemaforoComponent } from '../semaforo.component';

export interface IndicatoreSegnaposto {
  etichetta: string;
  formato: FormatoIndicatore;
}

export type AnteprimaSegnaposto = 'indicatori' | 'semaforo' | 'elenco' | 'azione';

/**
 * Blocco di un modulo non ancora esistente: mostra la forma che avrà, senza dati, e dice cosa serve per
 * valorizzarlo. Nessun numero d'esempio: un dato finto sulla dashboard di un cliente è peggio di un vuoto.
 */
@Component({
  selector: 'app-blocco-segnaposto',
  imports: [IndicatoreComponent, MatIconModule, SemaforoComponent],
  template: `
    <div class="anteprima" aria-hidden="true">
      @switch (anteprima()) {
        @case ('indicatori') {
          <div class="indicatori">
            @for (i of indicatori(); track i.etichetta) {
              <app-indicatore [etichetta]="i.etichetta" [formato]="i.formato" />
            }
          </div>
        }
        @case ('semaforo') {
          <app-semaforo etichetta="Cantiere 1" stato="nd" />
          <app-semaforo etichetta="Cantiere 2" stato="nd" />
          <app-semaforo etichetta="Cantiere 3" stato="nd" />
        }
        @case ('azione') {
          <button type="button" class="azione" tabindex="-1" disabled>Compila il rapportino</button>
        }
        @default {
          <span class="riga"></span>
          <span class="riga corta"></span>
          <span class="riga"></span>
        }
      }
    </div>
    <p class="nota" data-testid="segnaposto-nota">
      <mat-icon aria-hidden="true">hourglass_empty</mat-icon>
      Da valorizzare dopo l'implementazione del modulo {{ modulo() }}.
    </p>
  `,
  styles: `
    .anteprima {
      display: flex;
      flex-direction: column;
      gap: 12px;
      margin-bottom: 16px;
      opacity: 0.55;
    }
    .indicatori {
      display: flex;
      flex-wrap: wrap;
      gap: 16px 40px;
    }
    .riga {
      height: 12px;
      border-radius: 6px;
      background: var(--mat-sys-surface-container-high);
    }
    .riga.corta {
      width: 60%;
    }
    .azione {
      align-self: flex-start;
      min-height: 48px;
      padding: 0 24px;
      border: 0;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-surface-container-high);
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-label-large);
    }
    .nota {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 0;
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .nota mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
  `,
})
export class SegnapostoBlocco {
  readonly modulo = input.required<string>();
  readonly anteprima = input<AnteprimaSegnaposto>('elenco');
  /** Indicatori dell'anteprima «indicatori»: quelli che il modulo vero mostrerà. */
  readonly indicatori = input<IndicatoreSegnaposto[]>([]);
}
