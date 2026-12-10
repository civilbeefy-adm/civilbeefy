import { Component, computed, input, output } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { Livelli } from './gerarchia';
import { Cella, cella, colonne } from './matrice';
import { PermessoConcedibile, Ruolo } from './ruoli.service';

interface Riga {
  code: string;
  ruolo: Ruolo;
  livello: number;
  primoDelLivello: boolean;
  celle: Cella[];
}

/**
 * Confronto permessi: i ruoli in ordine di gerarchia (i livelli sono le fasce) contro i moduli del catalogo. Ogni
 * cella dice cosa può fare il ruolo nel modulo: voci in modifica, voci in sola consultazione, su quante ce ne sono.
 * Serve a controllare che la gerarchia scelta abbia senso rispetto a ciò che i ruoli possono fare. Sola lettura.
 */
@Component({
  selector: 'app-matrice-ruoli',
  imports: [MatIconModule],
  template: `
    <div class="legenda" aria-hidden="true">
      <span
        ><span class="cella modifica"><mat-icon>edit</mat-icon></span> Modifica</span
      >
      <span
        ><span class="cella consulta"><mat-icon>visibility</mat-icon></span> Consultazione</span
      >
      <span><span class="cella nessuno">–</span> Nessun permesso</span>
      <span class="muted">Numero: voci del modulo concesse su quelle esistenti.</span>
    </div>
    <div class="scorri" tabindex="0" role="region" aria-label="Confronto dei permessi tra i ruoli">
      <table>
        <thead>
          <tr>
            <th scope="col" class="lv">Livello</th>
            <th scope="col" class="ruolo">Ruolo</th>
            @for (c of intestazioni(); track c.modulo) {
              <th scope="col">{{ c.modulo }}</th>
            }
          </tr>
        </thead>
        <tbody>
          @for (r of righe(); track r.code) {
            <tr
              [class.fascia]="r.livello % 2 === 1"
              [class.nuovo-livello]="r.primoDelLivello"
              [class.scelto]="r.code === selezionato()"
              [class.attivo]="r.code === attivo()"
              (mouseenter)="passaSu.emit(r.code)"
              (mouseleave)="passaSu.emit(null)"
            >
              <td class="lv">{{ r.primoDelLivello ? r.livello + 1 : '' }}</td>
              <th scope="row" class="ruolo">
                <button
                  type="button"
                  (click)="scegli.emit(r.code)"
                  [attr.aria-pressed]="r.code === selezionato()"
                  [attr.data-testid]="'matrix-' + r.code"
                >
                  {{ r.ruolo.label }}
                </button>
              </th>
              @for (c of r.celle; track $index) {
                <td>
                  <span class="cella" [class]="c.stato" [attr.title]="descrizione(c)">
                    @switch (c.stato) {
                      @case ('modifica') {
                        <mat-icon aria-hidden="true">edit</mat-icon>
                        <span aria-hidden="true">{{ c.modifica }}/{{ c.totale }}</span>
                      }
                      @case ('consulta') {
                        <mat-icon aria-hidden="true">visibility</mat-icon>
                        <span aria-hidden="true">{{ c.consulta }}/{{ c.totale }}</span>
                      }
                      @default {
                        <span aria-hidden="true">–</span>
                      }
                    }
                    <span class="solo-lettori">{{ descrizione(c) }}</span>
                  </span>
                </td>
              }
            </tr>
          }
        </tbody>
      </table>
    </div>
  `,
  styles: `
    .legenda {
      display: flex;
      flex-wrap: wrap;
      gap: 8px 20px;
      align-items: center;
      margin-bottom: 12px;
      font: var(--mat-sys-body-small);
    }
    .legenda > span {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .muted {
      color: var(--mat-sys-on-surface-variant);
    }
    .scorri {
      overflow-x: auto;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface-container-lowest);
      border: 1px solid var(--mat-sys-outline-variant);
    }
    .scorri:focus-visible {
      outline: 3px solid var(--mat-sys-primary);
    }
    table {
      border-collapse: separate;
      border-spacing: 0;
      inline-size: 100%;
      font: var(--mat-sys-body-medium);
    }
    th,
    td {
      padding: 8px 10px;
      text-align: center;
      white-space: nowrap;
      border-block-end: 1px solid var(--mat-sys-outline-variant);
    }
    thead th {
      font: var(--mat-sys-label-large);
      color: var(--mat-sys-on-surface-variant);
      background: var(--mat-sys-surface-container);
      text-transform: capitalize;
    }
    .lv {
      inline-size: 64px;
      color: var(--mat-sys-on-surface-variant);
    }
    .ruolo {
      position: sticky;
      inset-inline-start: 0;
      z-index: 1;
      text-align: start;
      background: inherit;
      font-weight: 500;
    }
    tbody tr {
      background: var(--mat-sys-surface-container-lowest);
    }
    tbody tr.fascia {
      background: var(--mat-sys-surface-container-low);
    }
    tbody tr.nuovo-livello td,
    tbody tr.nuovo-livello th {
      border-block-start: 2px solid var(--mat-sys-outline-variant);
    }
    tbody tr.attivo {
      background: var(--mat-sys-secondary-container);
    }
    tbody tr.scelto .ruolo button {
      text-decoration: underline;
      text-underline-offset: 4px;
    }
    .ruolo button {
      padding: 4px 0;
      border: 0;
      background: none;
      color: var(--mat-sys-on-surface);
      font: inherit;
      cursor: pointer;
    }
    .ruolo button:focus-visible {
      outline: 3px solid var(--mat-sys-primary);
      outline-offset: 2px;
    }
    .cella {
      position: relative;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      min-inline-size: 56px;
      padding: 2px 8px;
      border-radius: var(--mat-sys-corner-full);
      font: var(--mat-sys-label-medium);
    }
    .cella mat-icon {
      inline-size: 16px;
      block-size: 16px;
      font-size: 16px;
    }
    .cella.modifica {
      background: var(--mat-sys-primary);
      color: var(--mat-sys-on-primary);
    }
    .cella.consulta {
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
    }
    .cella.nessuno {
      color: var(--mat-sys-on-surface-variant);
    }
    .solo-lettori {
      position: absolute;
      inline-size: 1px;
      block-size: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }
  `,
})
export class MatriceRuoli {
  readonly livelli = input.required<Livelli>();
  readonly ruoli = input.required<Ruolo[]>();
  readonly catalogo = input.required<PermessoConcedibile[]>();
  readonly selezionato = input<string | null>(null);
  readonly attivo = input<string | null>(null);

  readonly scegli = output<string>();
  readonly passaSu = output<string | null>();

  readonly intestazioni = computed(() => colonne(this.catalogo()));
  readonly righe = computed<Riga[]>(() => {
    const cols = this.intestazioni();
    const perCodice = new Map(this.ruoli().map((r) => [r.code, r]));
    return this.livelli().flatMap((codici, livello) =>
      codici.flatMap((code, i) => {
        const ruolo = perCodice.get(code);
        if (!ruolo) {
          return [];
        }
        const permessi = new Set(ruolo.permissions);
        return [
          {
            code,
            ruolo,
            livello,
            primoDelLivello: i === 0,
            celle: cols.map((c) => cella(c, permessi)),
          },
        ];
      }),
    );
  });

  descrizione(c: Cella): string {
    switch (c.stato) {
      case 'modifica':
        return `Modifica ${c.modifica} su ${c.totale}${c.consulta ? `, consultazione ${c.consulta}` : ''}`;
      case 'consulta':
        return `Consultazione ${c.consulta} su ${c.totale}`;
      default:
        return 'Nessun permesso';
    }
  }
}
