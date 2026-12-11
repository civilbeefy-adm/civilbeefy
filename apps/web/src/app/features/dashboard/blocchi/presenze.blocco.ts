import { Component, computed } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';
import { Barra, BarreComponent } from '../dati/barre.component';
import { giornoBreve, ore } from '../dati/formato';
import { lettura } from '../dati/lettura';
import { Presenze } from '../dati/modelli';
import { StatoBloccoComponent } from '../dati/stato-blocco.component';
import { IndicatoreComponent } from '../indicatore.component';

/** «Ore e presenze»: persone e ore di oggi sui cantieri dell'ambito, e le ore delle ultime 8 settimane. */
@Component({
  selector: 'app-blocco-presenze',
  imports: [BarreComponent, IndicatoreComponent, MatButtonModule, RouterLink, StatoBloccoComponent],
  template: `
    <app-stato-blocco
      [stato]="l.stato()"
      [offline]="l.offline()"
      [aggiornatoAlle]="l.aggiornatoAlle()"
      (riprova)="l.carica()"
    />
    @if (l.dati(); as p) {
      <div class="indicatori">
        <app-indicatore etichetta="Presenti oggi" [valore]="p.peopleToday" />
        <app-indicatore etichetta="Ore di oggi" [valore]="p.hoursToday" />
        <app-indicatore etichetta="Ore questa settimana" [valore]="settimana()" />
      </div>
      <app-barre [barre]="barre()" titolo="Ore lavorate per settimana, ultime 8 settimane" />
      <a mat-button routerLink="/maestranze/personale">Vedi le ore del personale</a>
    }
  `,
  styles: `
    .indicatori {
      display: flex;
      flex-wrap: wrap;
      gap: 12px 32px;
      margin-bottom: 16px;
    }
    app-barre {
      display: block;
      margin-bottom: 8px;
    }
  `,
})
export class PresenzeBlocco {
  protected readonly l = lettura<Presenze>('attendance');
  protected readonly settimana = computed(() => this.l.dati()?.weeks.at(-1)?.hours ?? null);
  protected readonly barre = computed<Barra[]>(() =>
    (this.l.dati()?.weeks ?? []).map((w) => ({
      etichetta: giornoBreve(w.weekStart),
      valore: w.hours,
      testo: `${ore(w.hours)}, ${w.people} ${w.people === 1 ? 'persona' : 'persone'}`,
    })),
  );

  constructor() {
    void this.l.carica();
  }
}
