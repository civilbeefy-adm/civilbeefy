import { Component, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatTableModule } from '@angular/material/table';
import { euro } from '../../shared/euro';
import {
  calcola,
  Database,
  GRUPPI_IPOTESI,
  Hosting,
  Ipotesi,
  IPOTESI_BASE,
  nonNegativo,
  SCENARI,
  Scenario,
  VERIFICA_PREZZI,
  VOCI,
} from './preventivo-costi';

const NUMERO = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 2 });
const PREZZO = new Intl.NumberFormat('it-IT', {
  style: 'currency',
  currency: 'EUR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
});

/**
 * Preventivo dei costi di esercizio: tutto ciò che la piattaforma costa prima di avere ricavi.
 * Complementare a «Costi», che raccoglie le spese già sostenute. I valori non si salvano: servono a
 * confrontare scenari e si correggono sul posto (nessun dato dei clienti, console solo online).
 */
@Component({
  selector: 'app-console-preventivo-costi',
  imports: [
    FormsModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatTableModule,
  ],
  template: `
    <div class="page">
      <div class="page-header">
        <h1>Preventivo costi</h1>
        <span class="spacer"></span>
        <button mat-stroked-button (click)="ripristina()" data-testid="ripristina">
          <mat-icon>restart_alt</mat-icon>Ripristina i valori di partenza
        </button>
      </div>
      <p class="intro">
        Stima dei costi mensili di esercizio, IVA esclusa. I prezzi sono indicativi e li abbiamo
        confrontati con i listini pubblici il {{ verifica }}: correggili qui sotto con quelli del
        fornitore scelto. Le modifiche non vengono salvate.
      </p>

      <div class="top">
        <mat-card appearance="outlined" class="ipotesi">
          <mat-card-content>
            <h2>Come la usiamo</h2>
            <div class="scelte">
              <div class="scelta">
                <span id="lbl-hosting" class="etichetta">Dove gira</span>
                <mat-button-toggle-group
                  [value]="scenario().hosting"
                  (change)="imposta('hosting', $event.value)"
                  aria-labelledby="lbl-hosting"
                >
                  <mat-button-toggle value="vps" data-testid="hosting-vps"
                    >Server con Docker</mat-button-toggle
                  >
                  <mat-button-toggle value="kubernetes" data-testid="hosting-k8s"
                    >Kubernetes</mat-button-toggle
                  >
                </mat-button-toggle-group>
              </div>
              <div class="scelta">
                <span id="lbl-db" class="etichetta">Database</span>
                <mat-button-toggle-group
                  [value]="scenario().database"
                  (change)="imposta('database', $event.value)"
                  aria-labelledby="lbl-db"
                >
                  <mat-button-toggle value="docker" data-testid="db-docker"
                    >In Docker</mat-button-toggle
                  >
                  <mat-button-toggle value="gestito" data-testid="db-gestito"
                    >Gestito</mat-button-toggle
                  >
                </mat-button-toggle-group>
              </div>
            </div>
            @for (g of gruppi; track g.titolo) {
              <h3>{{ g.titolo }}</h3>
              <div class="campi">
                @for (c of g.campi; track c.chiave) {
                  <mat-form-field subscriptSizing="dynamic">
                    <mat-label>{{ c.etichetta }}</mat-label>
                    <input
                      matInput
                      type="number"
                      min="0"
                      step="1"
                      [ngModel]="ipotesi()[c.chiave]"
                      (ngModelChange)="impostaIpotesi(c.chiave, $event)"
                      [attr.data-testid]="'ip-' + c.chiave"
                    />
                    <span matTextSuffix>{{ c.unita }}</span>
                  </mat-form-field>
                }
              </div>
            }
          </mat-card-content>
        </mat-card>

        <mat-card appearance="outlined" class="riepilogo">
          <mat-card-content>
            <h2>Quanto costa</h2>
            <dl class="totali">
              <div>
                <dt>Al mese</dt>
                <dd class="grande" data-testid="totale-mensile">{{ euro(p().mensile) }}</dd>
              </div>
              <div>
                <dt>All’anno</dt>
                <dd data-testid="totale-annuo">{{ euro(p().annuo) }}</dd>
              </div>
              <div>
                <dt>Per azienda, al mese</dt>
                <dd data-testid="totale-azienda">{{ euro(p().perAzienda) }}</dd>
              </div>
            </dl>
            <p class="nota">
              Il totale comprende il 10% di imprevisti ({{ euro(p().imprevisti) }} al mese). Per
              coprire i costi la quota mensile per azienda deve superare la cifra qui sopra.
            </p>
            <h3>Dove va la spesa</h3>
            <ul class="ripartizione">
              @for (s of p().sezioni; track s.categoria) {
                <li>
                  <span>{{ s.categoria }}</span>
                  <span class="track" aria-hidden="true"
                    ><span class="fill" [style.width.%]="quota(s.mensile)"></span
                  ></span>
                  <span class="importo">{{ euro(s.mensile) }}</span>
                </li>
              }
            </ul>
          </mat-card-content>
        </mat-card>
      </div>

      <mat-card appearance="outlined" class="confronto">
        <mat-card-content>
          <h2>Confronto tra le quattro soluzioni</h2>
          <table
            mat-table
            [dataSource]="confronto()"
            class="tabella-confronto"
            aria-label="Confronto tra soluzioni"
          >
            <ng-container matColumnDef="nome">
              <th mat-header-cell *matHeaderCellDef>Soluzione</th>
              <td mat-cell *matCellDef="let r">
                {{ r.etichetta }}
                @if (r.attuale) {
                  <span class="attuale">scelta attuale</span>
                }
              </td>
            </ng-container>
            <ng-container matColumnDef="mensile">
              <th mat-header-cell *matHeaderCellDef class="num">Al mese</th>
              <td mat-cell *matCellDef="let r" class="num">{{ euro(r.mensile) }}</td>
            </ng-container>
            <ng-container matColumnDef="diff">
              <th mat-header-cell *matHeaderCellDef class="num">Rispetto alla scelta attuale</th>
              <td mat-cell *matCellDef="let r" class="num">{{ differenza(r.differenza) }}</td>
            </ng-container>
            <tr mat-header-row *matHeaderRowDef="colonneConfronto"></tr>
            <tr mat-row *matRowDef="let row; columns: colonneConfronto"></tr>
          </table>
        </mat-card-content>
      </mat-card>

      @for (s of p().sezioni; track s.categoria) {
        <section class="sezione">
          <div class="titolo-sezione">
            <h2>{{ s.categoria }}</h2>
            <span class="spacer"></span>
            <strong class="num">{{ euro(s.mensile) }} al mese</strong>
          </div>
          <table mat-table [dataSource]="s.righe" class="voci" [attr.aria-label]="s.categoria">
            <ng-container matColumnDef="nome">
              <th mat-header-cell *matHeaderCellDef>Voce</th>
              <td mat-cell *matCellDef="let r">
                <div class="nome">{{ r.voce.nome }}</div>
                @if (r.voce.nota) {
                  <div class="dettaglio">{{ r.voce.nota }}</div>
                }
                @if (r.voce.fonte) {
                  <a
                    class="dettaglio"
                    [href]="r.voce.fonte"
                    target="_blank"
                    rel="noopener noreferrer"
                    >Listino ufficiale</a
                  >
                }
              </td>
            </ng-container>
            <ng-container matColumnDef="quantita">
              <th mat-header-cell *matHeaderCellDef class="num">Quantità</th>
              <td mat-cell *matCellDef="let r" class="num">{{ numero(r.quantita) }}</td>
            </ng-container>
            <ng-container matColumnDef="prezzo">
              <th mat-header-cell *matHeaderCellDef class="num">Prezzo unitario</th>
              <td mat-cell *matCellDef="let r" class="num">
                <mat-form-field class="prezzo" subscriptSizing="dynamic">
                  <input
                    matInput
                    type="number"
                    min="0"
                    step="0.0001"
                    [ngModel]="r.prezzo"
                    (ngModelChange)="impostaPrezzo(r.voce.id, $event)"
                    [attr.aria-label]="'Prezzo unitario: ' + r.voce.nome"
                    [attr.data-testid]="'prezzo-' + r.voce.id"
                  />
                  <span matTextSuffix>€</span>
                </mat-form-field>
                <div class="dettaglio">per {{ r.voce.unita }}</div>
              </td>
            </ng-container>
            <ng-container matColumnDef="mensile">
              <th mat-header-cell *matHeaderCellDef class="num">Al mese</th>
              <td mat-cell *matCellDef="let r" class="num">{{ euro(r.mensile) }}</td>
            </ng-container>
            <tr mat-header-row *matHeaderRowDef="colonne"></tr>
            <tr mat-row *matRowDef="let row; columns: colonne"></tr>
          </table>
        </section>
      }

      <mat-card appearance="outlined" class="manca">
        <mat-card-content>
          <h2>Non ancora nel preventivo</h2>
          <ul>
            <li>
              Imposte, commercialista e consulenza legale sul trattamento dei dati (GDPR, contratto
              di elaborazione con il provider AI).
            </li>
            <li>
              Assistenza ai clienti e tempo di sviluppo: sono il costo più grande, ma non una spesa
              di esercizio.
            </li>
            <li>
              Commissioni di incasso (carta, SEPA) e fatturazione elettronica, se si attivano i
              pagamenti dalla piattaforma.
            </li>
            <li>Secondo server in un’altra zona, per ripartire in caso di guasto del fornitore.</li>
          </ul>
        </mat-card-content>
      </mat-card>
    </div>
  `,
  styles: `
    .intro {
      max-width: 70ch;
      margin: 0 0 24px;
      color: var(--mat-sys-on-surface-variant);
    }
    .top {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(340px, 1fr));
      gap: 16px;
      margin-bottom: 16px;
      align-items: start;
    }
    mat-card {
      margin-bottom: 16px;
    }
    .top mat-card {
      margin-bottom: 0;
    }
    h2 {
      font: var(--mat-sys-title-large);
      margin: 0 0 16px;
    }
    h3 {
      font: var(--mat-sys-title-small);
      margin: 24px 0 8px;
    }
    .scelte {
      display: flex;
      flex-wrap: wrap;
      gap: 16px 32px;
    }
    .scelta {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .etichetta {
      font: var(--mat-sys-label-large);
      color: var(--mat-sys-on-surface-variant);
    }
    .campi {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
      gap: 12px;
    }
    .totali {
      display: flex;
      flex-wrap: wrap;
      gap: 16px 32px;
      margin: 0 0 16px;
    }
    .totali dt {
      font: var(--mat-sys-label-large);
      color: var(--mat-sys-on-surface-variant);
    }
    .totali dd {
      margin: 0;
      font: var(--mat-sys-headline-small);
      font-variant-numeric: tabular-nums;
    }
    .totali dd.grande {
      font: var(--mat-sys-headline-large);
    }
    .nota {
      margin: 0;
      color: var(--mat-sys-on-surface-variant);
      max-width: 60ch;
    }
    .ripartizione {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .ripartizione li {
      display: grid;
      grid-template-columns: minmax(120px, 1fr) minmax(60px, 1.4fr) auto;
      gap: 12px;
      align-items: center;
      margin: 8px 0;
    }
    .importo {
      font-variant-numeric: tabular-nums;
      text-align: right;
      min-width: 84px;
    }
    .track {
      display: block;
      height: 8px;
      border-radius: 4px;
      background: var(--mat-sys-surface-variant);
    }
    .fill {
      display: block;
      height: 100%;
      border-radius: 4px;
      background: var(--mat-sys-primary);
    }
    table {
      width: 100%;
    }
    .num {
      text-align: right;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .attuale {
      margin-left: 8px;
      padding: 2px 8px;
      border-radius: 8px;
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
      font: var(--mat-sys-label-small);
    }
    .sezione {
      margin: 24px 0;
    }
    .titolo-sezione {
      display: flex;
      align-items: baseline;
      gap: 16px;
      margin-bottom: 4px;
    }
    .titolo-sezione h2 {
      margin: 0;
    }
    .voci td,
    .voci th {
      vertical-align: top;
      padding-top: 8px;
      padding-bottom: 8px;
    }
    .voci .nome {
      max-width: 62ch;
    }
    .dettaglio {
      display: block;
      max-width: 62ch;
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    a.dettaglio {
      color: var(--mat-sys-primary);
    }
    .prezzo {
      width: 150px;
      --mat-form-field-container-height: 40px;
      --mat-form-field-container-vertical-padding: 8px;
    }
    .manca ul {
      margin: 0;
      padding-left: 20px;
      max-width: 70ch;
    }
    .manca li {
      margin: 6px 0;
    }
  `,
})
export class PreventivoCostiPage {
  readonly verifica = VERIFICA_PREZZI;
  readonly gruppi = GRUPPI_IPOTESI;
  readonly euro = euro;
  readonly colonne = ['nome', 'quantita', 'prezzo', 'mensile'];
  readonly colonneConfronto = ['nome', 'mensile', 'diff'];

