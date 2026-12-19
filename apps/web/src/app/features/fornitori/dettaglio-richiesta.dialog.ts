import { Clipboard } from '@angular/cdk/clipboard';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatTooltipModule } from '@angular/material/tooltip';
import { CampoDataComponent } from '../../shared/campo-data.component';
import { euro } from '../../shared/euro';
import { uuidv7 } from '../../shared/uuid';
import { AllegatiComponent } from '../allegati/allegati.component';
import { chiave, etichettaCategoria } from './fornitori.regole';
import {
  AziendaProposta,
  EventoRichiesta,
  Offerta,
  PASSI,
  RichiestaOfferta,
  Ruolo,
  StatoRichiesta,
  aziendeAdatte,
  ammesso,
  datiDi,
  etichettaStato,
  inRitardo,
  indicePasso,
  modificabile,
  offerteInOrdine,
  totaleOfferta,
} from './offerte.model';
import { PassiRichiestaComponent } from './passi-richiesta.component';
import { RichiesteOffertaService } from './offerte.service';

export interface DatiDialogoDettaglio {
  richiesta: RichiestaOfferta;
  eventi: readonly EventoRichiesta[];
  nomeCantiere: string;
  ruolo: Ruolo;
  io: { id: string; nome: string | null };
  aziende: readonly AziendaProposta[];
  oggi: string;
}

/** `modifica`: il richiedente vuole correggere la richiesta (si apre la finestra della richiesta). */
export type EsitoDialogoDettaglio = 'modifica' | 'elimina' | undefined;

interface OffertaModulo {
  id: string;
  supplierName: string;
  deliveryDate: string;
  notes: string;
  amount: number | null;
  prezzi: Record<string, number | null>;
}

/**
 * Dettaglio di una richiesta di offerta (voce 1.18b): i sei passi, le azioni che il ruolo può fare in questo stato
 * (le stesse regole del server), le aziende interpellate con in alto le «Adatte», le offerte dalla più bassa con il
 * prezzo per riga, «Scegli e ordina», la storia con i messaggi tra cantiere e ufficio, i documenti. Ogni azione passa
 * dalla coda: funziona anche senza rete, e il server scarta quella che nel frattempo non è più ammessa.
 */
