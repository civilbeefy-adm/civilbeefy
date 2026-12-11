import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTabsModule } from '@angular/material/tabs';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { CampoDataComponent } from '../../shared/campo-data.component';
import { openConfirm } from '../../shared/dialogo-conferma';
import { euro } from '../../shared/euro';
import { dataLeggibile, testoScostamento, testoTempi } from './cantieri.format';
import {
  Cantiere,
  CantieriService,
  Contatto,
  DatiCantiere,
  ETICHETTE_STATO,
  NOMINE,
  StatoCantiere,
} from './cantieri.service';
import { datiMancanti } from './cantieri.completezza';
import { SemaforoBadge } from './semaforo-badge.component';
import { SOGLIE, calcolaSemaforo } from './semaforo';

/** Percentuale di `valore` su `massimo`, tra 0 e 100. */
function quota(valore: number, massimo: number): number {
  return massimo > 0 ? Math.max(0, Math.min(100, (valore / massimo) * 100)) : 0;
}

/** Scheda di un cantiere: andamento in evidenza, poi dati, nomine e contatti. Ogni sezione ha il suo permesso. */
@Component({
  selector: 'app-cantiere-scheda',
  imports: [
    FormsModule,
    RouterLink,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressBarModule,
    MatSelectModule,
    MatTabsModule,
    CampoDataComponent,
    SemaforoBadge,
  ],
  template: `
    <div class="page">
      <nav class="briciole" aria-label="Percorso">
        <a routerLink="/cantieri">Cantieri</a>
        <mat-icon aria-hidden="true">chevron_right</mat-icon>
        <span aria-current="page">Scheda cantiere</span>
      </nav>

      @if (cantiere(); as c) {
        <header class="testata">
          <div class="titoli">
            <h1>{{ dati.name || 'Cantiere senza nome' }}</h1>
            <p class="meta">
              @if (dati.code) {
                <span class="codice">{{ dati.code }}</span>
              }
              @if (dati.client) {
                <span>{{ dati.client }}</span>
              }
              @if (dati.address) {
                <span class="indirizzo"
                  ><mat-icon aria-hidden="true">place</mat-icon>{{ dati.address }}</span
                >
              }
            </p>
          </div>
          <div class="stato-testata">
            <span class="chip-stato">{{ etichettaStato(dati.status) }}</span>
            <app-semaforo-badge [livello]="esito()?.complessivo ?? 'ok'" />
            @if (puoCancellare()) {
              <button
                mat-icon-button
                aria-label="Elimina cantiere"
                (click)="elimina()"
                data-testid="delete-site"
              >
                <mat-icon>delete</mat-icon>
              </button>
            }
          </div>
        </header>

        @if (mancanti().length > 0 && puoModificare('cantieri-dati')) {
          <aside class="da-completare" role="status" data-testid="site-incomplete">
            <mat-icon aria-hidden="true">edit_note</mat-icon>
            <div>
              <strong>Cantiere da completare.</strong>
              Mancano ancora: {{ mancanti().join(', ') }}. Inseriscili nella scheda «Dati e
              semaforo» e premi «Salva dati».
            </div>
          </aside>
        }

        <section class="andamento" aria-label="Andamento del cantiere">
          <div class="blocco">
            <h2>Avanzamento e tempi</h2>
            <p class="valore num">{{ dati.progress || 0 }}<small>%</small></p>
            <mat-progress-bar
              mode="determinate"
              [value]="dati.progress || 0"
              aria-label="Avanzamento lavori"
            />
            <p class="dettaglio">
              {{ date().consegna }} <mat-icon aria-hidden="true">arrow_right_alt</mat-icon>
              {{ date().fine }}
            </p>
            <app-semaforo-badge [livello]="esito()?.tempi ?? 'ok'" [etichetta]="tempi()" />
          </div>
          <div class="blocco">
            <h2>Costi</h2>
            <p class="valore num">{{ euro(num(dati.costsManual)) }}</p>
            <div class="barre">
              <div class="barra">
                <span>Sostenuti</span>
                <mat-progress-bar
                  mode="determinate"
                  [value]="quota(num(dati.costsManual), massimoCosti())"
                  aria-label="Costi sostenuti"
                />
              </div>
              <div class="barra">
                <span>Attesi all'avanzamento</span>
                <mat-progress-bar
                  class="riferimento"
                  mode="determinate"
                  [value]="quota(costiAttesi(), massimoCosti())"
                  aria-label="Costi attesi"
                />
              </div>
            </div>
            <p class="dettaglio num">Attesi {{ euro(costiAttesi()) }}</p>
            <app-semaforo-badge [livello]="esito()?.costi ?? 'ok'" [etichetta]="costi()" />
          </div>
          <div class="blocco">
            <h2>Fatturazione</h2>
            <p class="valore num">{{ euro(num(dati.invoicedManual)) }}</p>
            <div class="barre">
              <div class="barra">
                <span>Fatturato</span>
                <mat-progress-bar
                  mode="determinate"
                  [value]="quota(num(dati.invoicedManual), num(dati.amount))"
                  aria-label="Fatturato"
                />
              </div>
              <div class="barra">
                <span>Incassato</span>
                <mat-progress-bar
                  class="riferimento"
                  mode="determinate"
                  [value]="quota(num(dati.collectedManual), num(dati.amount))"
                  aria-label="Incassato"
                />
              </div>
            </div>
            <p class="dettaglio num">
              Incassato {{ euro(num(dati.collectedManual)) }} su {{ euro(num(dati.amount)) }}
            </p>
          </div>
        </section>

        <mat-tab-group animationDuration="0ms" [(selectedIndex)]="scheda">
          @if (vede('cantieri-dati')) {
            <mat-tab label="Dati e semaforo">
              <form class="form" #f="ngForm" (ngSubmit)="salvaDati()">
                <fieldset [disabled]="!puoModificare('cantieri-dati')">
                  <legend>Anagrafica</legend>
                  <div class="griglia">
                    <mat-form-field class="s3"
                      ><mat-label>Codice (facoltativo)</mat-label>
                      <input matInput name="code" [(ngModel)]="dati.code" maxlength="40"
                    /></mat-form-field>
                    <mat-form-field class="s9"
                      ><mat-label>Nome</mat-label>
                      <input matInput name="name" [(ngModel)]="dati.name" required maxlength="200"
                    /></mat-form-field>
                    <mat-form-field class="s6"
                      ><mat-label>Committente</mat-label>
                      <input matInput name="client" [(ngModel)]="dati.client" maxlength="200"
                    /></mat-form-field>
                    <mat-form-field class="s3"
                      ><mat-label>CIG</mat-label>
                      <input matInput name="cig" [(ngModel)]="dati.cig" maxlength="20"
                    /></mat-form-field>
                    <mat-form-field class="s3"
                      ><mat-label>CUP</mat-label>
                      <input matInput name="cup" [(ngModel)]="dati.cup" maxlength="20"
                    /></mat-form-field>
                    <mat-form-field class="s12"
                      ><mat-label>Indirizzo</mat-label>
                      <input matInput name="address" [(ngModel)]="dati.address" maxlength="300"
                    /></mat-form-field>
                  </div>
                </fieldset>

                <fieldset [disabled]="!puoModificare('cantieri-dati')">
                  <legend>Contratto e importi</legend>
                  <div class="griglia">
                    <mat-form-field class="s4"
                      ><mat-label>Importo contrattuale</mat-label>
                      <input
                        matInput
                        type="number"
                        min="0"
                        name="amount"
                        [(ngModel)]="dati.amount"
                        required
                      /><span matTextSuffix>€</span></mat-form-field
                    >
                    <mat-form-field class="s4"
                      ><mat-label>Costo di gara</mat-label>
                      <input
                        matInput
                        type="number"
                        min="0"
                        name="bidCost"
                        [(ngModel)]="dati.bidCost"
                        required
                      /><span matTextSuffix>€</span></mat-form-field
                    >
                    <mat-form-field class="s4"
                      ><mat-label>Costi sostenuti</mat-label>
                      <input
                        matInput
                        type="number"
                        min="0"
                        name="costsManual"
                        [(ngModel)]="dati.costsManual"
                        required
                      /><span matTextSuffix>€</span></mat-form-field
                    >
                    <mat-form-field class="s4"
                      ><mat-label>Fatturato</mat-label>
                      <input
                        matInput
                        type="number"
                        min="0"
                        name="invoicedManual"
                        [(ngModel)]="dati.invoicedManual"
                        required
                      /><span matTextSuffix>€</span></mat-form-field
                    >
                    <mat-form-field class="s4"
                      ><mat-label>Incassato</mat-label>
                      <input
                        matInput
                        type="number"
                        min="0"
                        name="collectedManual"
                        [(ngModel)]="dati.collectedManual"
                        required
                      /><span matTextSuffix>€</span></mat-form-field
                    >
                  </div>
                </fieldset>

                <fieldset [disabled]="!puoModificare('cantieri-dati')">
                  <legend>Tempi e stato</legend>
                  <div class="griglia">
                    <app-campo-data class="s3" etichetta="Consegna lavori" [(valore)]="consegna" />
                    <app-campo-data class="s3" etichetta="Fine prevista" [(valore)]="fine" />
                    <mat-form-field class="s3"
                      ><mat-label>Stato</mat-label>
                      <mat-select name="status" [(ngModel)]="dati.status">
                        @for (s of stati; track s.chiave) {
                          <mat-option [value]="s.chiave">{{ s.etichetta }}</mat-option>
                        }
                      </mat-select></mat-form-field
                    >
                    <mat-form-field class="s3"
                      ><mat-label>Avanzamento</mat-label>
                      <input
                        matInput
                        type="number"
                        min="0"
                        max="100"
                        name="progress"
                        [(ngModel)]="dati.progress"
                        required
                      /><span matTextSuffix>%</span></mat-form-field
                    >
                    <mat-form-field class="s6"
                      ><mat-label>Responsabile (identificativo utente)</mat-label>
                      <input
                        matInput
                        name="managerId"
                        [(ngModel)]="dati.managerId"
                        maxlength="100"
                      />
                      <mat-hint
                        >I ruoli con ambito «assegnati» vedono solo i cantieri di cui sono
                        responsabili.</mat-hint
                      ></mat-form-field
                    >
                  </div>
                </fieldset>

                <fieldset [disabled]="!puoModificare('cantieri-dati')">
                  <legend>Soglie del semaforo</legend>
                  <p class="aiuto">
                    Oltre queste soglie il semaforo passa ad «Attenzione» e poi a «Critico».
                  </p>
                  <div class="griglia">
                    @for (s of campiSoglia; track s.chiave) {
                      <mat-form-field class="s3"
                        ><mat-label>{{ s.etichetta }}</mat-label>
                        <input
                          matInput
                          type="number"
                          min="0"
                          [name]="s.chiave"
                          [ngModel]="soglia(s.chiave)"
                          (ngModelChange)="impostaSoglia(s.chiave, $event)"
                        /><span matTextSuffix>{{ s.unita }}</span></mat-form-field
                      >
                    }
                  </div>
                </fieldset>

                @if (puoModificare('cantieri-dati')) {
                  <div class="azioni">
                    @if (datiSporchi()) {
                      <span class="non-salvato"
                        ><mat-icon aria-hidden="true">edit</mat-icon>Modifiche non salvate</span
                      >
                    }
                    <button
                      mat-flat-button
                      type="submit"
                      [disabled]="f.invalid || !datiSporchi()"
                      data-testid="save-dati"
                    >
                      Salva dati
                    </button>
                  </div>
                }
              </form>
            </mat-tab>
          }
          @if (vede('cantieri-nomine')) {
            <mat-tab label="Nomine">
              <form class="form" (ngSubmit)="salvaNomine()">
                <fieldset [disabled]="!puoModificare('cantieri-nomine')">
                  <legend>Incarichi di cantiere</legend>
                  <p class="aiuto">
                    Chi ricopre ogni ruolo previsto dal cantiere. Lascia vuoto un incarico non
                    ancora assegnato.
                  </p>
                  <div class="griglia">
                    @for (n of nomine; track n.chiave) {
                      <mat-form-field class="s6"
                        ><mat-label>{{ n.etichetta }}</mat-label>
                        <mat-icon matPrefix aria-hidden="true">badge</mat-icon>
                        <input
                          matInput
                          [name]="n.chiave"
                          [(ngModel)]="appuntamenti[n.chiave]"
                          maxlength="200"
                          placeholder="Non nominato"
                      /></mat-form-field>
                    }
                  </div>
                </fieldset>
                @if (puoModificare('cantieri-nomine')) {
                  <div class="azioni">
                    @if (nomineSporche()) {
                      <span class="non-salvato"
                        ><mat-icon aria-hidden="true">edit</mat-icon>Modifiche non salvate</span
                      >
                    }
                    <button
                      mat-flat-button
                      type="submit"
                      [disabled]="!nomineSporche()"
                      data-testid="save-nomine"
                    >
                      Salva nomine
                    </button>
                  </div>
                }
              </form>
            </mat-tab>
          }
          @if (vede('cantieri-contatti')) {
            <mat-tab label="Contatti esterni">
              <div class="form">
                <fieldset [disabled]="!puoModificare('cantieri-contatti')">
                  <legend>Referenti esterni</legend>
                  @for (k of contatti(); track $index) {
                    <div class="contatto">
                      <mat-form-field subscriptSizing="dynamic"
                        ><mat-label>Ruolo</mat-label>
                        <input matInput [name]="'r' + $index" [(ngModel)]="k.role" maxlength="100"
                      /></mat-form-field>
                      <mat-form-field subscriptSizing="dynamic"
                        ><mat-label>Nome</mat-label>
                        <input matInput [name]="'n' + $index" [(ngModel)]="k.name" maxlength="200"
                      /></mat-form-field>
                      <mat-form-field subscriptSizing="dynamic"
                        ><mat-label>Telefono</mat-label>
                        <input
                          matInput
                          type="tel"
                          [name]="'t' + $index"
                          [(ngModel)]="k.phone"
                          maxlength="50"
                      /></mat-form-field>
                      <mat-form-field subscriptSizing="dynamic"
                        ><mat-label>Email</mat-label>
                        <input
                          matInput
                          type="email"
                          [name]="'e' + $index"
                          [(ngModel)]="k.email"
                          maxlength="200"
                      /></mat-form-field>
                      @if (puoModificare('cantieri-contatti')) {
                        <button
                          mat-icon-button
                          type="button"
                          aria-label="Rimuovi contatto"
                          (click)="rimuoviContatto($index)"
                        >
                          <mat-icon>close</mat-icon>
                        </button>
                      }
                    </div>
                  } @empty {
                    <div class="vuoto">
                      <mat-icon aria-hidden="true">contacts</mat-icon>
                      <p>
                        Nessun contatto esterno: direttore lavori, committente, coordinatore
                        sicurezza.
                      </p>
                    </div>
                  }
                </fieldset>
                @if (puoModificare('cantieri-contatti')) {
                  <div class="azioni">
                    <button mat-button type="button" (click)="aggiungiContatto()">
                      <mat-icon>add</mat-icon>Aggiungi contatto
                    </button>
                    <span class="spacer"></span>
                    @if (contattiSporchi()) {
                      <span class="non-salvato"
                        ><mat-icon aria-hidden="true">edit</mat-icon>Modifiche non salvate</span
                      >
                    }
                    <button
                      mat-flat-button
                      type="button"
                      (click)="salvaContatti()"
                      [disabled]="!contattiSporchi()"
                      data-testid="save-contatti"
                    >
                      Salva contatti
                    </button>
                  </div>
                }
              </div>
            </mat-tab>
          }
        </mat-tab-group>
      } @else if (!caricamento()) {
        <section class="vuoto pagina">
          <mat-icon aria-hidden="true">search_off</mat-icon>
          <h2>Cantiere non trovato</h2>
          <p>Non esiste oppure non è assegnato a te.</p>
          <a mat-flat-button routerLink="/cantieri">Torna all'elenco</a>
        </section>
      }
    </div>
  `,
  styles: `
    .da-completare {
      display: flex;
      gap: 12px;
      align-items: flex-start;
      margin-bottom: 20px;
      padding: 12px 16px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
      font: var(--mat-sys-body-medium);
    }
    .da-completare mat-icon {
      flex: none;
    }
    .briciole {
      display: flex;
      align-items: center;
      gap: 2px;
      margin-bottom: 8px;
      font: var(--mat-sys-label-large);
      color: var(--mat-sys-on-surface-variant);
    }
    .briciole mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
    .briciole a {
      color: inherit;
    }
    .testata {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px 24px;
      margin-bottom: 20px;
    }
    .titoli {
      min-width: 0;
      flex: 1 1 360px;
    }
    h1 {
      margin: 0 0 4px;
      text-wrap: balance;
    }
    .meta {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 16px;
      margin: 0;
      color: var(--mat-sys-on-surface-variant);
    }
    .codice {
      font-variant-numeric: tabular-nums;
      font-weight: 500;
    }
    .indirizzo {
      display: inline-flex;
      align-items: center;
      gap: 2px;
    }
    .indirizzo mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
    .stato-testata {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .chip-stato {
      padding: 2px 10px;
      border-radius: var(--mat-sys-corner-full);
      border: 1px solid var(--mat-sys-outline-variant);
      font: var(--mat-sys-label-medium);
      color: var(--mat-sys-on-surface-variant);
    }

    .andamento {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      margin-bottom: 8px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface);
    }
    .blocco {
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding: 20px 24px;
      align-items: flex-start;
    }
    .blocco + .blocco {
      border-left: 1px solid var(--mat-sys-outline-variant);
    }
    .blocco h2 {
      margin: 0;
      font: var(--mat-sys-label-large);
      color: var(--mat-sys-on-surface-variant);
    }
    .valore {
      margin: 0;
      font: var(--mat-sys-headline-small);
    }
    .valore small {
      font: var(--mat-sys-title-medium);
      margin-left: 2px;
      color: var(--mat-sys-on-surface-variant);
    }
    .blocco > mat-progress-bar,
    .barre,
    .barra mat-progress-bar {
      width: 100%;
    }
    mat-progress-bar {
      border-radius: var(--mat-sys-corner-full);
    }
    .riferimento {
      --mat-progress-bar-active-indicator-color: var(--mat-sys-outline);
      --mdc-linear-progress-active-indicator-color: var(--mat-sys-outline);
    }
    .barre {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .barra {
      display: flex;
      flex-direction: column;
      gap: 4px;
      font: var(--mat-sys-label-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .dettaglio {
      display: flex;
      align-items: center;
      gap: 4px;
      margin: 0;
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .dettaglio mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
    .num {
      font-variant-numeric: tabular-nums;
    }

    .form {
      max-width: 960px;
      padding: 24px 0 8px;
    }
    fieldset {
      min-width: 0;
      margin: 0 0 28px;
      padding: 0;
      border: 0;
    }
    legend {
      padding: 0;
      margin-bottom: 4px;
      font: var(--mat-sys-title-medium);
    }
    .aiuto {
      margin: 0 0 12px;
      font: var(--mat-sys-body-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .griglia {
      display: grid;
      grid-template-columns: repeat(12, minmax(0, 1fr));
      gap: 0 16px;
      margin-top: 12px;
    }
    .griglia > * {
      grid-column: span 12;
    }
    .griglia > .s3 {
      grid-column: span 3;
    }
    .griglia > .s4 {
      grid-column: span 4;
    }
    .griglia > .s6 {
      grid-column: span 6;
    }
    .griglia > .s9 {
      grid-column: span 9;
    }
    app-campo-data {
      display: block;
    }
    .azioni {
      position: sticky;
      bottom: 0;
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 12px;
      padding: 12px 0;
      background: linear-gradient(to top, var(--mat-sys-background) 70%, transparent);
    }
    .non-salvato {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font: var(--mat-sys-label-large);
      color: var(--mat-sys-on-surface-variant);
    }
    .non-salvato mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
    .contatto {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr)) auto;
      align-items: center;
      gap: 12px;
      padding: 12px 0;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .vuoto {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
      padding: 32px 16px;
      text-align: center;
      border: 1px dashed var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
      color: var(--mat-sys-on-surface-variant);
    }
    .vuoto mat-icon {
      font-size: 36px;
      width: 36px;
      height: 36px;
      color: var(--mat-sys-primary);
    }
    .vuoto h2 {
      margin: 0;
      font: var(--mat-sys-title-medium);
      color: var(--mat-sys-on-surface);
    }
    .vuoto p {
      margin: 0 0 8px;
      max-width: 44ch;
    }
    .vuoto.pagina {
      padding: 64px 24px;
    }

    @media (max-width: 900px) {
      .andamento {
        grid-template-columns: 1fr;
      }
      .blocco + .blocco {
        border-left: 0;
        border-top: 1px solid var(--mat-sys-outline-variant);
      }
      .griglia > .s3,
      .griglia > .s4 {
        grid-column: span 6;
      }
      .griglia > .s9 {
        grid-column: span 12;
      }
      .contatto {
        grid-template-columns: repeat(2, minmax(0, 1fr)) auto;
      }
    }
    @media (max-width: 560px) {
      .griglia > * {
        grid-column: span 12 !important;
      }
      .contatto {
        grid-template-columns: 1fr;
      }
    }
  `,
})
export class CantiereSchedaPage implements OnInit {
  private readonly service = inject(CantieriService);
  private readonly profile = inject(ProfiloService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly dialog = inject(MatDialog);
  private readonly snack = inject(MatSnackBar);

  readonly euro = euro;
  readonly quota = quota;
  readonly nomine = NOMINE;
  readonly stati = (Object.keys(ETICHETTE_STATO) as StatoCantiere[]).map((chiave) => ({
    chiave,
    etichetta: ETICHETTE_STATO[chiave],
  }));
  readonly campiSoglia = [
    { chiave: 'costiAttenzione', etichetta: 'Costi: attenzione oltre', unita: '%' },
    { chiave: 'costiCritico', etichetta: 'Costi: critico oltre', unita: '%' },
    { chiave: 'ritardoAttenzione', etichetta: 'Ritardo: attenzione oltre', unita: 'giorni' },
    { chiave: 'ritardoCritico', etichetta: 'Ritardo: critico oltre', unita: 'giorni' },
  ] as const;

  readonly cantiere = signal<Cantiere | null>(null);
  /** Dati utili ancora vuoti, sul cantiere salvato (non sulle modifiche in corso). */
  readonly mancanti = computed(() => {
    const c = this.cantiere();
    return c ? datiMancanti(c) : [];
  });
  readonly caricamento = signal(true);
  readonly contatti = signal<Contatto[]>([]);
  scheda = 0;
  dati = {} as DatiCantiere;
  appuntamenti: Record<string, string> = {};
  private fotoDati = '';
  private fotoNomine = '';
  private fotoContatti = '';

  esito() {
    return this.cantiere() ? calcolaSemaforo(this.dati) : null;
  }

  get consegna(): string {
    return this.dati.deliveryDate ?? '';
  }
  set consegna(v: string) {
    this.dati.deliveryDate = v || null;
  }
  get fine(): string {
    return this.dati.endDate ?? '';
  }
  set fine(v: string) {
    this.dati.endDate = v || null;
  }

  async ngOnInit(): Promise<void> {
    await this.profile.load();
    const c = await this.service.get(this.route.snapshot.paramMap.get('id') ?? '');
    if (c) {
      this.imposta(c);
    }
    this.caricamento.set(false);
  }

  vede(voce: string): boolean {
    return this.profile.hasPermission(`${voce}:view`);
  }

  puoModificare(voce: string): boolean {
    return this.profile.hasPermission(`${voce}:edit`);
  }

  puoCancellare(): boolean {
    return this.profile.hasPermission('cantieri-elenco:edit');
  }

  etichettaStato(s: StatoCantiere): string {
    return ETICHETTE_STATO[s] ?? s;
  }

  num(v: unknown): number {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }

  /** Costi che, in proporzione all'avanzamento, ci si aspetta di aver sostenuto. */
  costiAttesi(): number {
    return (this.num(this.dati.bidCost) * this.num(this.dati.progress)) / 100;
  }

  massimoCosti(): number {
    return Math.max(this.num(this.dati.costsManual), this.costiAttesi());
  }

  date(): { consegna: string; fine: string } {
    return {
      consegna: dataLeggibile(this.dati.deliveryDate) ?? 'Consegna non indicata',
      fine: dataLeggibile(this.dati.endDate) ?? 'Fine non indicata',
    };
  }

  tempi(): string {
    const e = this.esito();
    return e ? testoTempi(this.dati.status, this.dati.endDate, e) : '';
  }

  costi(): string {
    const e = this.esito();
    const s = e ? testoScostamento(e) : null;
    return s ? `Costi ${s} sul previsto` : 'Costi non ancora valutabili';
  }

  soglia(chiave: keyof typeof SOGLIE): number {
    const v = Number(this.dati.thresholds?.[chiave]);
    return this.dati.thresholds?.[chiave] === undefined || !Number.isFinite(v) ? SOGLIE[chiave] : v;
  }

  impostaSoglia(chiave: string, valore: number | null): void {
    this.dati.thresholds = { ...this.dati.thresholds, [chiave]: valore };
  }

  datiSporchi(): boolean {
    return JSON.stringify(this.dati) !== this.fotoDati;
  }

  nomineSporche(): boolean {
    return JSON.stringify(this.appuntamenti) !== this.fotoNomine;
  }

  contattiSporchi(): boolean {
    return JSON.stringify(this.contatti()) !== this.fotoContatti;
  }

  aggiungiContatto(): void {
    this.contatti.update((l) => [...l, { role: '', name: '' }]);
  }

  rimuoviContatto(i: number): void {
    this.contatti.update((l) => l.filter((_, n) => n !== i));
  }

  async salvaDati(): Promise<void> {
    const c = this.cantiere();
    if (!c) return;
    const dati = {
      ...this.dati,
      amount: Number(this.dati.amount),
      bidCost: Number(this.dati.bidCost),
    } as DatiCantiere;
    await this.service.saveDati(c, dati);
    this.cantiere.set({ ...c, ...dati });
    this.dati = { ...dati };
    this.fotoDati = JSON.stringify(this.dati);
    this.snack.open('Dati salvati', 'Chiudi', { duration: 3000 });
  }

  async salvaNomine(): Promise<void> {
    const c = this.cantiere();
    if (!c) return;
    const pulite = Object.fromEntries(
      Object.entries(this.appuntamenti).filter(([, v]) => v?.trim()),
    );
    await this.service.saveNomine(c, pulite);
    this.cantiere.set({ ...c, appointments: pulite });
    this.appuntamenti = { ...pulite };
    this.fotoNomine = JSON.stringify(this.appuntamenti);
    this.snack.open('Nomine salvate', 'Chiudi', { duration: 3000 });
  }

  async salvaContatti(): Promise<void> {
    const c = this.cantiere();
    if (!c) return;
    const pulite = this.contatti().filter((k) => k.name.trim() || k.role.trim());
    await this.service.saveContatti(c, pulite);
    this.cantiere.set({ ...c, contacts: pulite });
    this.contatti.set(pulite);
    this.fotoContatti = JSON.stringify(pulite);
    this.snack.open('Contatti salvati', 'Chiudi', { duration: 3000 });
  }

  async elimina(): Promise<void> {
    const c = this.cantiere();
    if (!c) return;
    const ok = await openConfirm(this.dialog, {
      title: 'Eliminare il cantiere?',
      message: `${c.code ? c.code + ' · ' : ''}${c.name} sparisce dall'elenco per tutta l'azienda.`,
      confirm: 'Elimina',
    });
    if (ok) {
      await this.service.remove(c);
      await this.router.navigate(['/cantieri']);
    }
  }

  private imposta(c: Cantiere): void {
    this.cantiere.set(c);
    const { id: _id, appointments, contacts, version: _v, ...dati } = c;
    this.dati = { ...dati, thresholds: { ...c.thresholds } };
    this.appuntamenti = { ...appointments };
    this.contatti.set(contacts.map((k) => ({ ...k })));
    this.fotoDati = JSON.stringify(this.dati);
    this.fotoNomine = JSON.stringify(this.appuntamenti);
    this.fotoContatti = JSON.stringify(this.contatti());
  }
}
