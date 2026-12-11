import { Component } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { giornoBreve } from '../dati/formato';
import { lettura } from '../dati/lettura';
import { Scadenza } from '../dati/modelli';
import { StatoBloccoComponent } from '../dati/stato-blocco.component';
import { STILI_ELENCO } from './elenco-blocco.css';

const COSA: Record<Scadenza['kind'], { testo: string; icona: string }> = {
  inspection: { testo: 'Revisione', icona: 'fact_check' },
  insurance: { testo: 'Assicurazione', icona: 'shield' },
  maintenance: { testo: 'Manutenzione', icona: 'build' },
  rental_end: { testo: 'Fine noleggio', icona: 'event_busy' },
};

/** «Scadenze»: revisioni, assicurazioni, manutenzioni e fine noleggio dei mezzi nei prossimi 30 giorni. */
@Component({
  selector: 'app-blocco-scadenze',
  imports: [MatButtonModule, MatIconModule, RouterLink, StatoBloccoComponent],
  template: `
    <app-stato-blocco
      [stato]="l.stato()"
      [offline]="l.offline()"
      [aggiornatoAlle]="l.aggiornatoAlle()"
      (riprova)="l.carica()"
    />
    @if (l.dati(); as scadenze) {
      @if (scadenze.length === 0) {
        <p class="vuoto">
          <mat-icon aria-hidden="true">event_available</mat-icon>Nessuna scadenza dei mezzi nei
          prossimi 30 giorni.
        </p>
      } @else {
        <ul>
          @for (s of scadenze; track s.equipmentId + s.kind) {
            <li>
              <mat-icon
                [class.grave]="s.days < 0"
                [class.attenzione]="s.days >= 0 && s.days <= 7"
                aria-hidden="true"
                >{{ cosa[s.kind].icona }}</mat-icon
              >
              <span>
                <span class="titolo">{{ s.equipmentName }}</span>
                <span class="sotto"
                  >{{ cosa[s.kind].testo }}{{ s.siteName ? ', ' + s.siteName : '' }}</span
                >
              </span>
              <span class="quando" [class.grave]="s.days < 0">{{ quando(s) }}</span>
            </li>
          }
        </ul>
      }
      <p class="nota">Scadenze di contratti e documenti: in arrivo con l'Archivio.</p>
      <a mat-button routerLink="/attrezzature/inventario">Apri le attrezzature</a>
    }
  `,
  styles: STILI_ELENCO,
})
export class ScadenzeBlocco {
  protected readonly l = lettura<Scadenza[]>('deadlines');
  protected readonly cosa = COSA;

  protected quando(s: Scadenza): string {
    if (s.days < 0) {
      return `Scaduta da ${-s.days} ${s.days === -1 ? 'giorno' : 'giorni'}`;
    }
    return s.days === 0 ? 'Oggi' : s.days === 1 ? 'Domani' : giornoBreve(s.date);
  }

  constructor() {
    void this.l.carica();
  }
}