@Component({
  selector: 'app-dettaglio-richiesta-dialog',
  imports: [
    AllegatiComponent,
    CampoDataComponent,
    FormsModule,
    MatAutocompleteModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatTooltipModule,
    PassiRichiestaComponent,
  ],
  template: `
    @let r = richiesta();
    <div mat-dialog-title class="testa">
      <div class="titoli">
        <span class="codice">
          {{ r.code }}
          <button
            mat-icon-button
            type="button"
            class="copia"
            (click)="copia(r.code)"
            matTooltip="Copia il codice"
            aria-label="Copia il codice della richiesta"
          >
            <mat-icon>content_copy</mat-icon>
          </button>
        </span>
        <h2>{{ r.description }}</h2>
        <p class="meta">
          <span><mat-icon aria-hidden="true">location_on</mat-icon>{{ data.nomeCantiere }}</span>
          <span>{{ etichettaCategoria(r.category) }}</span>
          @if (r.neededBy) {
            <span [class.ritardo]="ritardo()">
              <mat-icon aria-hidden="true">event</mat-icon>Serve entro {{ giorno(r.neededBy) }}
              @if (ritardo()) {
                (in ritardo)
              }
            </span>
          }
          @if (r.urgency === 'urgent') {
            <span class="urgente"
              ><mat-icon aria-hidden="true">priority_high</mat-icon>Urgente</span
            >
          }
          <span>Chiesta da {{ r.requestedByName || 'cantiere' }}</span>
        </p>
      </div>
    </div>

    <mat-dialog-content>
      <app-passi-richiesta [richiesta]="r" />

      @if (r.status === 'rejected') {
        <p class="fascia errore-tenue" role="status">
          <mat-icon aria-hidden="true">block</mat-icon>
          <span><strong>Respinta dall'ufficio.</strong> {{ r.rejectionReason }}</span>
        </p>
      } @else if (r.status === 'cancelled') {
        <p class="fascia" role="status">
          <mat-icon aria-hidden="true">undo</mat-icon>
          <span><strong>Annullata da chi l'aveva chiesta.</strong></span>
        </p>
      } @else if (r.chosenSupplier && (r.status === 'ordered' || r.status === 'arrived')) {
        <div class="fascia ordine" role="status">
          <mat-icon aria-hidden="true">{{
            r.status === 'arrived' ? 'where_to_vote' : 'local_shipping'
          }}</mat-icon>
          <span>
            <strong>Ordinato a {{ r.chosenSupplier }}</strong>
            @if (r.orderedOn) {
              il {{ giorno(r.orderedOn) }}
            }
            @if (r.status === 'arrived' && r.arrivedOn) {
              · arrivato in cantiere il {{ giorno(r.arrivedOn) }}
            } @else if (r.expectedDelivery) {
              · consegna prevista il {{ giorno(r.expectedDelivery) }}
            }
          </span>
        </div>
      }

      @if (azioni().length > 0 || puoModificare()) {
        <div class="azioni" role="group" aria-label="Azioni sulla richiesta">
          @for (a of azioni(); track a.stato) {
            @if (a.principale) {
              <button
                mat-flat-button
                type="button"
                (click)="passa(a.stato)"
                [attr.data-testid]="'azione-' + a.stato"
              >
                <mat-icon>{{ a.icona }}</mat-icon>{{ a.etichetta }}
              </button>
            } @else {
              <button
                mat-stroked-button
                type="button"
                (click)="passa(a.stato)"
                [attr.data-testid]="'azione-' + a.stato"
              >
                <mat-icon>{{ a.icona }}</mat-icon>{{ a.etichetta }}
              </button>
            }
          }
          @if (puoModificare()) {
            <button mat-button type="button" (click)="chiudi('modifica')">
              <mat-icon>edit</mat-icon>Modifica la richiesta
            </button>
          }
        </div>
      }

      @if (motivo() !== null) {
        <form class="pannello" (ngSubmit)="respingi()">
          <mat-form-field class="pieno">
            <mat-label>Perché la respingi</mat-label>
            <textarea
              matInput
              name="motivo"
              required
              maxlength="2000"
              rows="2"
              [(ngModel)]="motivoTesto"
              data-testid="motivo-rifiuto"
            ></textarea>
          </mat-form-field>
          <div class="fila">
            <button mat-button type="button" (click)="motivo.set(null)">Lascia stare</button>
            <button mat-flat-button type="submit" class="pericolo">Respingi</button>
          </div>
        </form>
      }

      <section>
        <h3>Cosa serve</h3>
        <table class="righe">
          <thead>
            <tr>
              <th scope="col">Materiale o descrizione</th>
              <th scope="col" class="n">Quantità</th>
            </tr>
          </thead>
          <tbody>
            @for (l of r.lines; track l.id) {
              <tr>
                <td>
                  {{ l.description }}
                  @if (l.materialId) {
                    <mat-icon class="mini" aria-label="Dall'Elenco materiali">inventory_2</mat-icon>
                  }
                </td>
                <td class="n">{{ quantita(l.quantity, l.unit) }}</td>
              </tr>
            }
          </tbody>
        </table>
        @if (r.suggestedSupplier) {
          <p class="nota">
            Fornitore suggerito dal cantiere: <strong>{{ r.suggestedSupplier }}</strong>
          </p>
        }
        @if (r.notes) {
          <p class="nota">{{ r.notes }}</p>
        }
      </section>

      @if (r.suppliers.length > 0 || lavora()) {
        <section>
          <h3>Aziende interpellate</h3>
          <ul class="aziende">
            @for (a of r.suppliers; track a.name) {
              <li>
                <span>{{ a.name }}</span>
                @if (haOfferto(a.name)) {
                  <span class="badge"
                    ><mat-icon aria-hidden="true">check</mat-icon>offerta arrivata</span
                  >
                }
                @if (lavora()) {
                  <button
                    mat-icon-button
                    type="button"
                    (click)="togliAzienda(a.name)"
                    [attr.aria-label]="'Togli ' + a.name"
                  >
                    <mat-icon>close</mat-icon>
                  </button>
                }
              </li>
            } @empty {
              <li class="vuota">Nessuna azienda ancora: aggiungi quelle a cui chiedi il prezzo.</li>
            }
          </ul>
          @if (lavora()) {
            <mat-form-field class="pieno">
              <mat-label>Aggiungi un'azienda</mat-label>
              <input
                matInput
                name="nuovaAzienda"
                [(ngModel)]="nuovaAzienda"
                (ngModelChange)="nuovaAziendaFiltro.set($event)"
                [matAutocomplete]="autoAz"
                (keydown.enter)="$event.preventDefault(); aggiungiAzienda(nuovaAzienda)"
                data-testid="aggiungi-azienda"
              />
              <mat-hint
                >Le «Adatte» fanno lo stesso lavoro e hanno già venduto cose simili</mat-hint
              >
              <mat-autocomplete #autoAz (optionSelected)="aggiungiAzienda($event.option.value)">
                @for (p of proposte(); track p.azienda.name) {
                  <mat-option [value]="p.azienda.name">
                    {{ p.azienda.name }}
                    @if (p.adatta) {
                      <span class="adatta">Adatta</span>
                    }
                  </mat-option>
                }
              </mat-autocomplete>
            </mat-form-field>
          }
        </section>
      }

      @if (r.offers.length > 0 || lavora()) {
        <section>
          <h3>Offerte</h3>
          @if (r.offers.length > 0) {
            <ol class="offerte">
              @for (o of offerte(); track o.id; let primo = $first) {
                <li
                  class="offerta"
                  [class.scelta]="o.id === r.chosenOfferId"
                  [class.migliore]="primo && o.amount !== null"
                >
                  <div class="offerta-testa">
                    <span class="nome">{{ o.supplierName }}</span>
                    @if (o.id === r.chosenOfferId) {
                      <span class="badge scelta"
                        ><mat-icon aria-hidden="true">verified</mat-icon>ordinata</span
                      >
                    } @else if (primo && o.amount !== null && r.offers.length > 1) {
                      <span class="badge">la più bassa</span>
                    }
                    <span class="spazio"></span>
                    <strong class="importo">{{ o.amount === null ? '—' : euro(o.amount) }}</strong>
                  </div>
                  <p class="sotto">
                    @if (o.deliveryDate) {
                      Consegna {{ giorno(o.deliveryDate) }}
                    } @else {
                      Consegna da concordare
                    }
                    @if (o.notes) {
                      · {{ o.notes }}
                    }
                  </p>
                  @if (o.lines.length > 0 && vedeImporti()) {
                    <table class="prezzi">
                      @for (p of o.lines; track p.lineId) {
                        <tr>
                          <td>{{ descrizioneRiga(p.lineId) }}</td>
                          <td class="n">
                            {{ p.unitPrice === null ? '—' : euro(p.unitPrice) }} /
                            {{ unitaRiga(p.lineId) }}
                          </td>
                        </tr>
                      }
                    </table>
                  }
                  @if (lavora()) {
                    <div class="fila">
                      <button mat-button type="button" (click)="modificaOfferta(o)">
                        <mat-icon>edit</mat-icon>Correggi
                      </button>
                      <button mat-button type="button" (click)="togliOfferta(o)">
                        <mat-icon>delete</mat-icon>Togli
                      </button>
                      @if (ordinabile()) {
                        <button
                          mat-flat-button
                          type="button"
                          (click)="ordina(o)"
                          [attr.data-testid]="'ordina-' + o.supplierName"
                        >
                          <mat-icon>shopping_cart_checkout</mat-icon>Scegli e ordina
                        </button>
                      }
                    </div>
                  }
                </li>
              }
            </ol>
          }
          @if (lavora()) {
            @if (offerta(); as f) {
              <form class="pannello" (ngSubmit)="salvaOfferta()">
                <div class="griglia">
                  <mat-form-field>
                    <mat-label>Azienda</mat-label>
                    <input
                      matInput
                      name="oSupplier"
                      required
                      maxlength="300"
                      [(ngModel)]="f.supplierName"
                      [matAutocomplete]="autoOff"
                      data-testid="offerta-azienda"
                    />
                    <mat-autocomplete #autoOff>
                      @for (a of r.suppliers; track a.name) {
                        <mat-option [value]="a.name">{{ a.name }}</mat-option>
                      }
                    </mat-autocomplete>
                  </mat-form-field>
                  <app-campo-data etichetta="Consegna" [(valore)]="f.deliveryDate" />
                </div>
                <p class="aiuto">
                  Prezzo unitario IVA esclusa per ogni riga: il totale si calcola da solo.
                </p>
                @for (l of r.lines; track l.id) {
                  <div class="prezzo-riga">
                    <span
                      >{{ l.description }}
                      <span class="sotto">{{ quantita(l.quantity, l.unit) }}</span></span
                    >
                    <mat-form-field>
                      <mat-label>€ / {{ l.unit || 'unità' }}</mat-label>
                      <input
                        matInput
                        type="number"
                        min="0"
                        step="any"
                        [name]="'p' + l.id"
                        [(ngModel)]="f.prezzi[l.id]"
                        [attr.data-testid]="'prezzo-' + $index"
                      />
                    </mat-form-field>
                  </div>
                }
                <div class="griglia">
                  <mat-form-field>
                    <mat-label>Totale IVA esclusa</mat-label>
                    @if (totaleModulo(f) !== null) {
                      <input matInput name="oTot" [value]="euro(totaleModulo(f)!)" readonly />
                    } @else {
                      <input
                        matInput
                        name="oAmount"
                        type="number"
                        min="0"
                        step="any"
                        [(ngModel)]="f.amount"
                      />
                    }
                    <mat-hint>{{
                      totaleModulo(f) !== null
                        ? 'Calcolato dai prezzi delle righe'
                        : "Se l'offerta non ha i prezzi per riga"
                    }}</mat-hint>
                  </mat-form-field>
                  <mat-form-field>
                    <mat-label>Note</mat-label>
                    <input matInput name="oNotes" maxlength="2000" [(ngModel)]="f.notes" />
                  </mat-form-field>
                </div>
                <div class="fila">
                  <button mat-button type="button" (click)="offerta.set(null)">Lascia stare</button>
                  <button mat-flat-button type="submit" data-testid="offerta-salva">
                    Registra l'offerta
                  </button>
                </div>
              </form>
            } @else {
              <button
                mat-stroked-button
                type="button"
                (click)="nuovaOfferta()"
                data-testid="offerta-nuova"
              >
                <mat-icon>add</mat-icon>Registra un'offerta
              </button>
            }
          }
        </section>
      }

      @if (lavora() && r.status === 'ordered') {
        <section class="consegna">
          <app-campo-data etichetta="Consegna prevista" [(valore)]="consegna" />
          <button mat-stroked-button type="button" (click)="aggiornaConsegna()">
            Aggiorna la consegna
          </button>
        </section>
      }

      <section>
        <h3>Messaggi e passaggi</h3>
        <ol class="storia" aria-live="polite">
          @for (e of storia(); track e.id) {
            <li [class.messaggio]="e.kind === 'message'" [class.mio]="e.author === data.io.id">
              @if (e.kind === 'message') {
                <span class="chi">{{ e.authorName || 'Utente' }}</span>
                <p>{{ e.text }}</p>
              } @else {
                <span class="passaggio">
                  <mat-icon aria-hidden="true">{{ icona(e.statusTo) }}</mat-icon>
                  {{ etichettaStato(e.statusTo ?? '') }}
                  @if (e.text) {
                    — {{ e.text }}
                  }
                  <span class="sotto">da {{ e.authorName || 'utente' }}</span>
                </span>
              }
              <time class="sotto" [attr.datetime]="e.createdAt">{{ ora(e.createdAt) }}</time>
            </li>
          }
        </ol>
        @if (data.ruolo.chiede || data.ruolo.gestisce) {
          <form class="scrivi" (ngSubmit)="scrivi()">
            <mat-form-field class="pieno">
              <mat-label>{{
                data.ruolo.gestisce ? 'Scrivi al cantiere' : "Scrivi all'ufficio"
              }}</mat-label>
              <input
                matInput
                name="msg"
                maxlength="4000"
                [(ngModel)]="messaggio"
                data-testid="messaggio"
              />
            </mat-form-field>
            <button
              mat-icon-button
              type="submit"
              aria-label="Invia il messaggio"
              [disabled]="!messaggio.trim()"
            >
              <mat-icon>send</mat-icon>
            </button>
          </form>
        }
      </section>

      <section>
        <app-attachments
          entityType="quote_requests"
          titolo="Documenti (computo, disegni, schede tecniche, foto)"
          [entityId]="r.id"
          [soloLettura]="!(data.ruolo.chiede || data.ruolo.gestisce)"
        />
      </section>
    </mat-dialog-content>
    <mat-dialog-actions>
      @if (data.ruolo.gestisce) {
        <button mat-button type="button" class="testo-pericolo" (click)="chiudi('elimina')">
          Elimina
        </button>
      }
      <span class="spazio"></span>
      <button mat-flat-button type="button" (click)="chiudi(undefined)">Chiudi</button>
    </mat-dialog-actions>
  `,
  styles: `
    .testa {
      padding-bottom: 8px;
    }
    .codice {
      display: inline-flex;
      align-items: center;
      font: var(--mat-sys-label-large);
      font-variant-numeric: tabular-nums;
      letter-spacing: 0.04em;
      color: var(--mat-sys-on-surface-variant);
    }
    .copia {
      transform: scale(0.8);
    }
    h2 {
      font: var(--mat-sys-headline-small);
      margin: 0;
      overflow-wrap: anywhere;
    }
    .meta {
      display: flex;
      flex-wrap: wrap;
      gap: 4px 16px;
      margin: 6px 0 0;
      font: var(--mat-sys-body-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .meta span {
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
    .meta mat-icon,
    .mini {
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
    .ritardo {
      color: var(--mat-sys-error);
      font-weight: 600;
    }
    .urgente {
      padding: 0 8px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
    }
    section {
      margin-top: 24px;
    }
    h3 {
      font: var(--mat-sys-title-medium);
      margin: 0 0 8px;
    }
    .fascia {
      display: flex;
      align-items: flex-start;
      gap: 12px;
      margin: 16px 0 0;
      padding: 12px 16px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface-container-high);
    }
    .fascia.ordine {
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .errore-tenue {
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
    .azioni {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 16px;
    }
    .pannello {
      margin-top: 12px;
      padding: 16px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface-container);
    }
    .fila {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      gap: 8px;
    }
    .pericolo {
      background: var(--mat-sys-error);
      color: var(--mat-sys-on-error);
    }
    .testo-pericolo {
      color: var(--mat-sys-error);
    }
    .pieno {
      width: 100%;
    }
    .griglia {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 0 16px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font: var(--mat-sys-body-medium);
    }
    th {
      text-align: left;
      font: var(--mat-sys-label-medium);
      color: var(--mat-sys-on-surface-variant);
      padding: 4px 0;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    td {
      padding: 6px 0;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
      vertical-align: top;
    }
    .n {
      text-align: right;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      padding-left: 16px;
    }
    .nota {
      font: var(--mat-sys-body-medium);
      margin: 8px 0 0;
      max-width: 70ch;
    }
    .aziende {
      list-style: none;
      padding: 0;
      margin: 0 0 8px;
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .aziende li {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 2px 4px 2px 12px;
      border-radius: var(--mat-sys-corner-full);
      border: 1px solid var(--mat-sys-outline-variant);
      min-height: 40px;
    }
    .aziende li.vuota {
      border: none;
      padding: 0;
      color: var(--mat-sys-on-surface-variant);
    }
    .badge,
    .adatta {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      padding: 0 8px;
      border-radius: var(--mat-sys-corner-full);
      font: var(--mat-sys-label-small);
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
      white-space: nowrap;
    }
    .badge mat-icon {
      font-size: 14px;
      width: 14px;
      height: 14px;
    }
    .badge.scelta {
      background: var(--mat-sys-primary);
      color: var(--mat-sys-on-primary);
    }
    .adatta {
      margin-left: 8px;
    }
    .offerte {
      list-style: none;
      padding: 0;
      margin: 0 0 12px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .offerta {
      padding: 12px 16px;
      border-radius: var(--mat-sys-corner-medium);
      border: 1px solid var(--mat-sys-outline-variant);
    }
    .offerta.migliore {
      border-color: var(--mat-sys-primary);
    }
    .offerta.scelta {
      border-width: 2px;
      border-color: var(--mat-sys-primary);
      background: var(--mat-sys-surface-container-low);
    }
    .offerta-testa {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .nome {
      font: var(--mat-sys-title-small);
    }
    .importo {
      font: var(--mat-sys-title-medium);
      font-variant-numeric: tabular-nums;
    }
    .spazio {
      flex: 1;
    }
    .sotto {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
      margin: 2px 0 0;
    }
    .prezzi {
      margin-top: 8px;
      font: var(--mat-sys-body-small);
    }
    .aiuto {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
      margin: 0 0 8px;
    }
    .prezzo-riga {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 160px;
      gap: 12px;
      align-items: center;
    }
    .consegna {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px;
    }
    .storia {
      list-style: none;
      padding: 0;
      margin: 0;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .storia li {
      display: flex;
      align-items: baseline;
      gap: 8px;
      flex-wrap: wrap;
    }
    .storia li.messaggio {
      flex-direction: column;
      align-items: flex-start;
      gap: 2px;
      max-width: 85%;
      padding: 8px 12px;
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface-container-high);
    }
    .storia li.messaggio.mio {
      align-self: flex-end;
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
    }
    .storia li.messaggio p {
      margin: 0;
      white-space: pre-wrap;
    }
    .chi {
      font: var(--mat-sys-label-medium);
    }
    .passaggio {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .passaggio mat-icon {
      font-size: 16px;
      width: 16px;
      height: 16px;
    }
    .scrivi {
      display: flex;
      align-items: center;
      gap: 4px;
      margin-top: 12px;
    }
    mat-dialog-actions {
      display: flex;
    }
  `,
})
export class DettaglioRichiestaDialog {
  protected readonly data = inject<DatiDialogoDettaglio>(MAT_DIALOG_DATA);
  private readonly ref = inject(MatDialogRef<DettaglioRichiestaDialog, EsitoDialogoDettaglio>);
  private readonly service = inject(RichiesteOffertaService);
  private readonly clipboard = inject(Clipboard);

