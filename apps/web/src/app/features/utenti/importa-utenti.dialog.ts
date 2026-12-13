import { Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatTableModule } from '@angular/material/table';
import { AbilitazioniService } from '../../core/abilitazioni/abilitazioni.service';
import {
  AssociazioneRuoli,
  EsitoRiga,
  Foglio,
  MAPPATURA_VUOTA,
  Mappatura,
  RIGHE_MASSIME,
  RigaImport,
  controllaRighe,
  costruisciRighe,
  csvErrori,
  formaCella,
  leggiFile,
  mappaturaCompleta,
  riconosciColonne,
  valoriDistinti,
  valoriRuoloInviabili,
} from './importa-utenti.logica';
import {
  RuoloDisponibile,
  SuggerimentoMappatura,
  UtenteAzienda,
  UtentiService,
} from './utenti.service';

type Passo = 'file' | 'colonne' | 'anteprima' | 'esito';

const PASSI: { id: Passo; titolo: string }[] = [
  { id: 'file', titolo: 'Carica il file' },
  { id: 'colonne', titolo: 'Associa le colonne' },
  { id: 'anteprima', titolo: 'Controlla' },
  { id: 'esito', titolo: 'Esito' },
];

/** Lettera della colonna come in Excel: A, B, … Z, AA, AB. */
function lettera(i: number): string {
  let n = i;
  let s = '';
  do {
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return s;
}

/**
 * Importazione di utenti da un file Excel o CSV (voce 5.4). Il file si legge nel browser e non viene caricato:
 * al server arrivano solo gli utenti confermati, uno per volta, con lo stesso invito della pagina («Invita utente»).
 */
@Component({
  selector: 'app-importa-utenti',
  imports: [
    MatButtonModule,
    MatCheckboxModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatProgressBarModule,
    MatSelectModule,
    MatSlideToggleModule,
    MatTableModule,
  ],
  template: `
    <h2 mat-dialog-title>Importa utenti da file</h2>
    <ol class="passi" aria-label="Avanzamento">
      @for (p of passi; track p.id; let i = $index) {
        <li
          [class.attivo]="p.id === passo()"
          [class.fatto]="i < indicePasso()"
          [attr.aria-current]="p.id === passo() ? 'step' : null"
        >
          <mat-icon aria-hidden="true">{{
            i < indicePasso() ? 'check_circle' : 'radio_button_unchecked'
          }}</mat-icon>
          {{ p.titolo }}
        </li>
      }
    </ol>

    <mat-dialog-content>
      @switch (passo()) {
        @case ('file') {
          <div
            class="dropzone"
            [class.sopra]="trascinando()"
            (dragover)="$event.preventDefault(); trascinando.set(true)"
            (dragleave)="trascinando.set(false)"
            (drop)="rilascia($event)"
          >
            <mat-icon aria-hidden="true">upload_file</mat-icon>
            <p class="titolo">Trascina qui un file Excel (.xlsx) o CSV</p>
            <p class="muted">oppure sceglilo dal computer</p>
            <input
              #selettore
              type="file"
              hidden
              accept=".xlsx,.csv,text/csv"
              (change)="scelto($event)"
              data-testid="import-file"
            />
            <button
              mat-flat-button
              type="button"
              (click)="selettore.click()"
              [disabled]="leggendo()"
            >
              Scegli file
            </button>
            @if (leggendo()) {
              <mat-progress-bar mode="indeterminate" aria-label="Lettura del file" />
              <p class="muted" role="status">
                {{ suggerendo() ? "L'assistente sta leggendo il file…" : 'Leggo il file…' }}
              </p>
            }
          </div>
          @if (erroreFile()) {
            <div class="banner error" role="alert">
              <mat-icon>error</mat-icon>{{ erroreFile() }}
            </div>
          }
          <p class="muted">
            Servono almeno email, nome e cognome per ogni persona. Il file resta sul tuo computer:
            al server arrivano solo gli utenti che confermi, e ognuno riceve l'email con il link per
            scegliere la password. Al massimo {{ massimo }} righe per volta.
          </p>
        }

        @case ('colonne') {
          <p class="muted">
            File: <strong>{{ nomeFile() }}</strong>, {{ corpo().length }} righe. Indica quale
            colonna contiene ogni dato. Non sono riuscito a riconoscere tutte le colonne da solo:
            completa l'associazione qui sotto.
          </p>
          <div class="griglia">
            @if (fogli().length > 1) {
              <mat-form-field>
                <mat-label>Foglio</mat-label>
                <mat-select [value]="indiceFoglio()" (selectionChange)="cambiaFoglio($event.value)">
                  @for (f of fogli(); track $index) {
                    <mat-option [value]="$index">{{ f.nome }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>
            }
            <mat-slide-toggle [checked]="primaRigaTitoli()" (change)="cambiaTitoli($event.checked)">
              La prima riga contiene i titoli delle colonne
            </mat-slide-toggle>
          </div>

          @if (assistenteDisponibile()) {
            <div class="assistente">
              <button
                mat-stroked-button
                type="button"
                (click)="suggerisci()"
                [disabled]="suggerendo()"
                data-testid="suggerisci"
              >
                <mat-icon>auto_awesome</mat-icon
                >{{
                  suggerimentoApplicato()
                    ? "Chiedi di nuovo all'assistente"
                    : "Suggerisci con l'assistente"
                }}
              </button>
              <span class="muted">
                Parte da solo quando carichi il file. All'assistente vanno solo i titoli delle
                colonne e la forma di tre righe (nomi, email e numeri diventano «Xxxxx»,
                «xxxx@xxxx.xx», «999»), mai i dati veri. Se la colonna del ruolo ha mansioni
                ripetute, vanno anche quelle. Controlla sempre il risultato.
              </span>
            </div>
            @if (suggerendo()) {
              <mat-progress-bar
                mode="indeterminate"
                aria-label="L'assistente sta leggendo il file"
              />
            }
            @if (esitoAssistente()) {
              <div class="banner error" role="alert">
                <mat-icon>error</mat-icon>{{ esitoAssistente() }}
              </div>
            }
            @if (suggerimentoApplicato()) {
              <div class="banner info" role="status">
                <mat-icon>auto_awesome</mat-icon>Associazione proposta dall'assistente: controlla le
                colonne e correggi dove serve.
              </div>
            }
          }

          <div class="griglia">
            <mat-form-field>
              <mat-label>Email</mat-label>
              <mat-select
                required
                [value]="mappatura().email"
                (selectionChange)="imposta('email', $event.value)"
                data-testid="col-email"
              >
                <mat-option [value]="null">Nessuna colonna</mat-option>
                @for (c of colonne(); track c.i) {
                  <mat-option [value]="c.i">{{ c.etichetta }}</mat-option>
                }
              </mat-select>
              <mat-hint>{{ esempio(mappatura().email) }}</mat-hint>
            </mat-form-field>
          </div>

          <mat-slide-toggle
            [checked]="mappatura().nomeCompleto !== null"
            (change)="nomeInUnaColonna($event.checked)"
            data-testid="nome-unico"
          >
            Nome e cognome sono nella stessa colonna
          </mat-slide-toggle>
          <div class="griglia">
            @if (mappatura().nomeCompleto !== null) {
              <mat-form-field>
                <mat-label>Nome e cognome</mat-label>
                <mat-select
                  required
                  [value]="mappatura().nomeCompleto"
                  (selectionChange)="imposta('nomeCompleto', $event.value)"
                >
                  @for (c of colonne(); track c.i) {
                    <mat-option [value]="c.i">{{ c.etichetta }}</mat-option>
                  }
                </mat-select>
                <mat-hint>{{ esempio(mappatura().nomeCompleto) }}</mat-hint>
              </mat-form-field>
              <mat-form-field>
                <mat-label>Ordine</mat-label>
                <mat-select
                  [value]="mappatura().cognomePrima"
                  (selectionChange)="imposta('cognomePrima', $event.value)"
                >
                  <mat-option [value]="true">Cognome e poi nome (Rossi Mario)</mat-option>
                  <mat-option [value]="false">Nome e poi cognome (Mario Rossi)</mat-option>
                </mat-select>
                <mat-hint>I nomi o cognomi doppi si correggono nel passo dopo.</mat-hint>
              </mat-form-field>
            } @else {
              <mat-form-field>
                <mat-label>Nome</mat-label>
                <mat-select
                  required
                  [value]="mappatura().nome"
                  (selectionChange)="imposta('nome', $event.value)"
                  data-testid="col-nome"
                >
                  <mat-option [value]="null">Nessuna colonna</mat-option>
                  @for (c of colonne(); track c.i) {
                    <mat-option [value]="c.i">{{ c.etichetta }}</mat-option>
                  }
                </mat-select>
                <mat-hint>{{ esempio(mappatura().nome) }}</mat-hint>
              </mat-form-field>
              <mat-form-field>
                <mat-label>Cognome</mat-label>
                <mat-select
                  required
                  [value]="mappatura().cognome"
                  (selectionChange)="imposta('cognome', $event.value)"
                  data-testid="col-cognome"
                >
                  <mat-option [value]="null">Nessuna colonna</mat-option>
                  @for (c of colonne(); track c.i) {
                    <mat-option [value]="c.i">{{ c.etichetta }}</mat-option>
                  }
                </mat-select>
                <mat-hint>{{ esempio(mappatura().cognome) }}</mat-hint>
              </mat-form-field>
            }
          </div>

          <div class="griglia">
            <mat-form-field>
              <mat-label>Colonna del ruolo</mat-label>
              <mat-select
                [value]="mappatura().ruolo"
                (selectionChange)="cambiaColonnaRuolo($event.value)"
                data-testid="col-ruolo"
              >
                <mat-option [value]="null">Il file non ha il ruolo</mat-option>
                @for (c of colonne(); track c.i) {
                  <mat-option [value]="c.i">{{ c.etichetta }}</mat-option>
                }
              </mat-select>
            </mat-form-field>
          </div>

          @if (valoriRuolo().length > 0) {
            <h3>Ruoli nel file</h3>
            <div class="griglia ruoli">
              @for (v of valoriRuolo(); track v) {
                <mat-form-field>
                  <mat-label>«{{ v }}» diventa</mat-label>
                  <mat-select
                    [value]="associazione()[v] ?? null"
                    (selectionChange)="associaValore(v, $event.value)"
                  >
                    <mat-option [value]="null">Lo scelgo nel passo dopo</mat-option>
                    @for (r of data.roles; track r.code) {
                      <mat-option [value]="r.code">{{ r.label }}</mat-option>
                    }
                  </mat-select>
                </mat-form-field>
              }
            </div>
          }
          @if (corpo().length > massimo) {
            <div class="banner error" role="alert">
              <mat-icon>error</mat-icon>Il file ha {{ corpo().length }} righe: il massimo è
              {{ massimo }} per volta. Dividilo in più file.
            </div>
          }
        }

        @case ('anteprima') {
          <div class="riepilogo" role="status">
            <span
              ><strong>{{ pronte() }}</strong> pronte</span
            >
            @if (conProblemi() > 0) {
              <span class="problema"
                ><strong>{{ conProblemi() }}</strong> da correggere (non verranno create)</span
              >
            }
            @if (scartate() > 0) {
              <span
                ><strong>{{ scartate() }}</strong> scartate</span
              >
            }
            <span class="muted">{{ postiTesto() }}</span>
          </div>
          @if (pronte() > posti()) {
            <div class="banner error" role="alert">
              <mat-icon>error</mat-icon>Il piano permette ancora {{ posti() }} utenti: scarta almeno
              {{ pronte() - posti() }} righe oppure chiedi un piano più ampio.
            </div>
          }
          @if (senzaRuolo() > 0) {
            <mat-form-field class="assegna-ruolo">
              <mat-label>Assegna un ruolo alle {{ senzaRuolo() }} righe senza ruolo</mat-label>
              <mat-select
                (selectionChange)="assegnaASenzaRuolo($event.value)"
                data-testid="assegna-ruolo"
              >
                @for (ruolo of data.roles; track ruolo.code) {
                  <mat-option [value]="ruolo.code">{{ ruolo.label }}</mat-option>
                }
              </mat-select>
              <mat-hint>Poi puoi cambiarlo riga per riga.</mat-hint>
            </mat-form-field>
          }
          <div class="tabella">
            <table mat-table [dataSource]="righe()">
              <ng-container matColumnDef="includi">
                <th mat-header-cell *matHeaderCellDef>Importa</th>
                <td mat-cell *matCellDef="let r">
                  <mat-checkbox
                    [checked]="r.includi"
                    (change)="includi(r, $event.checked)"
                    [attr.aria-label]="'Importa la riga ' + r.n"
                  />
                </td>
              </ng-container>
              <ng-container matColumnDef="n">
                <th mat-header-cell *matHeaderCellDef>Riga</th>
                <td mat-cell *matCellDef="let r" class="num">{{ r.n }}</td>
              </ng-container>
              <ng-container matColumnDef="nome">
                <th mat-header-cell *matHeaderCellDef>Nome</th>
                <td mat-cell *matCellDef="let r">
                  <input
                    class="cella"
                    [value]="r.nome"
                    (input)="modifica(r, 'nome', $event)"
                    [disabled]="!r.includi"
                    [attr.aria-label]="'Nome, riga ' + r.n"
                  />
                </td>
              </ng-container>
              <ng-container matColumnDef="cognome">
                <th mat-header-cell *matHeaderCellDef>Cognome</th>
                <td mat-cell *matCellDef="let r">
                  <input
                    class="cella"
                    [value]="r.cognome"
                    (input)="modifica(r, 'cognome', $event)"
                    [disabled]="!r.includi"
                    [attr.aria-label]="'Cognome, riga ' + r.n"
                  />
                </td>
              </ng-container>
              <ng-container matColumnDef="email">
                <th mat-header-cell *matHeaderCellDef>Email</th>
                <td mat-cell *matCellDef="let r">
                  <input
                    class="cella"
                    type="email"
                    spellcheck="false"
                    [value]="r.email"
                    (input)="modifica(r, 'email', $event)"
                    [disabled]="!r.includi"
                    [attr.aria-label]="'Email, riga ' + r.n"
                  />
                </td>
              </ng-container>
              <ng-container matColumnDef="ruolo">
                <th mat-header-cell *matHeaderCellDef>Ruolo</th>
                <td mat-cell *matCellDef="let r">
                  <mat-select
                    class="cella-ruolo"
                    placeholder="Scegli il ruolo"
                    [value]="r.ruolo"
                    (selectionChange)="cambiaRuolo(r, $event.value)"
                    [disabled]="!r.includi"
                    [attr.aria-label]="'Ruolo, riga ' + r.n"
                  >
                    @for (ruolo of data.roles; track ruolo.code) {
                      <mat-option [value]="ruolo.code">{{ ruolo.label }}</mat-option>
                    }
                  </mat-select>
                </td>
              </ng-container>
              <ng-container matColumnDef="controllo">
                <th mat-header-cell *matHeaderCellDef>Controllo</th>
                <td mat-cell *matCellDef="let r; let i = index">
                  @if (!r.includi) {
                    <span class="stato muted"
                      ><mat-icon aria-hidden="true">block</mat-icon>Scartata</span
                    >
                  } @else if (problemi()[i].length === 0) {
                    <span class="stato ok"
                      ><mat-icon aria-hidden="true">check_circle</mat-icon>Pronta</span
                    >
                  } @else {
                    <span class="stato ko"
                      ><mat-icon aria-hidden="true">error</mat-icon
                      >{{ problemi()[i].join('; ') }}</span
                    >
                  }
                </td>
              </ng-container>
              <tr mat-header-row *matHeaderRowDef="colonneTabella; sticky: true"></tr>
              <tr
                mat-row
                *matRowDef="let row; columns: colonneTabella; let i = index"
                [class.riga-errore]="row.includi && problemi()[i].length > 0"
              ></tr>
            </table>
          </div>
        }

        @case ('esito') {
          @if (inCorso()) {
            <p role="status">Creo gli utenti: {{ esiti().length }} di {{ totaleDaCreare() }}…</p>
            <mat-progress-bar
              mode="determinate"
              [value]="(esiti().length / totaleDaCreare()) * 100"
              aria-label="Avanzamento"
            />
          } @else {
            <div class="riepilogo" role="status">
              <span
                ><strong>{{ creati() }}</strong> utenti creati</span
              >
              @if (senzaInvito() > 0) {
                <span class="problema"
                  ><strong>{{ senzaInvito() }}</strong> senza email di invito: reinviala
                  dall'elenco</span
                >
              }
              @if (falliti() > 0) {
                <span class="problema"
                  ><strong>{{ falliti() }}</strong> non creati</span
                >
              }
            </div>
          }
          @if (esiti().length > 0) {
            <div class="tabella">
              <table mat-table [dataSource]="esiti()">
                <ng-container matColumnDef="persona">
                  <th mat-header-cell *matHeaderCellDef>Persona</th>
                  <td mat-cell *matCellDef="let e">
                    {{ e.riga.nome }} {{ e.riga.cognome
                    }}<span class="muted"> · {{ e.riga.email }}</span>
                  </td>
                </ng-container>
                <ng-container matColumnDef="stato">
                  <th mat-header-cell *matHeaderCellDef>Esito</th>
                  <td mat-cell *matCellDef="let e">
                    @switch (e.stato) {
                      @case ('creato') {
                        <span class="stato ok"
                          ><mat-icon aria-hidden="true">check_circle</mat-icon>Creato, invito
                          inviato</span
                        >
                      }
                      @case ('senzaInvito') {
                        <span class="stato ko"
                          ><mat-icon aria-hidden="true">warning</mat-icon>Creato, invito non
                          inviato: {{ e.messaggio }}</span
                        >
                      }
                      @default {
                        <span class="stato ko"
                          ><mat-icon aria-hidden="true">error</mat-icon>{{ e.messaggio }}</span
                        >
                      }
                    }
                  </td>
                </ng-container>
                <tr mat-header-row *matHeaderRowDef="colonneEsito; sticky: true"></tr>
                <tr mat-row *matRowDef="let row; columns: colonneEsito"></tr>
              </table>
            </div>
          }
        }
      }
    </mat-dialog-content>

    <mat-dialog-actions align="end">
      @switch (passo()) {
        @case ('file') {
          <button mat-button mat-dialog-close>Annulla</button>
        }
        @case ('colonne') {
          <button mat-button type="button" (click)="passo.set('file')">Indietro</button>
          <button
            mat-flat-button
            type="button"
            (click)="aAnteprima()"
            [disabled]="!puoProseguire()"
            data-testid="import-avanti"
          >
            Controlla le righe
          </button>
        }
        @case ('anteprima') {
          <button
            mat-button
            type="button"
            (click)="passo.set('colonne')"
            data-testid="cambia-colonne"
          >
            Cambia le colonne
          </button>
          <button
            mat-flat-button
            type="button"
            (click)="crea()"
            [disabled]="pronte() === 0 || pronte() > posti()"
            data-testid="import-crea"
          >
            Crea {{ pronte() }} {{ pronte() === 1 ? 'utente' : 'utenti' }}
          </button>
        }
        @case ('esito') {
          @if (!inCorso()) {
            @if (falliti() > 0) {
              <button mat-button type="button" (click)="scaricaErrori()">
                Scarica le righe non importate
              </button>
            }
            <button mat-flat-button type="button" (click)="chiudi()">Chiudi</button>
          }
        }
      }
    </mat-dialog-actions>
  `,
  styles: `
    :host {
      display: block;
    }
    .passi {
      display: flex;
      flex-wrap: wrap;
      gap: 8px 24px;
      margin: 0;
      padding: 0 24px 8px;
      list-style: none;
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-label-large);
    }
    .passi li {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .passi mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
    .passi .attivo {
      color: var(--mat-sys-primary);
      font-weight: 600;
    }
    .passi .fatto {
      color: var(--mat-sys-on-surface);
    }
    mat-dialog-content {
      min-width: min(960px, 86vw);
    }
    h3 {
      margin: 16px 0 4px;
      font: var(--mat-sys-title-small);
    }
    .muted {
      color: var(--mat-sys-on-surface-variant);
    }
    .dropzone {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 4px;
      padding: 32px 16px;
      border: 2px dashed var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
      text-align: center;
    }
    .dropzone.sopra {
      border-color: var(--mat-sys-primary);
      background: color-mix(in srgb, var(--mat-sys-primary) 8%, transparent);
    }
    .dropzone mat-icon {
      font-size: 40px;
      width: 40px;
      height: 40px;
      color: var(--mat-sys-primary);
    }
    .dropzone p {
      margin: 0;
    }
    .dropzone .titolo {
      font: var(--mat-sys-title-medium);
    }
    .dropzone button {
      margin-top: 12px;
    }
    .dropzone mat-progress-bar {
      margin-top: 12px;
      max-width: 240px;
    }
    .griglia {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
      gap: 4px 16px;
      align-items: start;
      margin: 8px 0;
    }
    .griglia.ruoli {
      grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
    }
    .assegna-ruolo {
      width: min(420px, 100%);
      margin-bottom: 8px;
    }
    .cella-ruolo {
      min-width: 150px;
    }
    .riepilogo {
      display: flex;
      flex-wrap: wrap;
      gap: 4px 24px;
      margin-bottom: 12px;
      font: var(--mat-sys-body-large);
    }
    .riepilogo .problema {
      color: var(--mat-sys-error);
    }
    .tabella {
      max-height: 50vh;
      overflow: auto;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-medium);
    }
    .tabella table {
      width: 100%;
    }
    .num {
      font-variant-numeric: tabular-nums;
      color: var(--mat-sys-on-surface-variant);
    }
    .cella {
      width: 100%;
      min-width: 110px;
      padding: 6px 8px;
      border: 1px solid transparent;
      border-radius: var(--mat-sys-corner-extra-small);
      background: transparent;
      color: var(--mat-sys-on-surface);
      font: inherit;
    }
    .cella:hover:not(:disabled) {
      border-color: var(--mat-sys-outline-variant);
    }
    .cella:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 0;
      border-color: transparent;
    }
    .cella:disabled {
      color: var(--mat-sys-on-surface-variant);
      text-decoration: line-through;
    }
    .stato {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .stato mat-icon {
      flex: none;
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
    .stato.ok {
      color: var(--mat-sys-primary);
    }
    .stato.ko {
      color: var(--mat-sys-error);
    }
    tr.riga-errore td {
      background: color-mix(in srgb, var(--mat-sys-error-container) 35%, transparent);
    }
    .banner {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 8px 0;
      padding: 8px 12px;
      border-radius: var(--mat-sys-corner-small);
    }
    .assistente {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 16px;
      margin: 8px 0;
    }
    .banner.info {
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .banner.error {
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
  `,
})
export class ImportaUtentiDialog {
  readonly data = inject<{ roles: RuoloDisponibile[]; users: UtenteAzienda[] }>(MAT_DIALOG_DATA);
  private readonly service = inject(UtentiService);
  private readonly abilitazioni = inject(AbilitazioniService);
  readonly assistenteDisponibile = computed(() => this.abilitazioni.hasFeature('aiAssistant'));
  private readonly ref = inject(MatDialogRef<ImportaUtentiDialog, boolean>);

  readonly passi = PASSI;
  readonly massimo = RIGHE_MASSIME;
  readonly colonneTabella = ['includi', 'n', 'nome', 'cognome', 'email', 'ruolo', 'controllo'];
  readonly colonneEsito = ['persona', 'stato'];

  readonly passo = signal<Passo>('file');
  readonly indicePasso = computed(() => PASSI.findIndex((p) => p.id === this.passo()));

  // passo 1: file
  readonly trascinando = signal(false);
  readonly leggendo = signal(false);
  readonly erroreFile = signal<string | null>(null);
  readonly nomeFile = signal('');
  readonly fogli = signal<Foglio[]>([]);
  readonly indiceFoglio = signal(0);
  readonly primaRigaTitoli = signal(true);

  // passo 2: colonne
  readonly mappatura = signal<Mappatura>(MAPPATURA_VUOTA);
  readonly associazione = signal<AssociazioneRuoli>({});

  private readonly tutteLeRighe = computed(() => this.fogli()[this.indiceFoglio()]?.dati ?? []);
  readonly corpo = computed(() =>
    this.primaRigaTitoli() ? this.tutteLeRighe().slice(1) : this.tutteLeRighe(),
  );
  readonly colonne = computed(() => {
    const titoli = this.primaRigaTitoli() ? (this.tutteLeRighe()[0] ?? []) : [];
    const larghezza = this.tutteLeRighe()[0]?.length ?? 0;
    return Array.from({ length: larghezza }, (_, i) => ({
      i,
      titolo: titoli[i] || `Colonna ${lettera(i)}`,
      etichetta: titoli[i] ? `${titoli[i]} (colonna ${lettera(i)})` : `Colonna ${lettera(i)}`,
    }));
  });
  readonly valoriRuolo = computed(() => {
    const c = this.mappatura().ruolo;
    return c === null ? [] : valoriDistinti(this.corpo(), c).slice(0, 60);
  });
  readonly puoProseguire = computed(
    () =>
      mappaturaCompleta(this.mappatura()) &&
      this.corpo().length > 0 &&
      this.corpo().length <= RIGHE_MASSIME,
  );

  readonly suggerendo = signal(false);
  readonly esitoAssistente = signal<string | null>(null);
  readonly suggerimentoApplicato = signal(false);

  // passo 3: anteprima. Le righe sono oggetti stabili modificati sul posto (le celle restano a fuoco mentre si scrive);
  // `modifiche` fa ricalcolare i controlli.
  readonly righe = signal<RigaImport[]>([]);
  private readonly modifiche = signal(0);
  readonly problemi = computed(() => {
    this.modifiche();
    return controllaRighe(this.righe(), { esistenti: this.data.users, ruoli: this.data.roles });
  });
  readonly pronte = computed(
    () => this.righe().filter((r, i) => r.includi && this.problemi()[i].length === 0).length,
  );
  readonly conProblemi = computed(
    () => this.righe().filter((r, i) => r.includi && this.problemi()[i].length > 0).length,
  );
  readonly scartate = computed(() => {
    this.modifiche();
    return this.righe().filter((r) => !r.includi).length;
  });
  readonly posti = computed(() => {
    const massimo = this.abilitazioni.entitlements()?.maxUsers;
    return massimo === undefined
      ? Number.POSITIVE_INFINITY
      : Math.max(0, massimo - this.data.users.length);
  });
  readonly postiTesto = computed(() =>
    Number.isFinite(this.posti()) ? `Posti rimasti nel piano: ${this.posti()}` : '',
  );

  // passo 4: esito
  readonly esiti = signal<EsitoRiga[]>([]);
  readonly inCorso = signal(false);
  readonly totaleDaCreare = signal(0);
  readonly creati = computed(() => this.esiti().filter((e) => e.stato !== 'errore').length);
  readonly senzaInvito = computed(
    () => this.esiti().filter((e) => e.stato === 'senzaInvito').length,
  );
  readonly falliti = computed(() => this.esiti().filter((e) => e.stato === 'errore').length);

  // ------------------------------------------------------------ passo 1

  rilascia(evento: DragEvent): void {
    evento.preventDefault();
    this.trascinando.set(false);
    const file = evento.dataTransfer?.files?.[0];
    if (file) {
      void this.carica(file);
    }
  }

  scelto(evento: Event): void {
    const input = evento.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (file) {
      void this.carica(file);
    }
  }

  private async carica(file: File): Promise<void> {
    this.erroreFile.set(null);
    if (!/\.(xlsx|csv)$/i.test(file.name)) {
      this.erroreFile.set(
        'Formato non supportato: salva il file come Excel (.xlsx) o CSV e riprova.',
      );
      return;
    }
    this.leggendo.set(true);
    try {
      const fogli = (await leggiFile(file)).filter((f) => f.dati.length > 0);
      if (fogli.length === 0) {
        this.erroreFile.set('Il file è vuoto: non ho trovato nessuna riga.');
        return;
      }
      this.nomeFile.set(file.name);
      this.fogli.set(fogli);
      this.indiceFoglio.set(0);
      this.primaRigaTitoli.set(true);
      // Le colonne si riconoscono da sole (assistente, se nel piano, altrimenti dai dati): se il riconoscimento
      // è completo si va dritti all'anteprima, altrimenti si associa a mano.
      await this.ripartiDaiTitoli();
      if (mappaturaCompleta(this.mappatura()) && this.corpo().length <= RIGHE_MASSIME) {
        this.aAnteprima();
      } else {
        this.passo.set('colonne');
      }
    } catch {
      this.erroreFile.set(
        'Non riesco a leggere il file: controlla che sia un Excel (.xlsx) o un CSV valido e non protetto da password.',
      );
    } finally {
      this.leggendo.set(false);
    }
  }

  // ------------------------------------------------------------ passo 2

  /** Riparte da zero (nuovo file, altro foglio o titoli diversi): l'associazione la propone l'assistente, se c'è. */
  private async ripartiDaiTitoli(): Promise<void> {
    this.mappatura.set(MAPPATURA_VUOTA);
    this.associazione.set({});
    this.esitoAssistente.set(null);
    this.suggerimentoApplicato.set(false);
    if (this.assistenteDisponibile()) {
      await this.suggerisci();
    }
    if (!mappaturaCompleta(this.mappatura())) {
      this.riconosciInLocale();
    }
  }

  /** Senza assistente (o se non risponde) le colonne si riconoscono dai titoli e dalla forma dei dati, nel browser. */
  private riconosciInLocale(): void {
    const titoli = this.primaRigaTitoli() ? (this.tutteLeRighe()[0] ?? []) : null;
    const r = riconosciColonne(this.corpo(), titoli, this.data.roles);
    this.mappatura.set(r.mappatura);
    this.associazione.set(r.associazione);
    if (mappaturaCompleta(r.mappatura)) {
      this.esitoAssistente.set(null);
    }
  }

  cambiaFoglio(indice: number): void {
    this.indiceFoglio.set(indice);
    void this.ripartiDaiTitoli();
  }

  cambiaTitoli(valore: boolean): void {
    this.primaRigaTitoli.set(valore);
    void this.ripartiDaiTitoli();
  }

  imposta<K extends keyof Mappatura>(campo: K, valore: Mappatura[K]): void {
    this.mappatura.update((m) => ({ ...m, [campo]: valore }));
  }

  nomeInUnaColonna(attivo: boolean): void {
    this.mappatura.update((m) => ({
      ...m,
      nomeCompleto: attivo ? (m.nome ?? m.cognome ?? 0) : null,
      nome: attivo ? null : m.nome,
      cognome: attivo ? null : m.cognome,
    }));
  }

  cambiaColonnaRuolo(colonna: number | null): void {
    this.imposta('ruolo', colonna);
    this.associazione.set({});
  }

  associaValore(valore: string, codice: string | null): void {
    this.associazione.update((a) => {
      const nuova = { ...a };
      if (codice === null) {
        delete nuova[valore];
      } else {
        nuova[valore] = codice;
      }
      return nuova;
    });
  }

  /** Primo valore non vuoto della colonna, per riconoscerla a colpo d'occhio. */
  esempio(colonna: number | null): string {
    if (colonna === null) {
      return '';
    }
    const valore = this.corpo().find((r) => (r[colonna] ?? '') !== '')?.[colonna];
    return valore ? `Esempio: ${valore}` : '';
  }

  /**
   * «Suggerisci con l'assistente»: titoli, tre righe di esempio e i valori della colonna del ruolo. La colonna del ruolo
   * si sa solo dopo la prima risposta, quindi i valori si mandano con una seconda richiesta; il risultato riempie gli
   * stessi menu e l'utente lo corregge. Se l'assistente non risponde, le colonne si associano a mano.
   */
  async suggerisci(): Promise<void> {
    if (this.suggerendo()) {
      return;
    }
    this.suggerendo.set(true);
    this.esitoAssistente.set(null);
    this.suggerimentoApplicato.set(false);
    const taglia = (t: string) => t.slice(0, 100);
    const headers = this.colonne().map((c) => taglia(c.titolo));
    // Gli esempi lasciano il browser già ridotti alla forma: i dati veri non arrivano nemmeno al nostro server.
    const sample = this.corpo()
      .slice(0, 3)
      .map((r) => r.map(formaCella));
    const valoriDi = (colonna: number | null) =>
      colonna === null
        ? []
        : valoriRuoloInviabili(valoriDistinti(this.corpo(), colonna), this.corpo().length);
    try {
      let inviati = valoriDi(this.mappatura().ruolo);
      let suggerimento = await this.service.suggestMapping({
        headers,
        sample,
        roleValues: inviati,
      });
      if (suggerimento.role !== null && inviati.length === 0) {
        inviati = valoriDi(suggerimento.role);
        if (inviati.length > 0) {
          suggerimento = await this.service.suggestMapping({
            headers,
            sample,
            roleValues: inviati,
          });
        }
      }
      this.applicaSuggerimento(suggerimento);
      this.suggerimentoApplicato.set(true);
    } catch (e) {
      this.esitoAssistente.set(`${(e as Error).message}. Associa le colonne a mano.`);
    } finally {
      this.suggerendo.set(false);
    }
  }

  private applicaSuggerimento(s: SuggerimentoMappatura): void {
    this.mappatura.set({
      email: s.email,
      nome: s.firstName,
      cognome: s.lastName,
      nomeCompleto: s.fullName,
      cognomePrima: s.surnameFirst,
      ruolo: s.role,
    });
    this.associazione.set({ ...s.roles });
  }

  aAnteprima(): void {
    this.righe.set(costruisciRighe(this.corpo(), this.mappatura(), this.associazione()));
    this.modifiche.update((n) => n + 1);
    this.passo.set('anteprima');
  }

  // ------------------------------------------------------------ passo 3

  modifica(riga: RigaImport, campo: 'nome' | 'cognome' | 'email', evento: Event): void {
    riga[campo] = (evento.target as HTMLInputElement).value;
    this.modifiche.update((n) => n + 1);
  }

  includi(riga: RigaImport, valore: boolean): void {
    riga.includi = valore;
    this.modifiche.update((n) => n + 1);
  }

  cambiaRuolo(riga: RigaImport, codice: string): void {
    riga.ruolo = codice;
    this.modifiche.update((n) => n + 1);
  }

  /** Righe ancora da importare che non hanno un ruolo (il file non l'aveva o l'assistente non l'ha associato). */
  readonly senzaRuolo = computed(() => {
    this.modifiche();
    return this.righe().filter((r) => r.includi && r.ruolo === null).length;
  });

  assegnaASenzaRuolo(codice: string): void {
    for (const r of this.righe()) {
      if (r.includi && r.ruolo === null) {
        r.ruolo = codice;
      }
    }
    this.modifiche.update((n) => n + 1);
  }

  // ------------------------------------------------------------ passo 4

  async crea(): Promise<void> {
    const problemi = this.problemi();
    const daCreare = this.righe().filter((r, i) => r.includi && problemi[i].length === 0);
    this.totaleDaCreare.set(daCreare.length);
    this.esiti.set([]);
    this.inCorso.set(true);
    this.ref.disableClose = true;
    this.passo.set('esito');
    for (const riga of daCreare) {
      let esito: EsitoRiga;
      try {
        const r = await this.service.invite({
          email: riga.email.trim(),
          firstName: riga.nome.trim(),
          lastName: riga.cognome.trim(),
          roles: [riga.ruolo as string],
        });
        esito = { riga, stato: r.invitoInviato ? 'creato' : 'senzaInvito', messaggio: r.errore };
      } catch (e) {
        esito = { riga, stato: 'errore', messaggio: (e as Error).message };
      }
      this.esiti.update((lista) => [...lista, esito]);
    }
    this.inCorso.set(false);
    this.ref.disableClose = false;
  }

  scaricaErrori(): void {
    const blob = new Blob([csvErrori(this.esiti())], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'utenti-non-importati.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  chiudi(): void {
    this.ref.close(this.creati() > 0);
  }
}
