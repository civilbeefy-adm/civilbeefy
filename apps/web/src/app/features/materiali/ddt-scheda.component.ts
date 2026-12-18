import {
  Component,
  OnDestroy,
  OnInit,
  booleanAttribute,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { AvvisiService } from '../../shared/avvisi';
import { MatTooltipModule } from '@angular/material/tooltip';
import {
  AllegatiService,
  AllegatoNonAmmessoError,
  AllegatoVista,
  TIPI_AMMESSI,
} from '../../core/allegati/allegati.service';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { CampoDataComponent } from '../../shared/campo-data.component';
import { openConfirm } from '../../shared/dialogo-conferma';
import { Cantiere } from '../cantieri/cantieri.service';
import {
  Ddt,
  DdtService,
  ENTITA_FOTO,
  ETICHETTE_STATO_DDT,
  Materiale,
  RigaDdt,
  UNITA,
  VoceWbs,
  abbinaMateriale,
  bloccoConferma,
  duplica,
  nuovaRiga,
  ripartizione,
  togliRiga,
  unisciLettura,
  valutaQuantita,
  wbsEffettiva,
} from './materiali.service';

const FORMATO_ORA = new Intl.DateTimeFormat('it-IT', {
  day: 'numeric',
  month: 'long',
  hour: '2-digit',
  minute: '2-digit',
});

/** Cosa serve alla scheda: il DDT da aprire (`id` nullo = nuovo, sul cantiere indicato) e gli elenchi già caricati. */
export interface DatiSchedaDdt {
  id: string | null;
  cantiere?: string | null;
  cantieri: Cantiere[];
  materiali: Materiale[];
}

/** Cosa è successo nella scheda: la pagina ricarica l'elenco (e, se scartato, chiude il pannello). */
export interface EsitoSchedaDdt {
  azione: 'salvato' | 'scartato';
  ddt: Ddt;
}

/** Firma dei campi modificabili: se cambia rispetto all'ultima lettura o salvataggio, ci sono modifiche da salvare. */
function firma(d: Ddt): string {
  return JSON.stringify([d.siteId, d.supplierName, d.number, d.noteDate, d.wbsTaskId, d.lines]);
}

/**
 * Scheda del DDT (voce 1.14a), la stessa per il caricamento senza foto, il controllo e la modifica: foto a sinistra
 * (in alto sul telefono e nel pannello), dati e righe a destra. Le righe hanno la voce WBS, «Duplica» per ripartire
 * la quantità con la differenza suggerita, e le quantità si possono scrivere come operazioni (12*3+4). In sola
 * lettura per chi ha caricato il DDT ma non gestisce i DDT («Apri»).
 *
 * Dalla voce 4.6c è un componente (ADR 0068): vive nel pannello laterale dei DDT (`pannello`, rotta
 * `/materiali/ddt/:id`), nella finestra di «DDT senza foto» e nella pagina dei DDT caricati da me. Legge da sé il DDT,
 * le foto e le voci WBS (servono solo qui) e salva dalla outbox con `DdtService`; alla pagina dice cosa è successo
 * (`esito`) e se ci sono modifiche non salvate (`inModifica()`).
 */
@Component({
  selector: 'app-ddt-scheda',
  host: { '[class.pannello]': 'pannello()' },
  imports: [
    FormsModule,
    MatAutocompleteModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressBarModule,
    MatSelectModule,
    MatTooltipModule,
    CampoDataComponent,
  ],
  template: `
    <header class="testata">
      <ng-content select="[indietro]" />
      <div class="intestazione">
        @if (pannello()) {
          <h2 class="titolo" tabindex="-1">{{ titolo() }}</h2>
        } @else {
          <h1 class="titolo" tabindex="-1">{{ titolo() }}</h1>
        }
        @if (ddt(); as d) {
          <span class="stato" [class.confermato]="d.status === 'confirmed'">
            <mat-icon aria-hidden="true">{{
              d.status === 'confirmed' ? 'check_circle' : 'hourglass_top'
            }}</mat-icon>
            {{ etichettaStato() }}
          </span>
        }
      </div>
      @if (pannello()) {
        <button
          mat-icon-button
          class="chiudi"
          type="button"
          (click)="chiudi.emit()"
          aria-label="Chiudi il dettaglio (Esc)"
          matTooltip="Chiudi (Esc)"
        >
          <mat-icon>close</mat-icon>
        </button>
      }
    </header>
    <div class="corpo">
      @if (caricamento()) {
        <div class="scheletro" aria-busy="true" aria-label="Caricamento del DDT"></div>
      } @else if (!ddt()) {
        <section class="vuoto">
          <mat-icon aria-hidden="true">search_off</mat-icon>
          <h2>DDT non trovato</h2>
          <p>Potrebbe essere stato scartato, oppure non è ancora arrivato su questo dispositivo.</p>
        </section>
      } @else {
        @let d = ddt()!;
        <div class="griglia">
          <section class="foto" aria-labelledby="t-foto">
            <h2 id="t-foto" [attr.aria-level]="livello()">Foto del DDT</h2>
            @if (fotoAttiva(); as f) {
              @if (f.url) {
                <button
                  type="button"
                  class="immagine"
                  (click)="ingrandisci()"
                  aria-label="Ingrandisci la foto del DDT"
                >
                  <img [src]="f.url" [alt]="'Foto del DDT, ' + f.nome" />
                  <span class="zoom"
                    ><mat-icon aria-hidden="true">zoom_in</mat-icon>Ingrandisci</span
                  >
                </button>
              } @else {
                <button mat-stroked-button type="button" class="apri-pdf" (click)="ingrandisci()">
                  <mat-icon>picture_as_pdf</mat-icon>Apri {{ f.nome }}
                </button>
              }
            } @else if (fotoInCaricamento()) {
              <div class="segnaposto" aria-busy="true">Caricamento della foto…</div>
            } @else {
              <div class="segnaposto">
                <mat-icon aria-hidden="true">no_photography</mat-icon>
                <span>{{
                  allegati.offline() ? 'Foto non disponibile senza rete' : 'DDT senza foto'
                }}</span>
              </div>
            }
            @if (fotoElenco().length > 1) {
              <div class="miniature" role="tablist" aria-label="Pagine">
                @for (a of fotoElenco(); track a.id; let i = $index) {
                  <button
                    mat-stroked-button
                    type="button"
                    role="tab"
                    [attr.aria-selected]="a.id === fotoId()"
                    [class.attiva]="a.id === fotoId()"
                    (click)="mostra(a)"
                  >
                    Pagina {{ i + 1 }}
                  </button>
                }
              </div>
            }
            @if (!solaLettura()) {
              <input
                #altra
                hidden
                type="file"
                multiple
                [accept]="accetta"
                (change)="aggiungiFoto($event)"
              />
              <button mat-button type="button" (click)="altra.click()">
                <mat-icon>add_a_photo</mat-icon>Aggiungi foto o PDF
              </button>
            }
            @if (d.notes) {
              <p class="nota-caricamento">
                <mat-icon aria-hidden="true">sticky_note_2</mat-icon>{{ d.notes }}
              </p>
            }
            <p class="traccia">
              Caricato{{ d.uploadedByName ? ' da ' + d.uploadedByName : '' }} il
              {{ ora(d.createdAt) }}
              @if (d.confirmedAt) {
                <br />Confermato{{ d.confirmedByName ? ' da ' + d.confirmedByName : '' }} il
                {{ ora(d.confirmedAt) }}
              }
              @if (d.modifiedAt) {
                <br />Modificato{{ d.modifiedByName ? ' da ' + d.modifiedByName : '' }} il
                {{ ora(d.modifiedAt) }}
              }
            </p>
          </section>

          <div class="dati">
            @if (d.duplicates > 0) {
              <p class="avviso" role="status">
                <mat-icon aria-hidden="true">content_copy</mat-icon>
                C'è già {{ d.duplicates === 1 ? 'un altro DDT' : d.duplicates + ' altri DDT' }} con
                questo fornitore e numero: controlla che non sia un doppione.
              </p>
            }

            @if (gestisce() && d.status === 'to_review') {
              @switch (d.aiStatus) {
                @case ('pending') {
                  <div class="lettura-ia" role="status" aria-live="polite">
                    <mat-icon aria-hidden="true">auto_awesome</mat-icon>
                    <div class="lettura-testo">
                      <strong>L'IA sta leggendo la foto del DDT…</strong>
                      <span
                        >Fornitore, numero, data e righe si riempiono da soli tra pochi
                        secondi.</span
                      >
                      <mat-progress-bar mode="indeterminate" aria-label="Lettura in corso" />
                    </div>
                  </div>
                }
                @case ('done') {
                  <div class="lettura-ia fatta" role="status">
                    <mat-icon aria-hidden="true">auto_awesome</mat-icon>
                    <div class="lettura-testo">
                      <strong>Letto con l'IA</strong>
                      <span
                        >Controlla i dati con la foto: le righe in giallo sono da verificare.</span
                      >
                    </div>
                  </div>
                }
                @case ('failed') {
                  <div class="lettura-ia errore" role="status">
                    <mat-icon aria-hidden="true">error_outline</mat-icon>
                    <div class="lettura-testo">
                      <strong>Lettura con IA non riuscita</strong>
                      <span>{{ d.aiError || 'Compila a mano leggendo la foto.' }}</span>
                    </div>
                    @if (fotoElenco().length > 0) {
                      <button
                        mat-stroked-button
                        type="button"
                        (click)="leggiConIa()"
                        [disabled]="letturaIa()"
                      >
                        Riprova
                      </button>
                    }
                  </div>
                }
                @default {
                  @if (fotoElenco().length > 0 && !nuovoDdt()) {
                    <div class="lettura-ia">
                      <mat-icon aria-hidden="true">auto_awesome</mat-icon>
                      <div class="lettura-testo">
                        <strong>Vuoi che l'IA legga la foto?</strong>
                        <span>Riempie i campi vuoti: poi controlli e confermi tu.</span>
                      </div>
                      <button
                        mat-flat-button
                        type="button"
                        (click)="leggiConIa()"
                        [disabled]="letturaIa()"
                        data-testid="ddt-leggi-ia"
                      >
                        Leggi con IA
                      </button>
                    </div>
                  }
                }
              }
            }

            <section class="blocco" aria-labelledby="t-dati">
              <h2 id="t-dati" [attr.aria-level]="livello()">Dati del DDT</h2>
              <div class="campi">
                <mat-form-field subscriptSizing="dynamic">
                  <mat-label>Cantiere</mat-label>
                  <mat-select
                    [ngModel]="d.siteId"
                    (ngModelChange)="cambiaCantiere($event)"
                    [disabled]="solaLettura() || d.status === 'confirmed'"
                  >
                    @for (c of cantieri(); track c.id) {
                      <mat-option [value]="c.id"
                        >{{ c.code ? c.code + ' · ' : '' }}{{ c.name }}</mat-option
                      >
                    }
                  </mat-select>
                </mat-form-field>
                <mat-form-field subscriptSizing="dynamic">
                  <mat-label>Fornitore</mat-label>
                  <input
                    matInput
                    [ngModel]="d.supplierName"
                    (ngModelChange)="campo('supplierName', $event)"
                    [disabled]="solaLettura()"
                    maxlength="200"
                    autocomplete="off"
                    data-testid="ddt-fornitore"
                  />
                </mat-form-field>
                <mat-form-field subscriptSizing="dynamic">
                  <mat-label>Numero</mat-label>
                  <input
                    matInput
                    [ngModel]="d.number"
                    (ngModelChange)="campo('number', $event)"
                    [disabled]="solaLettura()"
                    maxlength="60"
                    autocomplete="off"
                  />
                </mat-form-field>
                <app-campo-data
                  etichetta="Data del DDT"
                  [valore]="d.noteDate ?? ''"
                  (valoreChange)="campo('noteDate', $event || null)"
                  [disabilitato]="solaLettura()"
                />
                <mat-form-field subscriptSizing="dynamic" class="largo">
                  <mat-label>Voce WBS del DDT intero</mat-label>
                  <mat-select
                    [ngModel]="d.wbsTaskId"
                    (ngModelChange)="campo('wbsTaskId', $event)"
                    [disabled]="solaLettura()"
                  >
                    <mat-option [value]="null">Nessuna</mat-option>
                    @for (v of wbs(); track v.id) {
                      <mat-option [value]="v.id">{{ v.code }} · {{ v.name }}</mat-option>
                    }
                  </mat-select>
                  <mat-hint>Vale per le righe senza una voce propria</mat-hint>
                </mat-form-field>
              </div>
            </section>

            <section class="blocco" aria-labelledby="t-righe">
              <div class="titolo-blocco">
                <h2 id="t-righe" [attr.aria-level]="livello()">Materiali</h2>
                <span class="conta"
                  >{{ righe().length }} {{ righe().length === 1 ? 'riga' : 'righe' }}</span
                >
              </div>
              @if (righe().length === 0) {
                <p class="vuoto-righe">
                  {{
                    solaLettura()
                      ? 'Il capocantiere non ha ancora inserito le righe.'
                      : 'Scrivi le righe leggendo la foto del DDT.'
                  }}
                </p>
              }
              <ol class="righe">
                @for (r of righe(); track r.id; let i = $index) {
                  <li class="riga" [class.incerta]="r.uncertain" [class.in-gruppo]="!!r.splitGroup">
                    <div class="riga-testa">
                      <mat-form-field subscriptSizing="dynamic" class="descrizione">
                        <mat-label>Materiale</mat-label>
                        <input
                          matInput
                          [ngModel]="r.description"
                          (ngModelChange)="descrizione(r, $event)"
                          [matAutocomplete]="auto"
                          [disabled]="solaLettura()"
                          maxlength="300"
                          [attr.data-testid]="'riga-descrizione-' + i"
                        />
                        <mat-autocomplete
                          #auto="matAutocomplete"
                          (optionSelected)="scegliMateriale(r, $event.option.value)"
                        >
                          @for (m of suggerimenti(r.description); track m.id) {
                            <mat-option [value]="m"
                              >{{ m.name }} <span class="unita">· {{ m.unit }}</span></mat-option
                            >
                          }
                        </mat-autocomplete>
                      </mat-form-field>
                      <span class="abbinamento" [class.nuovo]="!r.materialId">
                        <mat-icon aria-hidden="true">{{
                          r.materialId ? 'link' : 'fiber_new'
                        }}</mat-icon>
                        {{ r.materialId ? "Nell'elenco" : 'Materiale nuovo' }}
                      </span>
                    </div>
                    <div class="riga-campi">
                      <mat-form-field subscriptSizing="dynamic" class="quantita">
                        <mat-label>Quantità</mat-label>
                        <input
                          matInput
                          inputmode="decimal"
                          [ngModel]="testoQuantita(r)"
                          (ngModelChange)="bozzaQuantita.set(r.id, $event)"
                          (blur)="quantita(r)"
                          [disabled]="solaLettura()"
                          [attr.data-testid]="'riga-quantita-' + i"
                        />
                        <mat-hint>Anche 12*3+4</mat-hint>
                      </mat-form-field>
                      <mat-form-field subscriptSizing="dynamic" class="unita-campo">
                        <mat-label>Unità</mat-label>
                        <mat-select
                          [ngModel]="r.unit"
                          (ngModelChange)="aggiorna(r, { unit: $event })"
                          [disabled]="solaLettura()"
                        >
                          @for (u of unita; track u) {
                            <mat-option [value]="u">{{ u }}</mat-option>
                          }
                        </mat-select>
                      </mat-form-field>
                      <mat-form-field subscriptSizing="dynamic" class="prezzo">
                        <mat-label>Prezzo sulla bolla</mat-label>
                        <input
                          matInput
                          type="number"
                          min="0"
                          step="0.01"
                          [ngModel]="r.unitPrice"
                          (ngModelChange)="
                            aggiorna(r, { unitPrice: $event === '' ? null : $event })
                          "
                          [disabled]="solaLettura()"
                        />
                        <span matTextSuffix>€</span>
                      </mat-form-field>
                      <mat-form-field subscriptSizing="dynamic" class="wbs">
                        <mat-label>Voce WBS</mat-label>
                        <mat-select
                          [ngModel]="r.wbsTaskId"
                          (ngModelChange)="aggiorna(r, { wbsTaskId: $event })"
                          [disabled]="solaLettura()"
                        >
                          <mat-option [value]="null">{{
                            d.wbsTaskId ? 'Quella del DDT' : 'Nessuna'
                          }}</mat-option>
                          @for (v of wbs(); track v.id) {
                            <mat-option [value]="v.id">{{ v.code }} · {{ v.name }}</mat-option>
                          }
                        </mat-select>
                      </mat-form-field>
                    </div>
                    <div class="riga-piede">
                      @if (r.uncertain) {
                        <span class="da-verificare">
                          <mat-icon aria-hidden="true">help</mat-icon>Da verificare: la lettura non
                          è sicura
                        </span>
                      }
                      <span class="spacer"></span>
                      @if (!solaLettura()) {
                        <button
                          mat-button
                          type="button"
                          (click)="duplicaRiga(r)"
                          matTooltip="Ripartisci la quantità su un'altra voce WBS"
                        >
                          <mat-icon>call_split</mat-icon>Duplica
                        </button>
                        <button mat-button type="button" class="togli" (click)="togli(r)">
                          <mat-icon>delete_outline</mat-icon>Togli riga
                        </button>
                      }
                    </div>
                    @if (ultimaDelGruppo(r)) {
                      @let rip = ripartizioneDi(r.splitGroup!);
                      <div
                        class="totale"
                        role="status"
                        [class]="'totale ' + esitoRipartizione(rip.differenza)"
                      >
                        <span
                          >Quantità totale sul DDT:
                          <strong>{{ numero(rip.totale) }} {{ r.unit ?? '' }}</strong></span
                        >
                        <span class="etichetta">
                          <mat-icon aria-hidden="true">{{
                            iconaRipartizione(rip.differenza)
                          }}</mat-icon>
                          {{ testoRipartizione(rip.differenza, r.unit) }}
                        </span>
                      </div>
                    }
                  </li>
                }
              </ol>
              @if (!solaLettura()) {
                <button
                  mat-stroked-button
                  type="button"
                  (click)="aggiungiRiga()"
                  data-testid="ddt-aggiungi-riga"
                >
                  <mat-icon>add</mat-icon>Aggiungi riga
                </button>
              }
            </section>
          </div>
        </div>
      }
    </div>
    @if (ddt() && !caricamento() && !solaLettura()) {
      @let d = ddt()!;
      <footer class="azioni">
        @if (errore()) {
          <p class="errore" role="alert">{{ errore() }}</p>
        }
        @if (puoScartare()) {
          <button mat-button type="button" class="scarta" (click)="scarta()">
            <mat-icon>delete</mat-icon
            >{{ confermaScarto() ? 'Tocca di nuovo per scartare' : 'Scarta' }}
          </button>
        }
        <span class="spacer"></span>
        @if (inModifica() && !nuovoDdt()) {
          <button mat-button type="button" (click)="ripristina()">Annulla le modifiche</button>
        }
        @if (d.status !== 'confirmed') {
          <button
            mat-stroked-button
            type="button"
            [disabled]="salvataggio()"
            (click)="salva('to_review')"
          >
            Salva senza confermare
          </button>
          <button
            mat-flat-button
            type="button"
            [disabled]="salvataggio()"
            (click)="conferma()"
            data-testid="ddt-conferma"
          >
            <mat-icon>task_alt</mat-icon>Controlla e conferma
          </button>
        } @else {
          <button mat-flat-button type="button" [disabled]="salvataggio()" (click)="conferma()">
            <mat-icon>save</mat-icon>Salva le modifiche
          </button>
        }
      </footer>
    }
  `,
  styles: `
    /*
     * Nella pagina la scheda scorre con la pagina e le azioni restano in fondo alla finestra; nel pannello (e nella
     * finestra di «DDT senza foto») testata e azioni stanno ferme e scorre solo il corpo, come la scheda persona.
     */
    :host {
      display: flex;
      flex-direction: column;
      min-height: 0;
    }
    :host(.pannello) {
      height: 100%;
      max-height: inherit;
    }
    .testata {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 16px;
    }
    :host(.pannello) .testata {
      align-items: flex-start;
      margin: 0;
      padding: 16px 12px 12px 24px;
    }
    .intestazione {
      display: flex;
      flex: 1;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 12px;
      min-width: 0;
    }
    .titolo {
      margin: 0;
      font: var(--mat-sys-headline-small);
      overflow-wrap: anywhere;
    }
    .titolo:focus {
      outline: none;
    }
    .titolo:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 4px;
      border-radius: var(--mat-sys-corner-extra-small);
    }
    :host(.pannello) .corpo {
      flex: 1;
      min-height: 0;
      overflow: auto;
      overscroll-behavior: contain;
      padding: 4px 24px 16px;
      /* Il campo con il focus non finisce sotto la barra delle azioni. */
      scroll-padding-bottom: 24px;
    }
    :host(.pannello) .griglia {
      grid-template-columns: 1fr;
      gap: 16px;
    }
    :host(.pannello) .foto {
      position: static;
    }
    :host(.pannello) .immagine img {
      max-height: 280px;
    }
    :host(.pannello) .segnaposto {
      min-height: 96px;
    }
    :host(.pannello) .riga-campi {
      grid-template-columns: 1fr 1fr;
    }
    :host(.pannello) .azioni {
      position: static;
      padding: 12px 24px;
      background: transparent;
    }
    .stato {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 10px;
      border-radius: var(--mat-sys-corner-full);
      font: var(--mat-sys-label-large);
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
    }
    .stato.confermato {
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .stato mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
    .griglia {
      display: grid;
      grid-template-columns: minmax(280px, 2fr) minmax(0, 3fr);
      gap: 24px;
      align-items: start;
    }
    .foto {
      position: sticky;
      top: 16px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    h2 {
      font: var(--mat-sys-title-medium);
      margin: 0 0 12px;
    }
    .foto h2 {
      margin: 0;
    }
    .immagine {
      position: relative;
      display: block;
      width: 100%;
      padding: 0;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
      overflow: hidden;
      background: var(--mat-sys-surface-container);
      cursor: zoom-in;
    }
    .immagine img {
      display: block;
      width: 100%;
      max-height: 70vh;
      object-fit: contain;
    }
    .zoom {
      position: absolute;
      right: 8px;
      bottom: 8px;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 4px 10px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-inverse-surface);
      color: var(--mat-sys-inverse-on-surface);
      font: var(--mat-sys-label-medium);
    }
    .segnaposto {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 8px;
      min-height: 220px;
      border: 1px dashed var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
      color: var(--mat-sys-on-surface-variant);
    }
    .miniature {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .miniature .attiva {
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .nota-caricamento {
      display: flex;
      gap: 8px;
      margin: 0;
      padding: 10px 12px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface-container-high);
      font: var(--mat-sys-body-medium);
    }
    .traccia {
      margin: 0;
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .lettura-ia {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 12px 16px;
      margin: 0 0 16px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .lettura-ia.fatta {
      background: var(--mat-sys-surface-container-high);
      color: var(--mat-sys-on-surface);
    }
    .lettura-ia.errore {
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
    .lettura-testo {
      flex: 1;
      display: flex;
      flex-direction: column;
      gap: 4px;
      font: var(--mat-sys-body-medium);
    }
    .lettura-testo mat-progress-bar {
      margin-top: 4px;
    }
    .avviso {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 12px 16px;
      margin: 0 0 16px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
    }
    .blocco {
      margin-bottom: 24px;
    }
    .campi {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
      gap: 12px;
    }
    .campi .largo {
      grid-column: 1 / -1;
    }
    .titolo-blocco {
      display: flex;
      align-items: baseline;
      gap: 12px;
    }
    .conta {
      font: var(--mat-sys-body-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .vuoto-righe {
      color: var(--mat-sys-on-surface-variant);
    }
    .righe {
      list-style: none;
      padding: 0;
      margin: 0 0 12px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .riga {
      padding: 12px 16px 4px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface);
    }
    .riga.incerta {
      border-color: var(--mat-sys-tertiary);
      border-width: 2px;
    }
    .riga.in-gruppo {
      border-left: 4px solid var(--mat-sys-primary);
    }
    .riga-testa {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 12px;
    }
    .descrizione {
      flex: 1;
      min-width: 220px;
    }
    .abbinamento {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font: var(--mat-sys-label-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .abbinamento.nuovo {
      color: var(--mat-sys-primary);
    }
    .abbinamento mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
    .unita {
      color: var(--mat-sys-on-surface-variant);
    }
    .riga-campi {
      display: grid;
      grid-template-columns: 140px 110px 150px minmax(180px, 1fr);
      gap: 12px;
      margin-top: 12px;
    }
    .riga-piede {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 4px;
      margin-top: 4px;
    }
    .spacer {
      flex: 1;
    }
    .da-verificare {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 10px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
      font: var(--mat-sys-label-medium);
    }
    .da-verificare mat-icon {
      font-size: 16px;
      width: 16px;
      height: 16px;
    }
    .togli,
    .scarta {
      color: var(--mat-sys-error);
    }
    .totale {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin: 8px -16px 0;
      padding: 10px 16px;
      border-top: 1px solid var(--mat-sys-outline-variant);
      font: var(--mat-sys-body-medium);
    }
    .totale .etichetta {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 10px;
      border-radius: var(--mat-sys-corner-full);
      font: var(--mat-sys-label-large);
    }
    .totale .etichetta mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
    .totale.ok .etichetta {
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .totale.mancano .etichetta {
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
    }
    .totale.troppo .etichetta {
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
    .azioni {
      position: sticky;
      bottom: 0;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      padding: 12px 0;
      background: var(--mat-sys-surface);
      border-top: 1px solid var(--mat-sys-outline-variant);
    }
    .errore {
      flex-basis: 100%;
      margin: 0;
      color: var(--mat-sys-error);
    }
    .scheletro {
      height: 420px;
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface-container);
    }
    .vuoto {
      text-align: center;
      padding: 48px 16px;
      color: var(--mat-sys-on-surface-variant);
    }
    @media (max-width: 900px) {
      .griglia {
        grid-template-columns: 1fr;
      }
      .foto {
        position: static;
      }
      .riga-campi {
        grid-template-columns: 1fr 1fr;
      }
    }
  `,
})
export class DdtScheda implements OnInit, OnDestroy {
  protected readonly allegati = inject(AllegatiService);
  private readonly service = inject(DdtService);
  private readonly profilo = inject(ProfiloService);
  private readonly dialog = inject(MatDialog);
  private readonly avvisi = inject(AvvisiService);

  readonly dati = input.required<DatiSchedaDdt>();
  /** Nel pannello laterale (o nella finestra): testata con ✕, una colonna, azioni ferme in fondo. */
  readonly pannello = input(false, { transform: booleanAttribute });
  readonly esito = output<EsitoSchedaDdt>();
  readonly chiudi = output<void>();

  protected readonly unita = UNITA;
  protected readonly accetta = TIPI_AMMESSI.join(',');

  protected readonly ddt = signal<Ddt | null>(null);
  protected readonly cantieri = computed(() => this.dati().cantieri);
  protected readonly materiali = computed(() => this.dati().materiali);
  protected readonly wbs = signal<VoceWbs[]>([]);
  protected readonly caricamento = signal(true);
  protected readonly salvataggio = signal(false);
  protected readonly errore = signal<string | null>(null);
  protected readonly confermaScarto = signal(false);
  protected readonly fotoId = signal<string | null>(null);
  protected readonly fotoAttiva = signal<{ url: string | null; nome: string; blob: Blob } | null>(
    null,
  );
  protected readonly fotoInCaricamento = signal(false);
  protected readonly letturaIa = signal(false);
  protected readonly nuovoDdt = signal(false);
  /** Testo della quantità mentre si scrive (es. «12*3+»), valutato all'uscita dal campo. */
  protected readonly bozzaQuantita = new Map<string, string>();

  private nuovo = false;
  private urlFoto: string | null = null;
  private attesaLettura: ReturnType<typeof setTimeout> | null = null;
  private distrutta = false;
  /** Il DDT come letto o salvato l'ultima volta: per «Annulla le modifiche» e per sapere se ce ne sono. */
  private readonly originale = signal<Ddt | null>(null);

  /** Ci sono modifiche non salvate: la pagina non cambia riga né chiude il pannello finché non si salva o annulla. */
  readonly inModifica = computed(() => {
    const d = this.ddt();
    const o = this.originale();
    return !!d && !!o && firma(d) !== firma(o);
  });
  protected readonly livello = computed(() => (this.pannello() ? 3 : 2));

  protected readonly righe = computed(() => this.ddt()?.lines ?? []);
  protected readonly fotoElenco = computed(() =>
    this.allegati
      .items()
      .filter((a) => a.entityType === ENTITA_FOTO && a.entityId === this.ddt()?.id),
  );
  protected readonly gestisce = computed(() =>
    this.profilo.permissions().has('materiali-ddt:edit'),
  );
  protected readonly solaLettura = computed(() => !this.gestisce());
  protected readonly puoScartare = computed(() => !this.nuovo && this.gestisce());
  protected readonly titolo = computed(() => {
    const d = this.ddt();
    if (!d) return 'DDT';
    if (!d.supplierName && !d.number) return this.nuovo ? 'Nuovo DDT' : 'DDT da controllare';
    return [d.supplierName, d.number ? `n. ${d.number}` : null].filter(Boolean).join(' · ');
  });
  protected readonly etichettaStato = computed(
    () => ETICHETTE_STATO_DDT[this.ddt()?.status ?? 'to_review'],
  );

  async ngOnInit(): Promise<void> {
    const { id, cantiere, cantieri } = this.dati();
    let d: Ddt | null;
    if (!id) {
      const sito = cantiere ?? cantieri.find((c) => c.status !== 'closed')?.id;
      this.nuovo = true;
      this.nuovoDdt.set(true);
      d = sito ? this.service.nuovo(sito) : null;
    } else {
      d = await this.service.leggi(id);
    }
    if (this.distrutta) return;
    this.ddt.set(d);
    this.originale.set(d);
    this.caricamento.set(false);
    if (d) {
      void this.caricaWbs(d.siteId);
      await this.allegati.load(ENTITA_FOTO, d.id);
      if (this.distrutta) return;
      const prima = this.fotoElenco()[0];
      if (prima) void this.mostra(prima);
      if (d.aiStatus === 'pending') this.attendiLettura(0);
    }
  }

  ngOnDestroy(): void {
    this.distrutta = true;
    if (this.urlFoto) URL.revokeObjectURL(this.urlFoto);
    if (this.attesaLettura) clearTimeout(this.attesaLettura);
  }

  /** La lettura automatica è partita sul server: ricontrolla ogni 4 secondi, per al massimo 2 minuti. */
  private attendiLettura(tentativo: number): void {
    if (tentativo >= 30 || this.distrutta) return;
    this.attesaLettura = setTimeout(async () => {
      const locale = this.ddt();
      if (!locale) return;
      const server = await this.service.leggi(locale.id).catch(() => null);
      if (server && server.aiStatus !== 'pending') {
        this.applicaLettura(server);
      } else {
        this.attendiLettura(tentativo + 1);
      }
    }, 4000);
  }

  protected async leggiConIa(): Promise<void> {
    const d = this.ddt();
    if (!d || this.letturaIa()) return;
    this.letturaIa.set(true);
    this.ddt.set({ ...d, aiStatus: 'pending', aiError: null });
    try {
      const server = await this.service.leggiConIa(d.id);
      this.applicaLettura(server);
    } catch {
      this.ddt.set({
        ...(this.ddt() ?? d),
        aiStatus: 'failed',
        aiError: navigator.onLine
          ? 'Lettura con IA non disponibile per la tua azienda: compila a mano.'
          : 'Senza rete la lettura con IA non parte: riprova quando torna la connessione.',
      });
    } finally {
      this.letturaIa.set(false);
    }
  }

  /**
   * Unisce la lettura del server ai campi ancora vuoti. Se non c'erano modifiche, la lettura conta come il DDT
   * «originale»: guardarlo non lo rende da salvare. Se ce n'erano, restano da salvare.
   */
  private applicaLettura(server: Ddt): void {
    const prima = this.ddt();
    if (!prima) return;
    const pulito = !this.inModifica();
    const unito = unisciLettura(prima, server);
    this.ddt.set(unito);
    if (pulito) this.originale.set(unito);
  }

  /** «Annulla le modifiche»: torna al DDT letto o salvato l'ultima volta. */
  protected ripristina(): void {
    const o = this.originale();
    if (!o) return;
    this.bozzaQuantita.clear();
    this.errore.set(null);
    if (o.siteId !== this.ddt()?.siteId) void this.caricaWbs(o.siteId);
    this.ddt.set(o);
  }

  protected async mostra(a: AllegatoVista): Promise<void> {
    this.fotoId.set(a.id);
    this.fotoInCaricamento.set(true);
    try {
      const blob = await this.allegati.fetchFile(a);
      if (this.distrutta) return;
      if (this.urlFoto) URL.revokeObjectURL(this.urlFoto);
      this.urlFoto = URL.createObjectURL(blob);
      this.fotoAttiva.set({
        url: a.mimeType.startsWith('image/') ? this.urlFoto : null,
        nome: a.originalFilename,
        blob,
      });
    } catch {
      this.fotoAttiva.set(null);
    } finally {
      this.fotoInCaricamento.set(false);
    }
  }

  protected ingrandisci(): void {
    if (this.urlFoto) window.open(this.urlFoto, '_blank', 'noopener');
  }

  protected async aggiungiFoto(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const d = this.ddt();
    if (!d) return;
    try {
      for (const f of Array.from(input.files ?? [])) {
        await this.allegati.add(ENTITA_FOTO, d.id, f);
      }
      const ultima = this.fotoElenco().at(-1);
      if (ultima) void this.mostra(ultima);
    } catch (e) {
      this.errore.set(e instanceof AllegatoNonAmmessoError ? e.message : 'Foto non aggiunta.');
    } finally {
      input.value = '';
    }
  }

  protected cambiaCantiere(siteId: string): void {
    // Le voci WBS sono del cantiere: cambiando cantiere si tolgono.
    this.ddt.update((d) =>
      d
        ? { ...d, siteId, wbsTaskId: null, lines: d.lines.map((r) => ({ ...r, wbsTaskId: null })) }
        : d,
    );
    void this.caricaWbs(siteId);
  }

  protected campo<K extends 'supplierName' | 'number' | 'noteDate' | 'wbsTaskId'>(
    k: K,
    v: Ddt[K],
  ): void {
    this.ddt.update((d) => (d ? { ...d, [k]: v } : d));
  }

  protected aggiorna(r: RigaDdt, modifica: Partial<RigaDdt>): void {
    this.ddt.update((d) =>
      d ? { ...d, lines: d.lines.map((x) => (x.id === r.id ? { ...x, ...modifica } : x)) } : d,
    );
  }

  /** Scrivere la descrizione toglie l'abbinamento, salvo che corrisponda di nuovo a un materiale dell'elenco. */
  protected descrizione(r: RigaDdt, testo: string | Materiale): void {
    if (typeof testo !== 'string') return;
    const m = abbinaMateriale(testo, this.materiali());
    this.aggiorna(r, { description: testo, materialId: m?.id ?? null, uncertain: false });
  }

  protected scegliMateriale(r: RigaDdt, m: Materiale): void {
    this.aggiorna(r, {
      description: m.name,
      materialId: m.id,
      unit: r.unit ?? m.unit,
      uncertain: false,
    });
  }

  protected suggerimenti(testo: string): Materiale[] {
    const t = (typeof testo === 'string' ? testo : '').trim().toLowerCase();
    return this.materiali()
      .filter((m) => m.active && (!t || m.name.toLowerCase().includes(t)))
      .slice(0, 8);
  }

  protected testoQuantita(r: RigaDdt): string {
    return (
      this.bozzaQuantita.get(r.id) ??
      (r.quantity == null ? '' : String(r.quantity).replace('.', ','))
    );
  }

  protected quantita(r: RigaDdt): void {
    const testo = this.bozzaQuantita.get(r.id);
    if (testo === undefined) return;
    this.bozzaQuantita.delete(r.id);
    if (!testo.trim()) {
      this.aggiorna(r, { quantity: null });
      return;
    }
    const v = valutaQuantita(testo);
    if (v == null || v < 0) {
      this.avvisi.avvisa(`«${testo}» non è una quantità valida`);
      return;
    }
    this.aggiorna(r, { quantity: v, uncertain: false });
  }

  protected aggiungiRiga(): void {
    this.ddt.update((d) => (d ? { ...d, lines: [...d.lines, nuovaRiga({ unit: 'pz' })] } : d));
  }

  protected duplicaRiga(r: RigaDdt): void {
    this.ddt.update((d) => (d ? { ...d, lines: duplica(d.lines, r.id) } : d));
  }

  protected togli(r: RigaDdt): void {
    this.ddt.update((d) => (d ? { ...d, lines: togliRiga(d.lines, r.id) } : d));
  }

  protected ultimaDelGruppo(r: RigaDdt): boolean {
    if (!r.splitGroup) return false;
    const righe = this.righe();
    return (
      righe.map((x) => x.splitGroup).lastIndexOf(r.splitGroup) ===
      righe.findIndex((x) => x.id === r.id)
    );
  }

  protected ripartizioneDi(gruppo: string) {
    return ripartizione(this.righe(), gruppo);
  }

  protected esitoRipartizione(diff: number): string {
    return diff === 0 ? 'ok' : diff > 0 ? 'mancano' : 'troppo';
  }

  protected iconaRipartizione(diff: number): string {
    return diff === 0 ? 'check_circle' : diff > 0 ? 'error_outline' : 'warning';
  }

  protected testoRipartizione(diff: number, unita: string | null): string {
    const u = unita ? ` ${unita}` : '';
    if (diff === 0) return 'Tutto assegnato';
    return diff > 0
      ? `Mancano ${this.numero(diff)}${u}`
      : `Hai assegnato ${this.numero(-diff)}${u} in più`;
  }

  protected numero(n: number): string {
    return n.toLocaleString('it-IT', { maximumFractionDigits: 3 });
  }

  protected ora(iso: string): string {
    return FORMATO_ORA.format(new Date(iso));
  }

  protected async salva(status: 'to_review' | 'confirmed'): Promise<void> {
    const d = this.ddt();
    if (!d) return;
    this.salvataggio.set(true);
    this.errore.set(null);
    try {
      const salvato = await this.service.salva(d, status);
      this.ddt.set(salvato);
      this.originale.set(salvato);
      this.nuovo = false;
      this.nuovoDdt.set(false);
      this.avvisi.avvisa(
        status === 'confirmed'
          ? d.status === 'confirmed'
            ? 'Modifiche salvate: i movimenti del DDT sono stati sostituiti'
            : 'DDT confermato: il materiale è entrato in cantiere'
          : 'DDT salvato',
      );
      this.esito.emit({ azione: 'salvato', ddt: salvato });
    } catch {
      this.errore.set('Non è stato possibile salvare il DDT. Riprova.');
    } finally {
      this.salvataggio.set(false);
    }
  }

  /** Conferma (o salva le modifiche di un DDT confermato), con l'avviso delle righe senza voce WBS. */
  protected async conferma(): Promise<void> {
    const d = this.ddt();
    if (!d) return;
    const blocco = bloccoConferma(d.lines);
    if (blocco) {
      this.errore.set(blocco);
      return;
    }
    const gruppiSbagliati = [
      ...new Set(d.lines.map((r) => r.splitGroup).filter((g): g is string => !!g)),
    ].filter((g) => ripartizione(d.lines, g).differenza !== 0);
    const senzaWbs = d.lines.filter((r) => !wbsEffettiva(r, d)).length;
    const avvisi: string[] = [];
    if (gruppiSbagliati.length > 0) {
      avvisi.push('Le quantità ripartite con «Duplica» non tornano con quelle del DDT.');
    }
    if (senzaWbs > 0) {
      avvisi.push(
        `${senzaWbs === 1 ? '1 riga è' : senzaWbs + ' righe sono'} senza voce WBS: prenderanno l'ultima usata per quel materiale nel cantiere, se c'è.`,
      );
    }
    if (avvisi.length > 0) {
      const ok = await openConfirm(this.dialog, {
        title: d.status === 'confirmed' ? 'Salvare le modifiche?' : 'Confermare il DDT?',
        message: avvisi.join(' '),
        confirm: d.status === 'confirmed' ? 'Salva comunque' : 'Conferma comunque',
      });
      if (!ok) return;
    }
    await this.salva('confirmed');
  }

  protected async scarta(): Promise<void> {
    const d = this.ddt();
    if (!d) return;
    if (!this.confermaScarto()) {
      this.confermaScarto.set(true);
      setTimeout(() => this.confermaScarto.set(false), 4000);
      return;
    }
    await this.service.scarta(d);
    this.avvisi.avvisa('DDT scartato');
    this.esito.emit({ azione: 'scartato', ddt: d });
  }

  private async caricaWbs(siteId: string): Promise<void> {
    this.wbs.set(
      this.gestisce() || this.profilo.permissions().has('materiali-ddt:view')
        ? await this.service.wbs(siteId)
        : [],
    );
  }
}