  protected readonly euro = euro;
  protected readonly etichettaStato = etichettaStato;
  protected readonly etichettaCategoria = etichettaCategoria;
  protected readonly richiesta = signal<RichiestaOfferta>(this.data.richiesta);
  protected readonly eventi = signal<EventoRichiesta[]>([...this.data.eventi]);
  protected readonly motivo = signal<string | null>(null);
  protected motivoTesto = '';
  protected readonly offerta = signal<OffertaModulo | null>(null);
  protected nuovaAzienda = '';
  protected readonly nuovaAziendaFiltro = signal('');
  protected messaggio = '';
  protected consegna = this.data.richiesta.expectedDelivery ?? '';

  protected readonly ritardo = computed(() => inRitardo(this.richiesta(), this.data.oggi));
  protected readonly lavora = computed(() => modificabile(this.richiesta(), this.ruoloGestore()));
  private readonly ruoloGestore = computed(() => ({
    chiede: false,
    gestisce: this.data.ruolo.gestisce,
  }));
  protected readonly puoModificare = computed(
    () => !this.data.ruolo.gestisce && modificabile(this.richiesta(), this.data.ruolo),
  );
  protected readonly vedeImporti = computed(
    () => this.data.ruolo.chiede || this.data.ruolo.gestisce,
  );
  protected readonly ordinabile = computed(() =>
    ['sent', 'taken', 'requested', 'received'].includes(this.richiesta().status),
  );
  protected readonly offerte = computed(() => offerteInOrdine(this.richiesta()));
  protected readonly storia = computed(() =>
    this.eventi()
      .filter((e) => e.requestId === this.richiesta().id)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
  );
  protected readonly proposte = computed(() => {
    const presenti = new Set(this.richiesta().suppliers.map((a) => chiave(a.name)));
    const testo = chiave(this.nuovaAziendaFiltro());
    return aziendeAdatte(this.richiesta(), this.data.aziende, chiave)
      .filter((p) => !presenti.has(chiave(p.azienda.name)))
      .filter((p) => !testo || chiave(p.azienda.name).includes(testo))
      .slice(0, 20);
  });

