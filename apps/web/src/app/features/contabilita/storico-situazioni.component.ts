import { Component, computed, input, output } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { dataIt } from './contabilita.model';
import { Situazione, andamentoUtile, calcolaSituazione, percentuale } from './situazione.model';

/** Le date delle situazioni di un cantiere, da scegliere, con il piccolo grafico dell'utile % delle confermate. */
@Component({
  selector: 'app-storico-situazioni',
  imports: [MatIconModule],
  template: `
    <section class="storico" aria-labelledby="storico-titolo">
      <h2 id="storico-titolo" class="nascosto">Storico delle situazioni</h2>
      <div class="date" role="group" aria-label="Scegli la situazione">
        @for (s of situazioni(); track s.id) {
          <button
            type="button"
            class="data"
            [class.scelta]="s.id === sceltaId()"
            [attr.aria-pressed]="s.id === sceltaId()"
            (click)="scegli.emit(s)"
            [attr.data-testid]="'statement-' + s.asOf"
          >
            <mat-icon aria-hidden="true">{{
              s.status === 'confirmed' ? 'lock' : 'edit_note'
            }}</mat-icon>
            <span class="quando">{{ dataIt(s.asOf) }}</span>
            <span class="come">{{ s.status === 'confirmed' ? utileDi(s) : 'Bozza' }}</span>
          </button>
        }
      </div>
      @if (andamento().length > 1) {
        <figure class="grafico">
          <svg
            [attr.viewBox]="'0 0 ' + grafico().w + ' ' + grafico().h"
            preserveAspectRatio="none"
            role="img"
            [attr.aria-label]="grafico().descrizione"
          >
            <line
              class="zero"
              x1="0"
              [attr.x2]="grafico().w"
              [attr.y1]="grafico().zero"
              [attr.y2]="grafico().zero"
            />
            <polyline class="linea" [attr.points]="grafico().linea" />
            @for (p of grafico().punti; track p.id) {
              <circle [class.negativo]="p.valore < 0" [attr.cx]="p.x" [attr.cy]="p.y" r="4" />
            }
          </svg>
          <figcaption>
            <span>Utile % delle situazioni confermate (colonna rettificata)</span>
            <span class="estremi"
              >{{ dataIt(andamento()[0].asOf) }} →
              {{ dataIt(andamento()[andamento().length - 1].asOf) }}</span
            >
          </figcaption>
        </figure>
      }
    </section>
  `,
  styles: `
    :host {
      display: block;
    }
    .nascosto {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
    .storico {
      display: flex;
      flex-wrap: wrap;
      align-items: stretch;
      gap: 16px 24px;
      margin-bottom: 24px;
    }
    .date {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      flex: 1 1 360px;
      align-content: flex-start;
    }
    .data {
      display: grid;
      grid-template-columns: auto auto;
      grid-template-areas: 'icona quando' 'icona come';
      column-gap: 8px;
      align-items: center;
      min-height: 52px;
      padding: 6px 14px 6px 10px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface);
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
      transition: background-color 150ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    .data:hover {
      background: var(--mat-sys-surface-container-low);
    }
    .data:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 2px;
    }
    .data.scelta {
      border-color: var(--mat-sys-primary);
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
    }
    .data mat-icon {
      grid-area: icona;
      font-size: 20px;
      width: 20px;
      height: 20px;
    }
    .quando {
      grid-area: quando;
      font: var(--mat-sys-title-small);
      font-variant-numeric: tabular-nums;
    }
    .come {
      grid-area: come;
      font: var(--mat-sys-label-small);
      font-variant-numeric: tabular-nums;
      opacity: 0.85;
    }
    .grafico {
      flex: 0 1 340px;
      margin: 0;
      padding: 10px 14px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface);
    }
    .grafico svg {
      display: block;
      width: 100%;
      height: 64px;
      overflow: visible;
    }
    .grafico .zero {
      stroke: var(--mat-sys-outline-variant);
      stroke-dasharray: 3 3;
      vector-effect: non-scaling-stroke;
    }
    .grafico .linea {
      fill: none;
      stroke: var(--mat-sys-primary);
      stroke-width: 2;
      vector-effect: non-scaling-stroke;
    }
    .grafico circle {
      fill: var(--mat-sys-primary);
      stroke: var(--mat-sys-surface);
      stroke-width: 2;
      vector-effect: non-scaling-stroke;
    }
    .grafico circle.negativo {
      fill: var(--mat-sys-error);
    }
    .grafico figcaption {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 4px 12px;
      margin-top: 6px;
      font: var(--mat-sys-label-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .estremi {
      font-variant-numeric: tabular-nums;
    }
    @media (max-width: 900px) {
      .grafico {
        flex-basis: 100%;
      }
      .date {
        flex-wrap: nowrap;
        overflow-x: auto;
        scrollbar-width: none;
        padding-bottom: 2px;
      }
      .data {
        flex: 0 0 auto;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .data {
        transition: none;
      }
    }
  `,
})
export class StoricoSituazioniComponent {
  readonly situazioni = input.required<readonly Situazione[]>();
  readonly sceltaId = input<string | undefined>();
  readonly scegli = output<Situazione>();

  protected readonly dataIt = dataIt;
  protected readonly andamento = computed(() => andamentoUtile(this.situazioni()));

  /** Una linea con un punto per situazione confermata, la linea dello zero tratteggiata. */
  protected readonly grafico = computed(() => {
    const dati = this.andamento();
    const w = 300;
    const h = 64;
    const valori = dati.map((d) => d.pct ?? 0);
    const max = Math.max(1, ...valori);
    const min = Math.min(0, ...valori);
    const y = (v: number) => 6 + ((max - v) / (max - min || 1)) * (h - 12);
    const x = (i: number) => (dati.length === 1 ? w / 2 : 6 + (i * (w - 12)) / (dati.length - 1));
    const punti = dati.map((d, i) => ({ id: d.id, x: x(i), y: y(d.pct ?? 0), valore: d.pct ?? 0 }));
    return {
      w,
      h,
      zero: y(0),
      punti,
      linea: punti.map((p) => `${p.x},${p.y}`).join(' '),
      descrizione:
        'Andamento dell’utile %: ' +
        dati.map((d) => `${dataIt(d.asOf)} ${percentuale(d.pct)}`).join(', '),
    };
  });

  protected utileDi(s: Situazione): string {
    return s.snapshot
      ? `utile ${percentuale(calcolaSituazione(s, s.snapshot).rettificata.utilePct)}`
      : '';
  }
}
