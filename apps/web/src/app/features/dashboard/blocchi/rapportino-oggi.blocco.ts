import { Component, computed } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { oggiIso, ore } from '../dati/formato';
import { lettura } from '../dati/lettura';
import { RapportinoOggi } from '../dati/modelli';
import { StatoBloccoComponent } from '../dati/stato-blocco.component';

const STATI: Record<RapportinoOggi['status'], { testo: string; icona: string }> = {
  missing: { testo: 'Da scrivere', icona: 'edit_note' },
  open: { testo: 'Aperto', icona: 'pending' },
  closed: { testo: 'Chiuso', icona: 'task_alt' },
};

/** «Rapportino di oggi»: per ogni cantiere in corso presenti, ore e stato, con «Apri». */
@Component({
  selector: 'app-blocco-rapportino-oggi',
  imports: [MatButtonModule, MatIconModule, RouterLink, StatoBloccoComponent],
  template: `
    <app-stato-blocco
      [stato]="l.stato()"
      [offline]="l.offline()"
      [aggiornatoAlle]="l.aggiornatoAlle()"
      (riprova)="l.carica()"
    />
    @if (l.dati(); as cantieri) {
      @if (cantieri.length === 0) {
        <p class="vuoto">Nessun cantiere in corso tra i tuoi.</p>
      } @else {
        <p class="sintesi">{{ chiusi() }} di {{ cantieri.length }} chiusi oggi</p>
        <ul>
          @for (c of cantieri; track c.siteId) {
            <li>
              <span class="stato" [class]="c.status">
                <mat-icon aria-hidden="true">{{ stati[c.status].icona }}</mat-icon>{{
                  stati[c.status].testo
                }}
              </span>
              <span class="nome">{{ c.siteName }}</span>
              <span class="numeri"
                >{{ c.people }} {{ c.people === 1 ? 'presente' : 'presenti' }},
                {{ ore(c.hours) }}</span
              >
              <a
                mat-button
                [routerLink]="'/rapportini/giorno'"
                [queryParams]="{ site: c.siteId, date: oggi }"
                [attr.aria-label]="'Apri il rapportino di ' + c.siteName"
                >Apri</a
              >
            </li>
          }
        </ul>
      }
    }
  `,
  styles: `
    .sintesi,
    .vuoto {
      margin: 0 0 8px;
      font: var(--mat-sys-body-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    ul {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li {
      display: grid;
      grid-template-columns: 7.5rem minmax(0, 1fr) auto auto;
      align-items: center;
      gap: 4px 12px;
      min-height: 48px;
      border-top: 1px solid var(--mat-sys-outline-variant);
    }
    .stato {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font: var(--mat-sys-label-large);
    }
    .stato mat-icon {
      font-size: 20px;
      width: 20px;
      height: 20px;
    }
    .stato.missing mat-icon {
      color: var(--app-warning);
    }
    .stato.open mat-icon {
      color: var(--mat-sys-primary);
    }
    .stato.closed mat-icon {
      color: var(--app-success);
    }
    .nome {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font: var(--mat-sys-body-medium);
    }
    .numeri {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    @media (max-width: 600px) {
      li {
        grid-template-columns: minmax(0, 1fr) auto;
        padding: 6px 0;
      }
      .nome {
        grid-column: 1;
        grid-row: 1;
      }
      .stato {
        grid-column: 1;
        grid-row: 2;
      }
      .numeri {
        grid-column: 1;
        grid-row: 3;
      }
      a {
        grid-column: 2;
        grid-row: 1 / 4;
      }
    }
  `,
})
export class RapportinoOggiBlocco {
  protected readonly l = lettura<RapportinoOggi[]>('daily-reports-today');
  protected readonly stati = STATI;
  protected readonly oggi = oggiIso();
  protected readonly ore = ore;
  protected readonly chiusi = computed(
    () => (this.l.dati() ?? []).filter((c) => c.status === 'closed').length,
  );

  constructor() {
    void this.l.carica();
  }
}