  /** Le azioni che il ruolo può fare in questo stato, nell'ordine in cui servono. */
  protected readonly azioni = computed(() => {
    const r = this.richiesta();
    const ruolo = this.data.ruolo;
    const tutte: {
      stato: StatoRichiesta;
      etichetta: string;
      icona: string;
      principale?: boolean;
    }[] = [];
    const avanti = PASSI[indicePasso(r) + 1]?.stato;
    if (r.status === 'rejected' || r.status === 'cancelled') {
      const prima = (r.previousStatus ?? 'sent') as StatoRichiesta;
      if (ammesso(r, prima, ruolo)) {
        tutte.push({ stato: prima, etichetta: 'Riapri', icona: 'replay', principale: true });
      }
      return tutte;
    }
    const nomi: Partial<Record<StatoRichiesta, [string, string]>> = {
      taken: ['Prendi in carico', 'assignment_ind'],
      requested: ['Offerte chieste', 'outgoing_mail'],
      received: ['Offerte ricevute', 'move_to_inbox'],
      arrived: ['Segna come arrivato', 'where_to_vote'],
    };
    if (avanti && avanti !== 'ordered' && nomi[avanti] && ammesso(r, avanti, ruolo)) {
      tutte.push({
        stato: avanti,
        etichetta: nomi[avanti]![0],
        icona: nomi[avanti]![1],
        principale: true,
      });
    }
    if (r.status === 'ordered' && ammesso(r, 'received', ruolo)) {
      tutte.push({
        stato: 'received',
        etichetta: "Annulla l'ordine",
        icona: 'remove_shopping_cart',
      });
    }
    if (r.status === 'arrived' && ammesso(r, 'ordered', ruolo)) {
      tutte.push({ stato: 'ordered', etichetta: 'Non è ancora arrivato', icona: 'undo' });
    }
    if (ammesso(r, 'rejected', ruolo)) {
      tutte.push({ stato: 'rejected', etichetta: 'Respingi', icona: 'block' });
    }
    if (ammesso(r, 'cancelled', ruolo)) {
      tutte.push({ stato: 'cancelled', etichetta: 'Annulla la richiesta', icona: 'undo' });
    }
    return tutte;
  });

