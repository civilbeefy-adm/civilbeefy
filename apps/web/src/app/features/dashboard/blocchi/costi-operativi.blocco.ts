import { Component, computed, signal } from '@angular/core';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatSelectModule } from '@angular/material/select';
import { RouterLink } from '@angular/router';
import { Barra, BarreComponent } from '../dati/barre.component';
import { euro, meseBreve, oggiIso } from '../dati/formato';
import { lettura } from '../dati/lettura';
import { CostiOperativi } from '../dati/modelli';
import { StatoBloccoComponent } from '../dati/stato-blocco.component';
import { IndicatoreComponent } from '../indicatore.component';

interface Periodo {
  id: string;
  etichetta: string;
  from: string;
  to: string;
}

/**
 * «Costi operativi» (solo con `home-costi:view`): costi per categoria nell'anno in corso o in un mese scelto,
 * andamento degli ultimi 12 mesi e cantieri che costano di più. Le categorie dei moduli non ancora fatti restano
 * «in arrivo», senza numeri.
 */
@Component({
  selector: 'app-blocco-costi-operativi',
  imports: [
    BarreComponent,
    IndicatoreComponent,
    MatFormFieldModule,
    MatIconModule,
    MatSelectModule,
    RouterLink,
    StatoBloccoComponent,
  ],
  template: `
    <app-stato-blocco
      [stato]="l.stato()"
      [offline]="l.offline()"
      [aggiornatoAlle]="l.aggiornatoAlle()"
      (riprova)="ricarica()"
    />
    @if (l.dati(); as c) {
      <div class="corpo">
        <div>
          <div class="riga-totale">
            <app-indicatore
              [etichetta]="'Totale ' + periodo().etichetta.toLowerCase()"
              formato="euro"
              [valore]="c.total"
            />
            <mat-form-field class="periodo" subscriptSizing="dynamic">
              <mat-label>Periodo</mat-label>
              <mat-select
                [value]="periodo().id"
                (selectionChange)="scegli($event.value)"
                data-testid="costi-periodo"
              >
                @for (p of periodi; track p.id) {
                  <mat-option [value]="p.id">{{ p.etichetta }}</mat-option>
                }
              </mat-select>
            </mat-form-field>
          </div>
          <ul class="categorie">
            @for (k of c.categories; track k.key) {
              <li [class.attesa]="!k.available">
                <span class="nome">{{ k.label }}</span>
                @if (k.available) {
                  <span class="valore">{{ euro(k.total) }}</span>
                  <span class="traccia" aria-hidden="true"
                    ><span class="pieno" [style.width.%]="quota(k.total, c.total)"></span
                  ></span>
                  @if (k.pending) {
                    <span class="sotto">{{ k.pending }}</span>
                  }
                } @else {
                  <span class="valore in-arrivo"
                    ><mat-icon aria-hidden="true">hourglass_empty</mat-icon>In arrivo</span
                  >
                  <span class="sotto">{{ k.pending }}</span>
                }
              </li>
            }
          </ul>
        </div>
        <div>
          <h3>Ultimi 12 mesi</h3>
          <app-barre
            class="mesi"
            [barre]="mesi()"
            titolo="Costi operativi per mese, ultimi 12 mesi"
          />
          @if (c.sites.length > 0) {
            <h3>Cantieri che costano di più</h3>
            <ol class="cantieri">
              @for (s of c.sites.slice(0, 5); track s.id) {
                <li>
                  <a [routerLink]="['/cantieri', s.id]">{{ s.name }}</a><span class="valore">{{
                    euro(s.total)
                  }}</span>
                </li>
              }
            </ol>
          }
        </div>
      </div>
    }
  `,
  styles: `
    .riga-totale {
      display: flex;
      align-items: flex-end;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 12px 16px;
    }
    .periodo {
      width: 170px;
    }
    .corpo {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      gap: 24px 40px;
    }
    h3 {
      margin: 0 0 8px;
      font: var(--mat-sys-title-small);
      color: var(--mat-sys-on-surface-variant);
    }
    h3 + app-barre + h3,
    app-barre + h3 {
      margin-top: 20px;
    }
    .categorie,
    .cantieri {
      margin: 12px 0 0;
      padding: 0;
      list-style: none;
    }
    .categorie li {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      gap: 4px 12px;
      padding: 8px 0;
      border-top: 1px solid var(--mat-sys-outline-variant);
      font: var(--mat-sys-body-medium);
    }
    .valore {
      font-variant-numeric: tabular-nums;
      text-align: right;
      white-space: nowrap;
    }
    .in-arrivo {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font: var(--mat-sys-label-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .in-arrivo mat-icon {
      font-size: 16px;
      width: 16px;
      height: 16px;
    }
    .attesa .nome {
      color: var(--mat-sys-on-surface-variant);
    }
    .traccia {
      grid-column: 1 / -1;
      height: 6px;
      border-radius: 3px;
      background: var(--mat-sys-surface-container-highest);
      overflow: hidden;
    }
    .pieno {
      display: block;
      height: 100%;
      border-radius: 3px;
      background: var(--mat-sys-primary);
    }
    .sotto {
      grid-column: 1 / -1;
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .cantieri li {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      padding: 8px 0;
      border-top: 1px solid var(--mat-sys-outline-variant);
      font: var(--mat-sys-body-medium);
    }
    .cantieri a {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: inherit;
      text-underline-offset: 3px;
    }
    @media (max-width: 800px) {
      .corpo {
        grid-template-columns: 1fr;
      }
    }
  `,
})
export class CostiOperativiBlocco {
  protected readonly l = lettura<CostiOperativi>('operating-costs');
  protected readonly euro = euro;
  protected readonly periodi: Periodo[] = periodi(new Date());
  protected readonly periodo = signal<Periodo>(this.periodi[0]);
  protected readonly mesi = computed<Barra[]>(() =>
    (this.l.dati()?.months ?? []).map((m) => ({
      etichetta: meseBreve(m.month),
      valore: m.total,
      testo: euro(m.total),
    })),
  );

  constructor() {
    this.ricarica();
  }

  protected scegli(id: string): void {
    this.periodo.set(this.periodi.find((p) => p.id === id) ?? this.periodi[0]);
    this.ricarica();
  }

  protected ricarica(): void {
    void this.l.carica({ from: this.periodo().from, to: this.periodo().to });
  }

  protected quota(v: number | null, totale: number): number {
    return v && totale > 0 ? (v / totale) * 100 : 0;
  }
}

/** «Anno in corso» e i mesi dell'anno fino a quello attuale (D3 della scheda). */
export function periodi(adesso: Date): Periodo[] {
  const anno = adesso.getFullYear();
  const oggi = oggiIso(adesso);
  const elenco: Periodo[] = [
    { id: 'anno', etichetta: `Anno ${anno}`, from: `${anno}-01-01`, to: oggi },
  ];
  for (let m = adesso.getMonth(); m >= 0; m--) {
    const mm = String(m + 1).padStart(2, '0');
    const fine = m === adesso.getMonth() ? oggi : oggiIso(new Date(anno, m + 1, 0));
    const nome = new Date(anno, m, 1).toLocaleDateString('it-IT', { month: 'long' });
    elenco.push({
      id: `${anno}-${mm}`,
      etichetta: nome.charAt(0).toUpperCase() + nome.slice(1),
      from: `${anno}-${mm}-01`,
      to: fine,
    });
  }
  return elenco;
}
