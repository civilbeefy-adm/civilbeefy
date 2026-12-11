import { Component, computed } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { Barra, BarreComponent } from '../dati/barre.component';
import { euro, giornoBreve } from '../dati/formato';
import { lettura } from '../dati/lettura';
import { Numeri } from '../dati/modelli';
import { StatoBloccoComponent } from '../dati/stato-blocco.component';
import { IndicatoreComponent } from '../indicatore.component';

/**
 * «Numeri» (solo con `home-numeri:view`): importo dei lavori, fatturato ad oggi, portafoglio e avanzamento dei
 * cantieri in corso del proprio ambito, personale impegnato; il dettaglio per cantiere.
 */
@Component({
  selector: 'app-blocco-numeri',
  imports: [BarreComponent, IndicatoreComponent, MatIconModule, RouterLink, StatoBloccoComponent],
  template: `
    <app-stato-blocco
      [stato]="l.stato()"
      [offline]="l.offline()"
      [aggiornatoAlle]="l.aggiornatoAlle()"
      (riprova)="l.carica()"
    />
    @if (l.dati(); as n) {
      <div class="testa">
        <div class="indicatori">
          <app-indicatore etichetta="Importo lavori" formato="euro" [valore]="n.amount" />
          <app-indicatore etichetta="Fatturato ad oggi" formato="euro" [valore]="n.invoiced" />
          <app-indicatore
            etichetta="Portafoglio da fatturare"
            formato="euro"
            [valore]="n.portfolio"
          />
          <app-indicatore
            etichetta="Avanzamento medio"
            formato="percentuale"
            [valore]="n.progress"
            nota="pesato sugli importi"
          />
          <app-indicatore etichetta="Personale impegnato oggi" [valore]="n.peopleToday" />
        </div>
        <figure>
          <figcaption>Personale impegnato per settimana</figcaption>
          <app-barre
            [barre]="persone()"
            titolo="Persone con ore segnate per settimana, ultime 8 settimane"
          />
        </figure>
      </div>
      @if (n.sites.length > 0) {
        <table>
          <caption class="solo-lettori">
            Numeri per cantiere
          </caption>
          <thead>
            <tr>
              <th scope="col">Cantiere</th>
              <th scope="col" class="num">Importo</th>
              <th scope="col" class="num">Fatturato</th>
              <th scope="col" class="num">Portafoglio</th>
              <th scope="col">Avanzamento</th>
            </tr>
          </thead>
          <tbody>
            @for (c of n.sites.slice(0, 8); track c.id) {
              <tr>
                <th scope="row">
                  <a [routerLink]="['/cantieri', c.id]">{{ c.name }}</a>
                </th>
                <td class="num">{{ euro(c.amount) }}</td>
                <td class="num">{{ euro(c.invoiced) }}</td>
                <td class="num">{{ euro(c.portfolio) }}</td>
                <td>
                  <span class="avanzamento">
                    <span class="traccia" aria-hidden="true"
                      ><span class="pieno" [style.width.%]="c.progress"></span
                    ></span>
                    {{ c.progress }}%
                  </span>
                </td>
              </tr>
            }
          </tbody>
        </table>
      }
      <p class="nota">
        <mat-icon aria-hidden="true">info</mat-icon>
        @if (n.invoicedSource === 'manual') {
          Fatturato scritto a mano nelle schede cantiere: diventa automatico con la Contabilità
          attiva (1.17c).
        } @else {
          Fatturato dalla Contabilità attiva.
        }
      </p>
    }
  `,
  styles: `
    .testa {
      display: grid;
      grid-template-columns: minmax(0, 2fr) minmax(220px, 1fr);
      gap: 16px 32px;
      align-items: end;
      margin-bottom: 16px;
    }
    figure {
      margin: 0;
    }
    figcaption {
      margin-bottom: 8px;
      font: var(--mat-sys-label-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .indicatori {
      display: flex;
      flex-wrap: wrap;
      gap: 16px 40px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font: var(--mat-sys-body-medium);
      font-variant-numeric: tabular-nums;
    }
    th,
    td {
      padding: 8px 8px 8px 0;
      border-top: 1px solid var(--mat-sys-outline-variant);
      text-align: left;
      font-weight: 400;
    }
    thead th {
      border-top: 0;
      font: var(--mat-sys-label-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .num {
      text-align: right;
      white-space: nowrap;
    }
    th a {
      color: inherit;
      text-underline-offset: 3px;
    }
    .avanzamento {
      display: inline-flex;
      align-items: center;
      gap: 8px;
    }
    .traccia {
      width: 72px;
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
    .nota {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 12px 0 0;
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .nota mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
    .solo-lettori {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }
    @media (max-width: 800px) {
      .testa {
        grid-template-columns: 1fr;
      }
      th:nth-child(3),
      td:nth-child(3),
      td:nth-child(4),
      th:nth-child(4) {
        display: none;
      }
    }
  `,
})
export class NumeriBlocco {
  protected readonly l = lettura<Numeri>('numbers');
  protected readonly euro = euro;
  protected readonly persone = computed<Barra[]>(() =>
    (this.l.dati()?.weeks ?? []).map((w) => ({
      etichetta: giornoBreve(w.weekStart),
      valore: w.people,
      testo: `${w.people} ${w.people === 1 ? 'persona' : 'persone'}`,
    })),
  );

  constructor() {
    void this.l.carica();
  }
}