  readonly ipotesi = signal<Ipotesi>({ ...IPOTESI_BASE });
  readonly prezzi = signal<Record<string, number>>({});
  readonly scenario = signal<Scenario>({ hosting: 'vps', database: 'docker' });

  readonly p = computed(() => calcola(VOCI, this.prezzi(), this.ipotesi(), this.scenario()));

  readonly confronto = computed(() => {
    const attuale = this.scenario();
    const mensileAttuale = this.p().mensile;
    return SCENARI.map((s) => {
      const mensile = calcola(VOCI, this.prezzi(), this.ipotesi(), s.scenario).mensile;
      return {
        etichetta: s.etichetta,
        mensile,
        differenza: mensile - mensileAttuale,
        attuale: s.scenario.hosting === attuale.hosting && s.scenario.database === attuale.database,
      };
    });
  });

  imposta(campo: 'hosting' | 'database', valore: Hosting | Database): void {
    this.scenario.update((s) => ({ ...s, [campo]: valore }));
  }

  impostaIpotesi(chiave: keyof Ipotesi, valore: number | null): void {
    this.ipotesi.update((i) => ({ ...i, [chiave]: nonNegativo(valore) }));
  }

  impostaPrezzo(id: string, valore: number | null): void {
    this.prezzi.update((p) => ({ ...p, [id]: nonNegativo(valore) }));
  }

  ripristina(): void {
    this.ipotesi.set({ ...IPOTESI_BASE });
    this.prezzi.set({});
  }

  /** Quota della categoria sul subtotale, per la lunghezza della barra. */
  quota(mensile: number): number {
    const subtotale = this.p().subtotale;
    return subtotale > 0 ? (mensile / subtotale) * 100 : 0;
  }

  numero(v: number): string {
    return NUMERO.format(v);
  }

  differenza(v: number): string {
    if (Math.abs(v) < 0.005) return '—';
    return `${v > 0 ? '+' : '−'}${PREZZO.format(Math.abs(v))}`;
  }
}
