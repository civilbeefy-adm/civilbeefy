import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTabsModule } from '@angular/material/tabs';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { CampoDataComponent } from '../../shared/campo-data.component';
import { openConfirm } from '../../shared/dialogo-conferma';
import {
  Cantiere,
  CantieriService,
  Contatto,
  ETICHETTE_RUOLI_ESTERNI,
  RUOLI_ESTERNI,
  DatiCantiere,
  ETICHETTE_STATO,
  NOMINE,
  Nomina,
  PersonaScelta,
  StatoCantiere,
  nominaDi,
} from './cantieri.service';
import { datiMancanti } from './cantieri.completezza';
import { SemaforoBadge } from './semaforo-badge.component';
import { SOGLIE, calcolaSemaforo } from './semaforo';

/** Percentuale di `valore` su `massimo`, tra 0 e 100. */
function quota(valore: number, massimo: number): number {
  return massimo > 0 ? Math.max(0, Math.min(100, (valore / massimo) * 100)) : 0;
}

/** Scheda di un cantiere: dati, nomine e contatti. Ogni sezione ha il suo permesso. */
@Component({
  selector: 'app-cantiere-scheda',
  imports: [
    FormsModule,
    RouterLink,
    MatAutocompleteModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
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
                      ><mat-label>Responsabile</mat-label>
                      <mat-select name="managerId" [(ngModel)]="dati.managerId">
                        <mat-option [value]="null">Nessuno</mat-option>
                        @for (p of personeResponsabile(); track p.id) {
                          <mat-option [value]="p.id">{{ p.name }}</mat-option>
                        }
                      </mat-select>
                      <mat-hint
                        >Chi ha ambito «assegnati» vede solo i suoi cantieri.</mat-hint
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
          @if (vede('cantieri-nomine') || vede('cantieri-contatti')) {
            <mat-tab label="Nomine">
              <form class="form" (ngSubmit)="salvaNomineEdEsterni()">
                @if (vede('cantieri-nomine')) {
                  <fieldset [disabled]="!puoModificare('cantieri-nomine')">
                    <legend>Incarichi dell'impresa</legend>
                    <p class="aiuto">
                      Le tre figure dell'impresa sono obbligatorie: scegli un utente dell'azienda o
                      scrivi un nome.
                    </p>
                    <div class="colonna">
                      @for (n of nomine; track n.chiave) {
                        <mat-form-field subscriptSizing="dynamic"
                          ><mat-label>{{ n.etichetta }}</mat-label>
                          <mat-icon matPrefix aria-hidden="true">{{
                            appuntamenti[n.chiave]?.user_id ? 'account_circle' : 'badge'
                          }}</mat-icon>
                          <input
                            matInput
                            [name]="n.chiave"
                            [ngModel]="appuntamenti[n.chiave]?.name ?? ''"
                            (ngModelChange)="scrivi(n.chiave, $event)"
                            [matAutocomplete]="elenco"
                            maxlength="200"
                            autocomplete="off"
                            required
                            [attr.data-testid]="'nomina-' + n.chiave"
                          />
                          <mat-autocomplete
                            #elenco="matAutocomplete"
                            (optionSelected)="scegli(n.chiave, $event.option.value)"
                          >
                            @for (p of proposte(n.chiave); track p.id) {
                              <mat-option [value]="p">{{ p.name }}</mat-option>
                            }
                          </mat-autocomplete>
                          <mat-hint>{{ suggerimento(n.chiave) }}</mat-hint>
                        </mat-form-field>
                      }
                    </div>
                  </fieldset>
                }
                @if (vede('cantieri-contatti')) {
                  <fieldset [disabled]="!puoModificare('cantieri-contatti')">
                    <legend>Personale esterno</legend>
                    <p class="aiuto">
                      RUP, direttore dei lavori, coordinatori della sicurezza, collaudatore e
                      progettista non accedono a Civil Beefy: si inserisce solo la loro anagrafica.
                    </p>
                    @for (k of contatti(); track $index) {
                      <div class="esterno">
                        <div class="riga-ruolo">
                          <mat-form-field subscriptSizing="dynamic"
                            ><mat-label>Ruolo</mat-label>
                            <mat-select [name]="'r' + $index" [(ngModel)]="k.role">
                              @for (r of ruoliPer(k.role); track r) {
                                <mat-option [value]="r">{{ etichettaRuolo(r) }}</mat-option>
                              }
                            </mat-select></mat-form-field
                          >
                          <mat-form-field subscriptSizing="dynamic"
                            ><mat-label>Nome e cognome</mat-label>
                            <mat-icon matPrefix aria-hidden="true">badge</mat-icon>
                            <input
                              matInput
                              [name]="'n' + $index"
                              [(ngModel)]="k.name"
                              maxlength="200"
                              autocomplete="off"
                          /></mat-form-field>
                          @if (puoModificare('cantieri-contatti')) {
                            <button
                              mat-icon-button
                              type="button"
                              aria-label="Rimuovi persona"
                              (click)="rimuoviContatto($index)"
                            >
                              <mat-icon>close</mat-icon>
                            </button>
                          }
                        </div>
                        <div class="riga-recapiti">
                          <mat-form-field subscriptSizing="dynamic"
                            ><mat-label>Azienda o studio</mat-label>
                            <input
                              matInput
                              [name]="'a' + $index"
                              [(ngModel)]="k.company"
                              maxlength="200"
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
                        </div>
                      </div>
                    } @empty {
                      <p class="vuoto-inline">Nessuna persona esterna inserita.</p>
                    }
                    @if (puoModificare('cantieri-contatti')) {
                      <button mat-button type="button" (click)="aggiungiContatto()">
                        <mat-icon>add</mat-icon>Aggiungi persona
                      </button>
                    }
                  </fieldset>
                }
                @if (puoModificare('cantieri-nomine') || puoModificare('cantieri-contatti')) {
                  <div class="azioni">
                    @if (nomineSporche() || contattiSporchi()) {
                      <span class="non-salvato"
                        ><mat-icon aria-hidden="true">edit</mat-icon>Modifiche non salvate</span
                      >
                    }
                    <button
                      mat-flat-button
                      type="submit"
                      [disabled]="!puoSalvareNomine()"
                      data-testid="save-nomine"
                    >
                      Salva nomine
                    </button>
                  </div>
                }
              </form>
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
      margin: 0 0 6px;
      font: var(--mat-sys-headline-large);
      font-stretch: 88%;
      font-weight: 700;
      letter-spacing: -0.015em;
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

    mat-tab-group {
      --mat-tab-active-indicator-height: 3px;
      --mat-tab-label-text-weight: 600;
    }
    .form {
      max-width: 1000px;
      padding: 20px 0 8px;
    }
    fieldset {
      min-width: 0;
      margin: 0 0 16px;
      padding: 16px 20px 4px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface);
    }
    legend {
      padding: 0 8px;
      margin-left: -8px;
      font: var(--mat-sys-title-small);
      font-weight: 700;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: var(--mat-sys-primary);
    }
    .aiuto {
      margin: 0 0 12px;
      font: var(--mat-sys-body-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .griglia {
      display: grid;
      grid-template-columns: repeat(12, minmax(0, 1fr));
      gap: 0 12px;
      margin-top: 8px;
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
    .colonna {
      display: flex;
      flex-direction: column;
      gap: 12px;
      margin-top: 8px;
    }
    .esterno {
      display: flex;
      flex-direction: column;
      gap: 12px;
      padding: 16px 0;
      border-top: 1px solid var(--mat-sys-outline-variant);
    }
    .riga-ruolo {
      display: grid;
      grid-template-columns: minmax(0, 5fr) minmax(0, 7fr) auto;
      align-items: start;
      gap: 12px;
    }
    .riga-recapiti {
      display: grid;
      grid-template-columns: minmax(0, 5fr) minmax(0, 3fr) minmax(0, 4fr);
      gap: 12px;
    }
    .vuoto-inline {
      margin: 0 0 8px;
      color: var(--mat-sys-on-surface-variant);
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
      .griglia > .s3,
      .griglia > .s4 {
        grid-column: span 6;
      }
      .griglia > .s9 {
        grid-column: span 12;
      }
      .riga-recapiti {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }
    @media (max-width: 560px) {
      .griglia > * {
        grid-column: span 12 !important;
      }
      .riga-ruolo {
        grid-template-columns: minmax(0, 1fr) auto;
      }
      .riga-ruolo > :nth-child(2) {
        grid-column: 1 / -1;
        grid-row: 2;
      }
      .riga-ruolo > button {
        grid-column: 2;
        grid-row: 1;
      }
      .riga-recapiti {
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
  /** Persone tra cui scegliere il responsabile; se quello salvato non è più in elenco resta selezionabile. */
  personeResponsabile(): PersonaScelta[] {
    const id = this.dati.managerId;
    return id && !this.persone.some((p) => p.id === id)
      ? [...this.persone, { id, name: `Utente non in elenco (${id})` }]
      : this.persone;
  }
  dati = {} as DatiCantiere;
  appuntamenti: Record<string, Nomina> = {};
  persone: PersonaScelta[] = [];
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
      if (this.puoModificare('cantieri-nomine') || this.puoModificare('cantieri-dati')) {
        this.persone = await this.service.persone();
      }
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

  /** Scrive a mano il nome di una nomina: se non coincide più con l'utente scelto, torna nome libero. */
  scrivi(chiave: string, testo: string): void {
    const attuale = this.appuntamenti[chiave];
    const persona = attuale?.user_id
      ? this.persone.find((p) => p.id === attuale.user_id)
      : undefined;
    this.appuntamenti[chiave] =
      persona && persona.name === testo ? { name: testo, user_id: persona.id } : { name: testo };
  }

  /** Sceglie un utente dell'azienda per una nomina. */
  scegli(chiave: string, persona: PersonaScelta): void {
    this.appuntamenti[chiave] = { name: persona.name, user_id: persona.id };
  }

  /** Testo sotto il campo di una nomina: dice se è un utente dell'azienda o un nome scritto a mano. */
  suggerimento(chiave: string): string {
    const n = this.appuntamenti[chiave];
    if (n?.user_id) return "Utente dell'azienda";
    return n?.name ? 'Nome inserito a mano' : 'Obbligatorio: scegli un utente o scrivi un nome';
  }

  /** Utenti che corrispondono a quanto scritto nel campo. */
  proposte(chiave: string): PersonaScelta[] {
    const testo = (this.appuntamenti[chiave]?.name ?? '').trim().toLowerCase();
    return this.persone.filter((p) => !testo || p.name.toLowerCase().includes(testo)).slice(0, 20);
  }

  /** Le tre nomine dell'impresa sono obbligatorie (solo per chi può modificarle). */
  nomineMancanti(): boolean {
    return (
      this.puoModificare('cantieri-nomine') &&
      NOMINE.some((n) => !(this.appuntamenti[n.chiave]?.name ?? '').trim())
    );
  }

  puoSalvareNomine(): boolean {
    return (this.nomineSporche() || this.contattiSporchi()) && !this.nomineMancanti();
  }

  async salvaNomineEdEsterni(): Promise<void> {
    if (!this.puoSalvareNomine()) return;
    if (this.puoModificare('cantieri-nomine') && this.nomineSporche()) await this.salvaNomine();
    if (this.puoModificare('cantieri-contatti') && this.contattiSporchi())
      await this.salvaContatti();
  }

  contattiSporchi(): boolean {
    return JSON.stringify(this.contatti()) !== this.fotoContatti;
  }

  /** Ruoli del menu; un ruolo vecchio non più previsto (testo libero) resta scelto come «Altro: …». */
  ruoliPer(ruolo: string): string[] {
    return !ruolo || RUOLI_ESTERNI.includes(ruolo) ? [...RUOLI_ESTERNI] : [...RUOLI_ESTERNI, ruolo];
  }

  etichettaRuolo(ruolo: string): string {
    return ETICHETTE_RUOLI_ESTERNI[ruolo] ?? `Altro: ${ruolo}`;
  }

  aggiungiContatto(): void {
    this.contatti.update((l) => [...l, { role: RUOLI_ESTERNI[0], name: '' }]);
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
    const pulite: Record<string, Nomina> = Object.fromEntries(
      Object.entries(this.appuntamenti)
        .map(([k, v]) => [k, { ...v, name: v.name.trim() }] as const)
        .filter(([, v]) => v.name || v.user_id),
    );
    await this.service.saveNomine(c, pulite);
    // Il capocantiere scelto tra gli utenti diventa anche il responsabile del cantiere (lo fa il server).
    const capo = pulite['capocantiere']?.user_id;
    const aggiornato = { ...c, appointments: pulite, ...(capo ? { managerId: capo } : {}) };
    this.cantiere.set(aggiornato);
    if (capo) this.dati = { ...this.dati, managerId: capo };
    this.fotoDati = capo ? JSON.stringify(this.dati) : this.fotoDati;
    this.appuntamenti = { ...pulite };
    this.fotoNomine = JSON.stringify(this.appuntamenti);
    this.snack.open('Nomine salvate', 'Chiudi', { duration: 3000 });
  }

  async salvaContatti(): Promise<void> {
    const c = this.cantiere();
    if (!c) return;
    const pulite = this.contatti().filter((k) => k.name.trim());
    await this.service.saveContatti(c, pulite);
    this.cantiere.set({ ...c, contacts: pulite });
    this.contatti.set(pulite);
    this.fotoContatti = JSON.stringify(pulite);
    this.snack.open('Personale esterno salvato', 'Chiudi', { duration: 3000 });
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
    this.appuntamenti = Object.fromEntries(
      Object.entries(appointments).map(([k, v]) => [k, nominaDi(v)]),
    );
    this.contatti.set(contacts.map((k) => ({ ...k })));
    this.fotoDati = JSON.stringify(this.dati);
    this.fotoNomine = JSON.stringify(this.appuntamenti);
    this.fotoContatti = JSON.stringify(this.contatti());
  }
}
