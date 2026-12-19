import { DecimalPipe } from '@angular/common';
import { Component, computed } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { lettura } from '../dati/lettura';
import { Livello, StatoCantieri } from '../dati/modelli';
import { StatoBloccoComponent } from '../dati/stato-blocco.component';

const LIVELLI: Record<Livello, { testo: string; icona: string; peso: number }> = {
  critico: { testo: 'Critico', icona: 'error', peso: 0 },
  attenzione: { testo: 'Attenzione', icona: 'warning', peso: 1 },
  ok: { testo: 'In regola', icona: 'check_circle', peso: 2 },
  chiuso: { testo: 'Chiuso', icona: 'lock', peso: 3 },
};

/**
 * «Semaforo cantieri»: ogni cantiere con avanzamento e stato (parola e icona, mai solo colore), i critici in alto. Lo
 * scostamento dei costi compare solo se il server lo manda (permesso dei costi operativi).
 */
@Component({
  selector: 'app-blocco-semaforo-cantieri',
  imports: [DecimalPipe, MatIconModule, RouterLink, StatoBloccoComponent],
  template: `
    <app-stato-blocco
      [stato]="l.stato()"
      [offline]="l.offline()"
      [aggiornatoAlle]="l.aggiornatoAlle()"
      (riprova)="l.carica()"
    />
    @if (l.dati(); as d) {
      @if (d.sites.length === 0) {
        <p class="vuoto">Nessun cantiere in corso.</p>
      } @else {
        <p class="sintesi">
          @for (c of conteggi(); track c.livello) {
            <span class="conta" [class]="c.livello"
              ><mat-icon aria-hidden="true">{{ livelli[c.livello].icona }}</mat-icon
              >{{ c.n }} {{ livelli[c.livello].testo.toLowerCase() }}</span
            >
          }
        </p>
        <ul>
          @for (c of ordinati(); track c.id) {
            <li>
              <a [routerLink]="['/cantieri', c.id]">
                <span class="spia" [class]="c.level">
                  <mat-icon aria-hidden="true">{{ livelli[c.level].icona }}</mat-icon>
                  <span class="parola">{{ livelli[c.level].testo }}</span>
                </span>
                <span class="nome">{{ c.name }}</span>
                <span class="dettagli">
                  <span class="avanzamento" [attr.aria-label]="'Avanzamento ' + c.progress + '%'">
                    <span class="traccia" aria-hidden="true"
                      ><span class="pieno" [style.width.%]="c.progress"></span
                    ></span>
                    {{ c.progress }}%
                  </span>
                  @if (c.costDeviation !== null) {
                    <span
                      >Costi {{ c.costDeviation > 0 ? '+' : ''
                      }}{{ c.costDeviation | number: '1.0-1' }}% sul previsto</span
                    >
                  }
                  @if (c.delayDays > 0) {
                    <span
                      >{{ c.delayDays }} {{ c.delayDays === 1 ? 'giorno' : 'giorni' }} di
                      ritardo</span
                    >
                  }
                </span>
              </a>
            </li>
          }
        </ul>
        <p class="fonte">
          {{
            d.costSource === 'manual'
              ? 'Costi: quelli scritti a mano nella scheda cantiere, finché nella Contabilità non ci sono costi del cantiere.'
              : d.costSource === 'mixed'
                ? 'Costi: dai costi industriali della Contabilità; i cantieri senza costi registrati usano quelli scritti a mano nella scheda.'
                : 'Costi: dai costi industriali della Contabilità.'
          }}
        </p>
      }
    }
  `,
  styles: `
    .vuoto,
    .fonte {
      margin: 8px 0 0;
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .sintesi {
      display: flex;
      flex-wrap: wrap;
      gap: 8px 16px;
      margin: 0 0 8px;
      font: var(--mat-sys-label-large);
    }
    .conta {
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
    mat-icon {
      font-size: 20px;
      width: 20px;
      height: 20px;
    }
    .critico mat-icon {
      color: var(--mat-sys-error);
    }
    .attenzione mat-icon {
      color: var(--app-warning);
    }
    .ok mat-icon {
      color: var(--app-success);
    }
    .chiuso mat-icon {
      color: var(--mat-sys-outline);
    }
    ul {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    a {
      display: grid;
      grid-template-columns: 7.5rem minmax(0, 1fr);
      gap: 2px 12px;
      align-items: center;
      padding: 8px 4px;
      border-top: 1px solid var(--mat-sys-outline-variant);
      color: inherit;
      text-decoration: none;
    }
    a:hover .nome {
      text-decoration: underline;
      text-underline-offset: 3px;
    }
    a:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 2px;
      border-radius: var(--mat-sys-corner-small);
    }
    .spia {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      grid-row: span 2;
      font: var(--mat-sys-label-large);
    }
    .nome {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font: var(--mat-sys-body-medium);
    }
    .dettagli {
      display: flex;
      flex-wrap: wrap;
      gap: 2px 14px;
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
      font-variant-numeric: tabular-nums;
    }
    .avanzamento {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .traccia {
      width: 56px;
      height: 4px;
      border-radius: 2px;
      background: var(--mat-sys-surface-container-highest);
      overflow: hidden;
    }
    .pieno {
      display: block;
      height: 100%;
      background: var(--mat-sys-primary);
    }
  `,
})
export class SemaforoCantieriBlocco {
  protected readonly l = lettura<StatoCantieri>('sites-status');
  protected readonly livelli = LIVELLI;
  protected readonly ordinati = computed(() =>
    [...(this.l.dati()?.sites ?? [])].sort(
      (a, b) => LIVELLI[a.level].peso - LIVELLI[b.level].peso || a.name.localeCompare(b.name, 'it'),
    ),
  );
  protected readonly conteggi = computed(() => {
    const n = new Map<Livello, number>();
    for (const c of this.l.dati()?.sites ?? []) {
      n.set(c.level, (n.get(c.level) ?? 0) + 1);
    }
    return (['critico', 'attenzione', 'ok'] as Livello[])
      .filter((x) => n.get(x))
      .map((livello) => ({ livello, n: n.get(livello)! }));
  });

  constructor() {
    void this.l.carica();
  }
}