  protected copia(codice: string): void {
    this.clipboard.copy(codice);
  }

  protected chiudi(esito: EsitoDialogoDettaglio): void {
    this.ref.close(esito);
  }

  protected giorno(iso: string): string {
    return new Date(`${iso}T00:00:00`).toLocaleDateString('it-IT');
  }

  protected ora(iso: string): string {
    return new Date(iso).toLocaleString('it-IT', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  protected quantita(q: number | null, u: string | null): string {
    return q == null ? '' : `${q.toLocaleString('it-IT')} ${u ?? ''}`.trim();
  }

  protected descrizioneRiga(id: string): string {
    return this.richiesta().lines.find((l) => l.id === id)?.description ?? 'Riga';
  }

  protected unitaRiga(id: string): string {
    return this.richiesta().lines.find((l) => l.id === id)?.unit || 'unità';
  }

  protected icona(stato: string | null): string {
    return (
      {
        sent: 'send',
        taken: 'assignment_ind',
        requested: 'outgoing_mail',
        received: 'move_to_inbox',
        ordered: 'shopping_cart_checkout',
        arrived: 'where_to_vote',
        rejected: 'block',
        cancelled: 'undo',
      }[stato ?? ''] ?? 'circle'
    );
  }

  protected haOfferto(nome: string): boolean {
    const k = chiave(nome);
    return this.richiesta().offers.some((o) => chiave(o.supplierName) === k);
  }

  protected async passa(stato: StatoRichiesta): Promise<void> {
    if (stato === 'rejected') {
      this.motivoTesto = '';
      this.motivo.set('');
      return;
    }
    const r = this.richiesta();
    await this.salva({
      ...datiDi(r),
      status: stato,
      arrivedOn: stato === 'arrived' ? this.data.oggi : r.arrivedOn,
    });
  }

  protected async respingi(): Promise<void> {
    if (!this.motivoTesto.trim()) return;
    await this.salva({
      ...datiDi(this.richiesta()),
      status: 'rejected',
      rejectionReason: this.motivoTesto.trim(),
    });
    this.motivo.set(null);
  }

  protected async aggiungiAzienda(nome: string): Promise<void> {
    const n = (nome ?? '').trim();
    this.nuovaAzienda = '';
    this.nuovaAziendaFiltro.set('');
    const r = this.richiesta();
    if (!n || r.suppliers.some((a) => chiave(a.name) === chiave(n))) return;
    const scheda = this.data.aziende.find((a) => chiave(a.name) === chiave(n));
    await this.salva({
      ...datiDi(r),
      suppliers: [...r.suppliers, { name: scheda?.name ?? n, supplierId: scheda?.id ?? null }],
    });
  }

  protected async togliAzienda(nome: string): Promise<void> {
    const r = this.richiesta();
    await this.salva({ ...datiDi(r), suppliers: r.suppliers.filter((a) => a.name !== nome) });
  }

  protected nuovaOfferta(): void {
    const r = this.richiesta();
    const senza = r.suppliers.find((a) => !this.haOfferto(a.name));
    this.offerta.set({
      id: uuidv7(),
      supplierName: senza?.name ?? '',
      deliveryDate: '',
      notes: '',
      amount: null,
      prezzi: {},
    });
  }

  protected modificaOfferta(o: Offerta): void {
    this.offerta.set({
      id: o.id,
      supplierName: o.supplierName,
      deliveryDate: o.deliveryDate ?? '',
      notes: o.notes ?? '',
      amount: o.lines.length ? null : o.amount,
      prezzi: Object.fromEntries(o.lines.map((p) => [p.lineId, p.unitPrice])),
    });
  }

  protected totaleModulo(f: OffertaModulo): number | null {
    const prezzi = this.richiesta().lines.map((l) => f.prezzi[l.id]);
    if (prezzi.every((p) => p == null || (p as unknown) === '')) return null;
    return totaleOfferta({ ...this.offertaDa(f), amount: null }, this.richiesta().lines);
  }

  private offertaDa(f: OffertaModulo): Offerta {
    const lines = this.richiesta()
      .lines.filter((l) => f.prezzi[l.id] != null && (f.prezzi[l.id] as unknown) !== '')
      .map((l) => ({ lineId: l.id, unitPrice: Number(f.prezzi[l.id]) }));
    return {
      id: f.id,
      supplierName: f.supplierName.trim(),
      deliveryDate: f.deliveryDate || null,
      notes: f.notes.trim() || null,
      amount: lines.length ? null : f.amount == null ? null : Number(f.amount),
      lines,
    };
  }

  protected async salvaOfferta(): Promise<void> {
    const f = this.offerta();
    if (!f || !f.supplierName.trim()) return;
    const r = this.richiesta();
    const nuova = this.offertaDa(f);
    const offers = [...r.offers.filter((o) => o.id !== nuova.id), nuova];
    const suppliers = r.suppliers.some((a) => chiave(a.name) === chiave(nuova.supplierName))
      ? r.suppliers
      : [...r.suppliers, { name: nuova.supplierName, supplierId: null }];
    // La prima offerta registrata porta la richiesta a «Offerte ricevute».
    const status =
      ['sent', 'taken', 'requested'].includes(r.status) && ammesso(r, 'received', this.data.ruolo)
        ? 'received'
        : r.status;
    await this.salva({ ...datiDi(r), offers, suppliers, status });
    this.offerta.set(null);
  }

  protected async togliOfferta(o: Offerta): Promise<void> {
    const r = this.richiesta();
    await this.salva({ ...datiDi(r), offers: r.offers.filter((x) => x.id !== o.id) });
  }

  protected async ordina(o: Offerta): Promise<void> {
    await this.salva({
      ...datiDi(this.richiesta()),
      status: 'ordered',
      chosenOfferId: o.id,
      expectedDelivery: o.deliveryDate,
    });
    this.consegna = this.richiesta().expectedDelivery ?? '';
  }

  protected async aggiornaConsegna(): Promise<void> {
    await this.salva({ ...datiDi(this.richiesta()), expectedDelivery: this.consegna || null });
  }

  protected async scrivi(): Promise<void> {
    const testo = this.messaggio.trim();
    if (!testo) return;
    this.messaggio = '';
    await this.service.scrivi(this.richiesta().id, testo, this.data.io);
    await this.rileggi();
  }

  private async salva(dati: ReturnType<typeof datiDi>): Promise<void> {
    await this.service.save(this.richiesta().id, dati, this.richiesta(), this.data.io);
    await this.rileggi();
  }

  /** Dopo ogni azione: la copia aggiornata (dal server se raggiungibile, altrimenti quella locale). */
  private async rileggi(): Promise<void> {
    const r = await this.service.load();
    const questa = r.richieste.find((x) => x.id === this.richiesta().id);
    if (questa) this.richiesta.set(questa);
    this.eventi.set(r.eventi);
  }
}
