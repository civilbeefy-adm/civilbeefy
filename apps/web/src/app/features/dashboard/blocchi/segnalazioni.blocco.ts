import { DatePipe } from '@angular/common';
import { Component } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { lettura } from '../dati/lettura';
import { Segnalazioni } from '../dati/modelli';
import { StatoBloccoComponent } from '../dati/stato-blocco.component';
import { STILI_ELENCO } from './elenco-blocco.css';

const TIPI = { fault: 'Guasto', maintenance: 'Manutenzione', request: 'Richiesta' } as const;

/** «Segnalazioni aperte» sui mezzi dei cantieri dell'ambito: quante, quanti guasti, le ultime (guasti prima). */
@Component({
  selector: 'app-blocco-segnalazioni',
  imports: [DatePipe, MatButtonModule, MatIconModule, RouterLink, StatoBloccoComponent],
  template: `
    <app-stato-blocco
      [stato]="l.stato()"
      [offline]="l.offline()"
      [aggiornatoAlle]="l.aggiornatoAlle()"
      (riprova)="l.carica()"
    />
    @if (l.dati(); as s) {
      @if (s.open === 0) {
        <p class="vuoto">
          <mat-icon aria-hidden="true">check_circle</mat-icon>Nessuna segnalazione aperta.
        </p>
      } @else {
        <p class="conta">
          <strong>{{ s.open }}</strong> {{ s.open === 1 ? 'aperta' : 'aperte' }}
          @if (s.faults > 0) {
            , <strong>{{ s.faults }}</strong> {{ s.faults === 1 ? 'guasto' : 'guasti' }}
          }
        </p>
        <ul>
          @for (r of s.latest; track r.id) {
            <li>
              <mat-icon [class.grave]="r.kind === 'fault'" aria-hidden="true">{{
                r.kind === 'fault' ? 'car_crash' : r.kind === 'maintenance' ? 'build' : 'help'
              }}</mat-icon>
              <span>
                <span class="titolo">{{ tipi[r.kind] }}: {{ r.equipmentName }}</span>
                <span class="sotto">{{ r.description }}</span>
              </span>
              <span class="quando">{{
                r.status === 'taken' ? 'In carico' : (r.createdAt | date: 'd MMM')
              }}</span>
            </li>
          }
        </ul>
      }
      <a mat-button routerLink="/attrezzature/segnalazioni">Apri le segnalazioni</a>
    }
  `,
  styles: [
    STILI_ELENCO,
    `
      .conta {
        margin: 0 0 8px;
        font: var(--mat-sys-body-medium);
        font-variant-numeric: tabular-nums;
      }
      .conta strong {
        font: var(--mat-sys-title-large);
        font-stretch: 88%;
        font-weight: 650;
      }
    `,
  ],
})
export class SegnalazioniBlocco {
  protected readonly l = lettura<Segnalazioni>('equipment-reports');
  protected readonly tipi = TIPI;

  constructor() {
    void this.l.carica();
  }
}
