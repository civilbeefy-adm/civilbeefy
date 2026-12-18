import { Component, computed, input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { PASSI, RichiestaOfferta, etichettaStato, indicePasso } from './offerte.model';

/**
 * La barra dei sei passi di una richiesta di offerta (voce 1.18b), letta come il tracciato di una consegna: i passi
 * fatti pieni, quello attuale evidenziato, i successivi vuoti. Una richiesta respinta o annullata mostra dove si è
 * fermata e lo dice a parole (lo stato non è mai solo un colore).
 */
@Component({
  selector: 'app-passi-richiesta',
  imports: [MatIconModule],
  template: `
    <ol
      class="tracciato"
      [class.compatto]="compatto()"
      [class.fermo]="fermo()"
      [attr.aria-label]="descrizione()"
    >
      @for (p of passi; track p.stato; let i = $index) {
        <li
          [class.fatto]="i < attuale() || (i === attuale() && !fermo())"
          [class.attuale]="i === attuale()"
          [attr.aria-current]="i === attuale() ? 'step' : null"
        >
          <span class="punto" aria-hidden="true">
            @if (i < attuale() || (i === attuale() && !fermo() && i === passi.length - 1)) {
              <mat-icon>check</mat-icon>
            } @else if (i === attuale() && fermo()) {
              <mat-icon>{{ richiesta().status === 'rejected' ? 'block' : 'undo' }}</mat-icon>
            }
          </span>
          @if (!compatto()) {
            <span class="nome">{{ p.breve }}</span>
          }
        </li>
      }
    </ol>
    @if (compatto()) {
      <span class="stato" [class.fermo]="fermo()">{{ etichetta() }}</span>
    }
  `,
  styles: `
    :host {
      display: flex;
      align-items: center;
      gap: 12px;
      min-width: 0;
    }
    .tracciato {
      --spessore: 4px;
      --punto: 20px;
      list-style: none;
      display: grid;
      grid-template-columns: repeat(6, minmax(0, 1fr));
      margin: 16px 0 0;
      padding: 0;
      flex: 1;
      min-width: 0;
    }
    .tracciato.compatto {
      --punto: 12px;
      --spessore: 3px;
      margin: 0;
      max-width: 220px;
    }
    li {
      position: relative;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 6px;
      text-align: center;
    }
    /* Il tratto che collega ogni punto al precedente. */
    li + li::before {
      content: '';
      position: absolute;
      top: calc(var(--punto) / 2 - var(--spessore) / 2);
      right: 50%;
      width: 100%;
      height: var(--spessore);
      background: var(--mat-sys-outline-variant);
      z-index: 0;
    }
    li.fatto + li.fatto::before,
    li.fatto + li.attuale::before {
      background: var(--mat-sys-primary);
    }
    .punto {
      position: relative;
      z-index: 1;
      display: grid;
      place-items: center;
      width: var(--punto);
      height: var(--punto);
      border-radius: 50%;
      background: var(--mat-sys-surface);
      border: var(--spessore) solid var(--mat-sys-outline-variant);
      box-sizing: border-box;
    }
    .punto mat-icon {
      font-size: 14px;
      width: 14px;
      height: 14px;
    }
    .compatto .punto mat-icon {
      display: none;
    }
    li.fatto .punto {
      background: var(--mat-sys-primary);
      border-color: var(--mat-sys-primary);
      color: var(--mat-sys-on-primary);
    }
    li.attuale .punto {
      box-shadow: 0 0 0 4px var(--mat-sys-primary-container);
    }
    .fermo li.attuale .punto {
      background: var(--mat-sys-error-container);
      border-color: var(--mat-sys-error);
      color: var(--mat-sys-on-error-container);
      box-shadow: none;
    }
    .nome {
      font: var(--mat-sys-label-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    li.attuale .nome {
      color: var(--mat-sys-on-surface);
      font-weight: 600;
    }
    .stato {
      font: var(--mat-sys-label-large);
      white-space: nowrap;
    }
    .stato.fermo {
      color: var(--mat-sys-error);
    }
    @media (max-width: 599px) {
      .nome {
        font: var(--mat-sys-label-small);
      }
    }
  `,
})
export class PassiRichiestaComponent {
  readonly richiesta = input.required<Pick<RichiestaOfferta, 'status' | 'previousStatus'>>();
  /** Nelle schede dell'elenco: solo i punti, con lo stato scritto accanto. */
  readonly compatto = input(false);

  protected readonly passi = PASSI;
  protected readonly attuale = computed(() => indicePasso(this.richiesta()));
  protected readonly fermo = computed(() =>
    ['rejected', 'cancelled'].includes(this.richiesta().status),
  );
  protected readonly etichetta = computed(() => etichettaStato(this.richiesta().status));
  protected readonly descrizione = computed(() =>
    this.fermo()
      ? `${this.etichetta()} al passo «${PASSI[this.attuale()].etichetta}»`
      : `Passo ${this.attuale() + 1} di 6: ${this.etichetta()}`,
  );
}
