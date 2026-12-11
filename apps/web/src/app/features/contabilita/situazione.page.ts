import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { firstValueFrom } from 'rxjs';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { openConfirm } from '../../shared/dialogo-conferma';
import { euro } from '../../shared/euro';
import { uuidv7 } from '../../shared/uuid';
import {
  CATEGORIE,
  DatiContratto,
  ETICHETTE_CATEGORIA,
  dataIt,
  oggiIso,
} from './contabilita.model';
import { ContabilitaService } from './contabilita.service';
import { CHIAVE_CANTIERE_CONTABILITA } from './costi-industriali.page';
import {
  AllegatiVoceDialog,
  DatiDialogoAllegatiVoce,
  DatiDialogoParametri,
  DatiDialogoRiga,
  EsitoParametri,
  EsitoRiga,
  RigaSituazioneDialog,
  SituazioneParametriDialog,
} from './situazione.dialogs';
import {
  DatiSituazione,
  ETICHETTE_STIMA,
  FigureSituazione,
  RigaSituazione,
  SEZIONI,
  SezioneRiga,
  Situazione,
  andamentoUtile,
  anniDiConfine,
  calcolaSituazione,
  codiceRiga,
  codiceVoce,
  datiSituazione,
  importoStima,
  percentuale,
} from './situazione.model';
import { stampaSituazione } from './stampa-situazione';

/** Voci a cui si appendono allegati per la voce intera (le stesse chiavi accettate dal server). */
const VOCI = ['a1', 'a2', 'a3', 'a4', 'a5', 'p1', 'p1e1', 'p1e2', 'p2', 'p3', 'p4', 'c'];

/**
 * Situazione del cantiere «a tutto il…» (voce 1.17d): contratto e avanzamento, A ricavi, P costi con le rettifiche,
 * spese generali e risultato, con le colonne Contabile e Rettificata. A1, A4 e P1 arrivano dal server (dal vivo in
 * bozza, fotografati alla conferma); il resto sono righe scritte a mano con i loro allegati. Lucchetto con
 * `accounting:approve`, storico con l'andamento dell'utile %, Excel e PDF.
 */
@Component({
  selector: 'app-contabilita-situazione',
  imports: [
    FormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatProgressBarModule,
    MatSelectModule,
    MatTooltipModule,
  ],
  template: `
    <div class="page">
      <div class="page-header">
        <h1>Situazione cantiere</h1>
        <span class="subtitle">Ricavi, costi e utile a tutto il…</span>
        <span class="spacer"></span>
        @if (cantiere() && modifica) {
          <button mat-flat-button (click)="nuova()" data-testid="new-statement">
            <mat-icon>add</mat-icon>Nuova situazione
          </button>
        }
      </div>

      @if (offline()) {
        <p class="avviso" role="status">
          <mat-icon aria-hidden="true">cloud_off</mat-icon>Sei offline: vedi le situazioni e i
          numeri dell'ultimo aggiornamento. Le modifiche partono quando torna la rete.
        </p>
      }

      <mat-form-field subscriptSizing="dynamic" class="cantiere">
        <mat-label>Cantiere</mat-label>
        <mat-select
          [ngModel]="cantiere()"
          (ngModelChange)="scegliCantiere($event)"
          data-testid="site-select"
        >
          @for (c of cantieri(); track c.id) {
            <mat-option [value]="c.id">{{ c.code }} · {{ c.name }}</mat-option>
          }
        </mat-select>
      </mat-form-field>

      @if (caricamento()) {
        <div class="scheletro" aria-busy="true" aria-label="Caricamento della situazione">
          @for (n of [1, 2, 3, 4]; track n) {
            <div aria-hidden="true"><span></span><span></span></div>
          }
        </div>
      } @else if (!cantiere()) {
        <section class="vuoto">
          <mat-icon aria-hidden="true">location_on</mat-icon>
          <h2>Nessun cantiere da mostrare</h2>
          <p>La situazione si fa per cantiere: non ne hai ancora uno assegnato.</p>
        </section>
      } @else if (situazioni().length === 0) {
        <section class="vuoto">
          <mat-icon aria-hidden="true">balance</mat-icon>
          <h2>Nessuna situazione su questo cantiere</h2>
          <p>
            Scegli la data: SAL, accordi bonari e costi industriali fino a quel giorno entrano da
            soli; tu aggiungi lavori non contabilizzati, costi da pervenire e stime.
          </p>
          @if (modifica) {
            <button mat-flat-button (click)="nuova()">
              <mat-icon>add</mat-icon>Fai la prima situazione
            </button>
          }
        </section>
      } @else {
        <section class="storico" aria-labelledby="storico-titolo">
          <h2 id="storico-titolo" class="nascosto">Storico delle situazioni</h2>
          <div class="date" role="group" aria-label="Scegli la situazione">
            @for (s of situazioni(); track s.id) {
              <button
                type="button"
                class="data"
                [class.scelta]="s.id === scelta()?.id"
                [attr.aria-pressed]="s.id === scelta()?.id"
                (click)="scegli(s)"
                [attr.data-testid]="'statement-' + s.asOf"
              >
                <mat-icon aria-hidden="true">{{
                  s.status === 'confirmed' ? 'lock' : 'edit_note'
                }}</mat-icon>
                <span class="quando">{{ dataIt(s.asOf) }}</span>
                <span class="come">{{
                  s.status === 'confirmed' ? utileDi(s) : 'Bozza'
                }}</span>
              </button>
            }
          </div>
          @if (andamento().length > 1) {
            <figure class="grafico">
              <svg
                [attr.viewBox]="'0 0 ' + grafico().w + ' ' + grafico().h"
                preserveAspectRatio="none"
                role="img"
                [attr.aria-label]="grafico().descrizione"
              >
                <line
                  class="zero"
                  x1="0"
                  [attr.x2]="grafico().w"
                  [attr.y1]="grafico().zero"
                  [attr.y2]="grafico().zero"
                />
                <polyline class="linea" [attr.points]="grafico().linea" />
                @for (p of grafico().punti; track p.id) {
                  <circle
                    [class.negativo]="p.valore < 0"
                    [attr.cx]="p.x"
                    [attr.cy]="p.y"
                    r="4"
                  />
                }
              </svg>
              <figcaption>
                <span>Utile % delle situazioni confermate (colonna rettificata)</span>
                <span class="estremi"
                  >{{ dataIt(andamento()[0].asOf) }} →
                  {{ dataIt(andamento()[andamento().length - 1].asOf) }}</span
                >
              </figcaption>
            </figure>
          }
        </section>

        @if (scelta(); as s) {
          <section class="scheda" aria-labelledby="scheda-titolo">
            <header class="testata">
              <div class="titoli">
                <h2 id="scheda-titolo">A tutto il {{ dataIt(s.asOf) }}</h2>
                <p class="meta">
                  @if (s.status === 'confirmed') {
                    <span class="chip bloccata"
                      ><mat-icon aria-hidden="true">lock</mat-icon>Confermata e bloccata</span
                    >
                    @if (s.confirmedAt) {
                      <span>{{ confermataDa(s) }}</span>
                    }
                  } @else {
                    <span class="chip bozza"
                      ><mat-icon aria-hidden="true">edit_note</mat-icon>Bozza</span
                    >
                    @if (figure(); as f) {
                      <span
                        >Numeri automatici aggiornati il
                        {{ quando(f.computedAt) }}{{ figureOffline() ? ' (offline)' : '' }}</span
                      >
                    }
                  }
                </p>
              </div>
              <div class="azioni">
                @if (calcolo()) {
                  <button mat-stroked-button (click)="esportaExcel()" data-testid="export-xlsx">
                    <mat-icon>download</mat-icon>Esporta in Excel
                  </button>
                  <button mat-stroked-button (click)="stampa()">
                    <mat-icon>print</mat-icon>Scarica il PDF
                  </button>
                }
                @if (s.status === 'draft' && modifica) {
                  <button mat-stroked-button (click)="modificaParametri()">
                    <mat-icon>tune</mat-icon>Dati della situazione
                  </button>
                }
                @if (approva) {
                  @if (s.status === 'confirmed') {
                    <button mat-stroked-button (click)="sblocca()" data-testid="statement-unlock">
                      <mat-icon>lock_open</mat-icon>Sblocca
                    </button>
                  } @else {
                    <button
                      mat-flat-button
                      (click)="conferma()"
                      [disabled]="!calcolo()"
                      data-testid="statement-confirm"
                    >
                      <mat-icon>lock</mat-icon>Conferma e blocca
                    </button>
                  }
                }
                @if (s.status === 'draft' && modifica) {
                  <button
                    mat-icon-button
                    class="elimina"
                    (click)="elimina()"
                    matTooltip="Elimina la situazione"
                    aria-label="Elimina la situazione"
                  >
                    <mat-icon>delete</mat-icon>
                  </button>
                }
              </div>
            </header>

            @if (s.status === 'confirmed' && modifica) {
              <p class="avviso">
                <mat-icon aria-hidden="true">info</mat-icon>
                {{
                  approva
                    ? 'I numeri sono quelli del giorno della conferma. Per modificarla, prima sbloccala.'
                    : 'I numeri sono quelli del giorno della conferma. Per modificarla serve che Manager o Amministrazione la sblocchino.'
                }}
              </p>
            }
            @if (figure()?.p1Warnings?.length) {
              <div class="avviso attenzione" role="note">
                <mat-icon aria-hidden="true">warning</mat-icon>
                <div>
                  <strong>Costi industriali incompleti</strong>
                  @for (w of figure()!.p1Warnings; track w) {
                    <span>{{ w }}</span>
                  }
                </div>
              </div>
            }

            @if (!calcolo()) {
              <section class="vuoto piccolo">
                <mat-icon aria-hidden="true">cloud_off</mat-icon>
                <h2>Numeri automatici non ancora disponibili</h2>
                <p>
                  Servono la rete e la situazione salvata sul server: riprova quando sei online.
                </p>
              </section>
            } @else {
              @if (calcolo(); as c) {
                <div class="quadro">
                  <section class="contratto" aria-labelledby="contratto-titolo">
                    <h3 id="contratto-titolo">Contratto e avanzamento</h3>
                    <dl>
                      <div>
                        <dt>Committente</dt>
                        <dd>{{ figure()!.site.client || '—' }}</dd>
                      </div>
                      <div>
                        <dt>Contratto</dt>
                        <dd>{{ euro(c.contratto) }}</dd>
                      </div>
                      <div>
                        <dt>Perizie e varianti</dt>
                        <dd>{{ euro(c.perizie) }}</dd>
                      </div>
                      <div>
                        <dt>Totale appalto</dt>
                        <dd>{{ euro(c.totaleAppalto) }}</dd>
                      </div>
                      <div>
                        <dt>Quota impresa ({{ c.quotaPct }} %)</dt>
                        <dd>{{ euro(c.quotaImpresa) }}</dd>
                      </div>
                      <div>
                        <dt>Anticipazione</dt>
                        <dd>{{ euro(c.anticipazione) }}</dd>
                      </div>
                      <div>
                        <dt>Lavori eseguiti</dt>
                        <dd>{{ euro(c.lavoriEseguiti) }}</dd>
                      </div>
                      <div>
                        <dt>Da eseguire</dt>
                        <dd>{{ euro(c.daEseguire) }}</dd>
                      </div>
                    </dl>
                    <div class="avanzamento">
                      <span class="etichetta"
                        >Avanzamento <strong>{{ percentuale(c.avanzamento * 100) }}</strong></span
                      >
                      <mat-progress-bar
                        mode="determinate"
                        [value]="c.avanzamento * 100"
                        aria-label="Avanzamento dei lavori sulla quota impresa"
                      />
                      <span class="nota">Lavori eseguiti sulla quota impresa: pesa sulle rettifiche</span>
                    </div>
                  </section>

                  <section class="risultato" aria-labelledby="risultato-titolo">
                    <h3 id="risultato-titolo">Risultato</h3>
                    <div class="colonne-risultato">
                      @for (col of colonne; track col.chiave) {
                        <div class="col" [class.perdita]="c[col.chiave].utile < 0">
                          <span class="etichetta">{{ col.etichetta }}</span>
                          <span class="esito">{{
                            c[col.chiave].utile < 0 ? 'Perdita' : 'Utile'
                          }}</span>
                          <span class="cifra">{{ euro(c[col.chiave].utile) }}</span>
                          <span class="pct">{{ percentuale(c[col.chiave].utilePct) }} sui ricavi</span>
                          <span class="margine"
                            >Margine industriale {{ euro(c[col.chiave].margine) }} ·
                            {{ percentuale(c[col.chiave].marginePct) }}</span
                          >
                        </div>
                      }
                    </div>
                    <p class="gara">
                      Utile di gara:
                      <strong>{{ c.utileGara == null ? 'non indicato' : euro(c.utileGara) }}</strong>
                      @if (c.utileGara != null) {
                        · scarto {{ euro(c.rettificata.utile - c.utileGara) }}
                      }
                    </p>
                  </section>
                </div>

                <div class="legenda" aria-label="Legenda">
                  <span><mat-icon aria-hidden="true">auto_mode</mat-icon>Automatico</span>
                  <span><mat-icon aria-hidden="true">edit</mat-icon>A mano</span>
                  <span><span class="chip stima">Stima</span>da verificare</span>
                </div>

                <div class="tabella" role="region" aria-label="Sintesi della situazione" tabindex="0">
                  <table class="sintesi">
                    <thead>
                      <tr>
                        <th scope="col">Voce</th>
                        <th scope="col" class="n">Contabile</th>
                        <th scope="col" class="n">Rettificata</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr class="gruppo">
                        <th scope="rowgroup" colspan="3">A · Attività e ricavi</th>
                      </tr>
                      <ng-container
                        *ngTemplateOutlet="voceAuto; context: { voce: 'a1', titolo: 'A1 Lavori eseguiti e contabilizzati', valore: c.a1 }"
                      />
                      @for (r of figure()!.a1Rows; track r.id) {
                        <tr class="det auto">
                          <td>
                            SAL n. {{ r.number }} del {{ dataIt(r.date) }}
                            @if (r.economyLists) {
                              <span class="sotto">con liste in economia {{ euro(r.economyLists) }}</span>
                            }
                          </td>
                          <td class="n">{{ euro(r.total) }}</td>
                          <td class="n">{{ euro(r.total) }}</td>
                        </tr>
                      }
                      @for (sez of ['a2', 'a3']; track sez) {
                        <ng-container *ngTemplateOutlet="voceMano; context: { sez: sez, valore: c[$any(sez)] }" />
                      }
                      <ng-container
                        *ngTemplateOutlet="voceAuto; context: { voce: 'a4', titolo: 'A4 Riserve, maggiori oneri, caro prezzi', valore: c.a4, mano: 'a4' }"
                      />
                      @for (a of figure()!.a4Rows; track a.id) {
                        <tr class="det auto">
                          <td>Accordo bonario n. {{ a.number }} del {{ dataIt(a.date) }}</td>
                          <td class="n">{{ euro(a.amount) }}</td>
                          <td class="n">{{ euro(a.amount) }}</td>
                        </tr>
                      }
                      @if (figure()!.openReservesRequested) {
                        <tr class="det info">
                          <td colspan="3">
                            Riserve ancora aperte: richiesti
                            {{ euro(figure()!.openReservesRequested) }}. La stima di quanto si
                            recupera va in una riga a mano.
                          </td>
                        </tr>
                      }
                      <ng-container *ngTemplateOutlet="righeMano; context: { sez: 'a4' }" />
                      <ng-container *ngTemplateOutlet="voceMano; context: { sez: 'a5', valore: c.a5 }" />
                      <tr class="totale">
                        <th scope="row">TOT A</th>
                        <td class="n">{{ euro(c.contabile.totA) }}</td>
                        <td class="n">{{ euro(c.rettificata.totA) }}</td>
                      </tr>

                      <tr class="gruppo">
                        <th scope="rowgroup" colspan="3">P · Passività e costi</th>
                      </tr>
                      <ng-container
                        *ngTemplateOutlet="voceAuto; context: { voce: 'p1', titolo: 'P1 Costi industriali', valore: c.p1 }"
                      />
                      @for (cat of categorie; track cat) {
                        @if (figure()!.p1ByCategory[cat]) {
                          <tr class="det auto">
                            <td>{{ etichetteCategoria[cat] }}</td>
                            <td class="n">{{ euro(figure()!.p1ByCategory[cat]) }}</td>
                            <td class="n">{{ euro(figure()!.p1ByCategory[cat]) }}</td>
                          </tr>
                        }
                      }
                      <ng-container
                        *ngTemplateOutlet="voceMano; context: { sez: 'p1e1', valore: null, rettifica: c.rettificaE1 }"
                      />
                      <ng-container
                        *ngTemplateOutlet="voceMano; context: { sez: 'p1e2', valore: null, rettifica: c.rettificaE2 }"
                      />
                      @for (sez of ['p2', 'p3', 'p4']; track sez) {
                        <ng-container *ngTemplateOutlet="voceMano; context: { sez: sez, valore: c[$any(sez)] }" />
                      }
                      <tr class="totale">
                        <th scope="row">TOT P</th>
                        <td class="n">{{ euro(c.contabile.totP) }}</td>
                        <td class="n">{{ euro(c.rettificata.totP) }}</td>
                      </tr>

                      <tr class="gruppo">
                        <th scope="rowgroup" colspan="3">C · Spese generali e risultato</th>
                      </tr>
                      <tr class="voce">
                        <th scope="row">
                          <span class="nome">C Spese generali</span>
                          <span class="sotto"
                            >{{
                              s.overheadPeriods.length
                                ? periodiSg(s)
                                : 'SG del cantiere ' + percentuale(figure()!.site.overheadPct ?? 0)
                            }}
                            · media {{ percentuale(c.contabile.sgPct, 2) }}</span
                          >
                        </th>
                        <td class="n">{{ euro(c.contabile.sg) }}</td>
                        <td class="n">{{ euro(c.rettificata.sg) }}</td>
                      </tr>
                      <tr class="totale">
                        <th scope="row">TOT D · Totale costi</th>
                        <td class="n">{{ euro(c.contabile.totD) }}</td>
                        <td class="n">{{ euro(c.rettificata.totD) }}</td>
                      </tr>
                      <tr class="totale risultato-riga">
                        <th scope="row">TOT E · Utile o perdita</th>
                        <td class="n" [class.negativo]="c.contabile.utile < 0">
                          {{ euro(c.contabile.utile) }}
                          <span class="sotto">{{ percentuale(c.contabile.utilePct) }}</span>
                        </td>
                        <td class="n" [class.negativo]="c.rettificata.utile < 0">
                          {{ euro(c.rettificata.utile) }}
                          <span class="sotto">{{ percentuale(c.rettificata.utilePct) }}</span>
                        </td>
                      </tr>
                      <tr class="voce">
                        <th scope="row"><span class="nome">Margine industriale (A − P)</span></th>
                        <td class="n">
                          {{ euro(c.contabile.margine) }}
                          <span class="sotto">{{ percentuale(c.contabile.marginePct) }}</span>
                        </td>
                        <td class="n">
                          {{ euro(c.rettificata.margine) }}
                          <span class="sotto">{{ percentuale(c.rettificata.marginePct) }}</span>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              }
            }
          </section>

          <ng-template #voceAuto let-voce="voce" let-titolo="titolo" let-valore="valore" let-mano="mano">
            <tr class="voce">
              <th scope="row">
                <span class="nome">{{ titolo }}</span>
                <span class="tipo auto"
                  ><mat-icon aria-hidden="true">auto_mode</mat-icon>{{
                    mano ? 'automatico più righe a mano' : 'automatico'
                  }}</span
                >
                <span class="strumenti">
                  <button
                    mat-icon-button
                    (click)="allegatiVoce(voce, titolo)"
                    [matTooltip]="'Allegati · ' + codiceVoce(codice(), voce)"
                    [attr.aria-label]="'Allegati di ' + titolo"
                  >
                    <mat-icon>attach_file</mat-icon>
                  </button>
                  @if (mano && puoScrivere()) {
                    <button
                      mat-icon-button
                      (click)="apriRiga(mano)"
                      [matTooltip]="'Aggiungi una stima'"
                      [attr.aria-label]="'Aggiungi una riga a ' + titolo"
                    >
                      <mat-icon>add</mat-icon>
                    </button>
                  }
                </span>
              </th>
              <td class="n">{{ euro(valore) }}</td>
              <td class="n">{{ euro(valore) }}</td>
            </tr>
          </ng-template>

          <ng-template #voceMano let-sez="sez" let-valore="valore" let-rettifica="rettifica">
            <tr class="voce">
              <th scope="row">
                <span class="nome">{{ sezioni[$any(sez)].titolo }}</span>
                <span class="tipo"><mat-icon aria-hidden="true">edit</mat-icon>a mano</span>
                <span class="strumenti">
                  <button
                    mat-icon-button
                    (click)="allegatiVoce(sez, sezioni[$any(sez)].titolo)"
                    [matTooltip]="'Allegati · ' + codiceVoce(codice(), sez)"
                    [attr.aria-label]="'Allegati di ' + sezioni[$any(sez)].titolo"
                  >
                    <mat-icon>attach_file</mat-icon>
                  </button>
                  @if (puoScrivere()) {
                    <button
                      mat-icon-button
                      (click)="apriRiga(sez)"
                      matTooltip="Aggiungi una riga"
                      [attr.aria-label]="'Aggiungi una riga a ' + sezioni[$any(sez)].titolo"
                      [attr.data-testid]="'add-row-' + sez"
                    >
                      <mat-icon>add</mat-icon>
                    </button>
                  }
                </span>
              </th>
              @if (rettifica === undefined) {
                <td class="n">{{ euro(valore) }}</td>
                <td class="n">{{ euro(valore) }}</td>
              } @else {
                <td class="n vuota" aria-label="non si applica">—</td>
                <td class="n">{{ euro(rettifica) }}</td>
              }
            </tr>
            <ng-container *ngTemplateOutlet="righeMano; context: { sez: sez, rettifica: rettifica !== undefined }" />
          </ng-template>

          <ng-template #righeMano let-sez="sez" let-rettifica="rettifica">
            @for (r of righeDi(sez); track r.id; let i = $index) {
              <tr class="det mano" [class.stima]="r.estimateState === 'estimate'">
                <td [attr.colspan]="rettifica ? 2 : 1">
                  <button type="button" class="apri" (click)="apriRiga(sez, r)">
                    <span class="desc">{{ r.description }}</span>
                    <span class="sotto">
                      {{ codiceRiga(codice(), sez, i) }}
                      @if (r.supplier) {
                        · {{ r.supplier }}
                      }
                      @if (r.invoiceNumber) {
                        · fatt. {{ r.invoiceNumber }}
                      }
                      @if (r.days != null && r.dailyRate != null) {
                        · {{ r.quantityA ?? 1 }} × {{ r.quantityB ?? 1 }} × {{ r.days }} gg ×
                        {{ euro(r.dailyRate) }}
                      }
                      @if (rettifica) {
                        · base {{ euro(importoStima(r)) }}
                      }
                    </span>
                  </button>
                  @if (r.estimateState) {
                    <span class="chip" [class.stima]="r.estimateState === 'estimate'">{{
                      etichetteStima[r.estimateState]
                    }}</span>
                  }
                </td>
                @if (!rettifica) {
                  <td class="n">{{ euro(importoStima(r)) }}</td>
                  <td class="n">{{ euro(importoStima(r)) }}</td>
                } @else {
                  <td class="n sotto">{{ sez === 'p1e1' ? '− ' : '+ ' }}quota in %</td>
                }
              </tr>
            }
          </ng-template>
        }
      }
    </div>
  `,
  styles: `
    .spacer {
      flex: 1;
    }
    .nascosto {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
    .avviso {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      padding: 10px 16px;
      margin: 0 0 16px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface-container-high);
      color: var(--mat-sys-on-surface-variant);
    }
    .avviso.attenzione {
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
    .avviso.attenzione div {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .cantiere {
      display: block;
      width: 340px;
      max-width: 100%;
      margin-bottom: 20px;
    }
    .storico {
      display: flex;
      flex-wrap: wrap;
      align-items: stretch;
      gap: 16px 24px;
      margin-bottom: 24px;
    }
    .date {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      flex: 1 1 360px;
      align-content: flex-start;
    }
    .data {
      display: grid;
      grid-template-columns: auto auto;
      grid-template-areas: 'icona quando' 'icona come';
      column-gap: 8px;
      align-items: center;
      min-height: 52px;
      padding: 6px 14px 6px 10px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface);
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
      transition: background-color 150ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    .data:hover {
      background: var(--mat-sys-surface-container-low);
    }
    .data:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 2px;
    }
    .data.scelta {
      border-color: var(--mat-sys-primary);
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
    }
    .data mat-icon {
      grid-area: icona;
      font-size: 20px;
      width: 20px;
      height: 20px;
    }
    .quando {
      grid-area: quando;
      font: var(--mat-sys-title-small);
      font-variant-numeric: tabular-nums;
    }
    .come {
      grid-area: come;
      font: var(--mat-sys-label-small);
      font-variant-numeric: tabular-nums;
      opacity: 0.85;
    }
    .grafico {
      flex: 0 1 340px;
      margin: 0;
      padding: 10px 14px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface);
    }
    .grafico svg {
      display: block;
      width: 100%;
      height: 64px;
      overflow: visible;
    }
    .grafico .zero {
      stroke: var(--mat-sys-outline-variant);
      stroke-dasharray: 3 3;
      vector-effect: non-scaling-stroke;
    }
    .grafico .linea {
      fill: none;
      stroke: var(--mat-sys-primary);
      stroke-width: 2;
      vector-effect: non-scaling-stroke;
    }
    .grafico circle {
      fill: var(--mat-sys-primary);
      stroke: var(--mat-sys-surface);
      stroke-width: 2;
      vector-effect: non-scaling-stroke;
    }
    .grafico circle.negativo {
      fill: var(--mat-sys-error);
    }
    .grafico figcaption {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 4px 12px;
      margin-top: 6px;
      font: var(--mat-sys-label-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .estremi {
      font-variant-numeric: tabular-nums;
    }
    .testata {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px 24px;
      margin-bottom: 16px;
    }
    .testata h2 {
      margin: 0 0 6px;
      font: var(--mat-sys-headline-small);
    }
    .meta {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px 12px;
      margin: 0;
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .azioni {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }
    .elimina {
      color: var(--mat-sys-error);
    }
    .chip {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 10px 2px 8px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-surface-container-high);
      color: var(--mat-sys-on-surface);
      font: var(--mat-sys-label-small);
      white-space: nowrap;
    }
    .chip mat-icon {
      font-size: 14px;
      width: 14px;
      height: 14px;
    }
    .chip.bloccata {
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
    }
    .chip.bozza,
    .chip.stima {
      background: var(--mat-sys-tertiary);
      color: var(--mat-sys-on-tertiary);
    }
    .quadro {
      display: grid;
      grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr);
      gap: 16px;
      margin-bottom: 16px;
    }
    .quadro > section {
      padding: 16px 20px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface);
    }
    .quadro h3 {
      margin: 0 0 12px;
      font: var(--mat-sys-title-medium);
    }
    dl {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 10px 24px;
      margin: 0 0 16px;
    }
    dl div {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }
    dt {
      font: var(--mat-sys-label-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    dd {
      margin: 0;
      font: var(--mat-sys-title-small);
      font-variant-numeric: tabular-nums;
      overflow-wrap: anywhere;
    }
    .avanzamento {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .etichetta {
      font: var(--mat-sys-label-large);
    }
    .nota {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .risultato {
      display: flex;
      flex-direction: column;
    }
    .colonne-risultato {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 12px;
      flex: 1;
    }
    .col {
      display: flex;
      flex-direction: column;
      gap: 2px;
      padding: 14px 16px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface-container);
    }
    .col:last-child {
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .col .etichetta {
      font: var(--mat-sys-label-medium);
      opacity: 0.85;
    }
    .esito {
      margin-top: 6px;
      font: var(--mat-sys-label-large);
    }
    .cifra {
      font: var(--mat-sys-headline-small);
      font-variant-numeric: tabular-nums;
      overflow-wrap: anywhere;
    }
    .pct {
      font: var(--mat-sys-title-small);
      font-variant-numeric: tabular-nums;
    }
    .margine {
      margin-top: 8px;
      font: var(--mat-sys-body-small);
      font-variant-numeric: tabular-nums;
      opacity: 0.85;
    }
    .col.perdita .esito,
    .col.perdita .cifra,
    .col.perdita .pct {
      color: var(--mat-sys-error);
    }
    .col.perdita {
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
    .col.perdita .esito,
    .col.perdita .cifra,
    .col.perdita .pct {
      color: var(--mat-sys-on-error-container);
    }
    .gara {
      margin: 12px 0 0;
      font: var(--mat-sys-body-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .gara strong {
      color: var(--mat-sys-on-surface);
      font-variant-numeric: tabular-nums;
    }
    .legenda {
      display: flex;
      flex-wrap: wrap;
      gap: 6px 20px;
      margin: 0 0 8px;
      font: var(--mat-sys-label-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .legenda > span {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .legenda mat-icon {
      font-size: 16px;
      width: 16px;
      height: 16px;
    }
    .tabella {
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface);
      overflow-x: auto;
    }
    .tabella:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 2px;
    }
    .sintesi {
      width: 100%;
      border-collapse: collapse;
      font: var(--mat-sys-body-medium);
    }
    .sintesi th,
    .sintesi td {
      padding: 8px 16px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
      text-align: left;
      vertical-align: middle;
    }
    .sintesi thead th {
      position: sticky;
      top: 0;
      background: var(--mat-sys-surface-container-low);
      font: var(--mat-sys-label-large);
      color: var(--mat-sys-on-surface-variant);
    }
    .sintesi .n {
      width: 1%;
      text-align: right;
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
    }
    .gruppo th {
      padding-top: 18px;
      background: var(--mat-sys-surface-container-low);
      font: var(--mat-sys-title-small);
      color: var(--mat-sys-primary);
    }
    .voce th {
      font-weight: 500;
    }
    .voce th > span {
      vertical-align: middle;
    }
    .voce .nome {
      margin-right: 8px;
    }
    .tipo {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      font: var(--mat-sys-label-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .tipo mat-icon {
      font-size: 14px;
      width: 14px;
      height: 14px;
    }
    .strumenti {
      display: inline-flex;
      margin-left: 4px;
    }
    .strumenti button {
      --mat-icon-button-state-layer-size: 32px;
      width: 32px;
      height: 32px;
      padding: 4px;
    }
    .strumenti mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
    .voce .n {
      font-weight: 500;
    }
    .det td {
      padding-top: 6px;
      padding-bottom: 6px;
      font: var(--mat-sys-body-small);
    }
    .det td:first-child {
      padding-left: 36px;
    }
    .det.auto td {
      color: var(--mat-sys-on-surface-variant);
      background: var(--mat-sys-surface-container-lowest);
    }
    .det.info td {
      color: var(--mat-sys-on-surface-variant);
      font-style: italic;
    }
    .det.mano td:first-child {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .det.stima td {
      background: color-mix(in srgb, var(--mat-sys-tertiary) 14%, transparent);
    }
    .apri {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
      padding: 2px 0;
      border: 0;
      background: none;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    .apri:hover .desc {
      text-decoration: underline;
      text-underline-offset: 3px;
    }
    .apri:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 2px;
      border-radius: var(--mat-sys-corner-extra-small);
    }
    .desc {
      font: var(--mat-sys-body-medium);
      color: var(--mat-sys-on-surface);
    }
    .sotto {
      display: block;
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .vuota {
      color: var(--mat-sys-on-surface-variant);
    }
    .totale th,
    .totale td {
      font: var(--mat-sys-title-small);
      font-variant-numeric: tabular-nums;
      background: var(--mat-sys-surface-container);
    }
    .risultato-riga th,
    .risultato-riga td {
      font: var(--mat-sys-title-medium);
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .risultato-riga td.negativo {
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
    .risultato-riga .sotto {
      color: inherit;
      opacity: 0.85;
    }
    .sintesi tbody tr:last-child > * {
      border-bottom: 0;
    }
    .scheletro div {
      display: flex;
      justify-content: space-between;
      padding: 22px 20px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .scheletro span {
      width: 30%;
      height: 14px;
      border-radius: var(--mat-sys-corner-small);
      background: linear-gradient(
        90deg,
        var(--mat-sys-surface-container) 25%,
        var(--mat-sys-surface-container-high) 50%,
        var(--mat-sys-surface-container) 75%
      );
      background-size: 200% 100%;
      animation: luccica 1.4s linear infinite;
    }
    .scheletro span + span {
      width: 12%;
    }
    @keyframes luccica {
      to {
        background-position: -200% 0;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .scheletro span {
        animation: none;
      }
      .data {
        transition: none;
      }
    }
    .vuoto {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
      padding: 64px 24px;
      text-align: center;
      border: 1px dashed var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
      color: var(--mat-sys-on-surface-variant);
    }
    .vuoto.piccolo {
      padding: 32px 24px;
    }
    .vuoto mat-icon {
      font-size: 40px;
      width: 40px;
      height: 40px;
      color: var(--mat-sys-primary);
    }
    .vuoto h2 {
      margin: 0;
      font: var(--mat-sys-title-medium);
      color: var(--mat-sys-on-surface);
    }
    .vuoto p {
      margin: 0 0 8px;
      max-width: 56ch;
    }
    @media (max-width: 900px) {
      .quadro {
        grid-template-columns: minmax(0, 1fr);
      }
      .grafico {
        flex-basis: 100%;
      }
      .date {
        flex-wrap: nowrap;
        overflow-x: auto;
        scrollbar-width: none;
        padding-bottom: 2px;
      }
      .data {
        flex: 0 0 auto;
      }
      .sintesi th,
      .sintesi td {
        padding: 8px 10px;
      }
      .det td:first-child {
        padding-left: 18px;
      }
      .tipo {
        display: none;
      }
      .cifra {
        font: var(--mat-sys-title-large);
      }
    }
  `,
})
export class SituazionePage implements OnInit {
  private readonly service = inject(ContabilitaService);
  private readonly profile = inject(ProfiloService);
  private readonly dialog = inject(MatDialog);
  private readonly snack = inject(MatSnackBar);

  protected readonly euro = euro;
  protected readonly dataIt = dataIt;
  protected readonly percentuale = percentuale;
  protected readonly codiceRiga = codiceRiga;
  protected readonly codiceVoce = codiceVoce;
  protected readonly importoStima = importoStima;
  protected readonly sezioni = SEZIONI;
  protected readonly etichetteStima = ETICHETTE_STIMA;
  protected readonly etichetteCategoria = ETICHETTE_CATEGORIA;
  protected readonly categorie = CATEGORIE;
  protected readonly colonne = [
    { chiave: 'contabile' as const, etichetta: 'Contabile' },
    { chiave: 'rettificata' as const, etichetta: 'Rettificata (con p1e1 e p1e2)' },
  ];
  protected readonly modifica = this.profile.hasPermission('contabilita-situazione:edit');
  protected readonly approva = this.profile.hasPermission('accounting:approve');

  protected readonly caricamento = signal(true);
  protected readonly offline = signal(false);
  protected readonly cantieri = signal<DatiContratto[]>([]);
  protected readonly cantiere = signal('');
  protected readonly situazioni = signal<Situazione[]>([]);
  private readonly sceltaId = signal('');
  protected readonly figure = signal<FigureSituazione | null>(null);
  protected readonly figureOffline = signal(false);

  protected readonly scelta = computed(
    () => this.situazioni().find((s) => s.id === this.sceltaId()) ?? this.situazioni()[0] ?? null,
  );

  protected readonly calcolo = computed(() => {
    const s = this.scelta();
    const f = this.figure();
    return s && f ? calcolaSituazione(s, f) : null;
  });

  protected readonly puoScrivere = computed(
    () => this.modifica && this.scelta()?.status === 'draft',
  );

  protected readonly andamento = computed(() => andamentoUtile(this.situazioni()));

  /** Piccolo grafico dell'utile %: una linea con un punto per situazione confermata, la linea dello zero tratteggiata. */
  protected readonly grafico = computed(() => {
    const dati = this.andamento();
    const w = 300;
    const h = 64;
    const valori = dati.map((d) => d.pct ?? 0);
    const max = Math.max(1, ...valori);
    const min = Math.min(0, ...valori);
    const y = (v: number) => 6 + ((max - v) / (max - min || 1)) * (h - 12);
    const x = (i: number) => (dati.length === 1 ? w / 2 : 6 + (i * (w - 12)) / (dati.length - 1));
    const punti = dati.map((d, i) => ({ id: d.id, x: x(i), y: y(d.pct ?? 0), valore: d.pct ?? 0 }));
    return {
      w,
      h,
      zero: y(0),
      punti,
      linea: punti.map((p) => `${p.x},${p.y}`).join(' '),
      descrizione:
        'Andamento dell’utile %: ' +
        dati.map((d) => `${dataIt(d.asOf)} ${percentuale(d.pct)}`).join(', '),
    };
  });

  async ngOnInit(): Promise<void> {
    try {
      const cantieri = await this.service.datiContratto();
      const aperti = cantieri.filter((c) => c.status !== 'closed');
      this.cantieri.set(aperti);
      const ricordato = localStorage.getItem(CHIAVE_CANTIERE_CONTABILITA);
      this.cantiere.set((aperti.find((c) => c.id === ricordato) ?? aperti[0])?.id ?? '');
      if (this.cantiere()) await this.ricarica();
    } finally {
      this.caricamento.set(false);
    }
  }

  protected async scegliCantiere(id: string): Promise<void> {
    this.cantiere.set(id);
    this.sceltaId.set('');
    localStorage.setItem(CHIAVE_CANTIERE_CONTABILITA, id);
    this.caricamento.set(true);
    try {
      await this.ricarica();
    } finally {
      this.caricamento.set(false);
    }
  }

  protected async scegli(s: Situazione): Promise<void> {
    this.sceltaId.set(s.id);
    await this.caricaFigure();
  }

  private async ricarica(): Promise<void> {
    const r = await this.service.situazioni(this.cantiere());
    this.situazioni.set(r.situazioni);
    this.offline.set(r.offline);
    await this.caricaFigure();
  }

  /** Numeri automatici: la fotografia se confermata, altrimenti il calcolo del server fino alla data. */
  private async caricaFigure(): Promise<void> {
    const s = this.scelta();
    if (!s) {
      this.figure.set(null);
      return;
    }
    if (s.status === 'confirmed' && s.snapshot) {
      this.figure.set(s.snapshot);
      this.figureOffline.set(false);
      return;
    }
    const r = await this.service.figure(s.siteId, s.asOf, anniDiConfine(s.overheadPeriods));
    this.figure.set(r.figure);
    this.figureOffline.set(r.offline);
  }

  protected codice(): string {
    return (
      this.figure()?.site.code ??
      this.cantieri().find((c) => c.id === this.cantiere())?.code ??
      'cantiere'
    );
  }

  protected righeDi(sez: SezioneRiga): RigaSituazione[] {
    return this.scelta()?.rows.filter((r) => r.section === sez) ?? [];
  }

  protected utileDi(s: Situazione): string {
    return s.snapshot ? `utile ${percentuale(calcolaSituazione(s, s.snapshot).rettificata.utilePct)}` : '';
  }

  protected periodiSg(s: Situazione): string {
    return s.overheadPeriods
      .map((p) => `${p.label || (p.toYear ? 'fino al ' + p.toYear : 'dopo')} ${percentuale(p.pct)}`)
      .join(', ');
  }

  protected confermataDa(s: Situazione): string {
    const e = [...s.log].reverse().find((x) => x.action === 'confirmed');
    return `da ${e?.byName ?? 'utente'} il ${this.quando(s.confirmedAt!)}`;
  }

  protected quando(iso: string): string {
    return new Date(iso).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' });
  }

  // ---- Modifiche ------------------------------------------------------------------------------------------------

  private async salva(dati: DatiSituazione, messaggio: string, esistente = this.scelta()): Promise<void> {
    const s = await this.service.salvaSituazione(esistente, dati, esistente?.id ?? uuidv7());
    this.situazioni.update((tutte) =>
      [...tutte.filter((x) => x.id !== s.id), s].sort((a, b) => b.asOf.localeCompare(a.asOf)),
    );
    this.sceltaId.set(s.id);
    this.snack.open(messaggio, undefined, { duration: 3000 });
    // Il server risponde con la nuova versione (e, alla conferma, con la fotografia dei numeri).
    await new Promise((r) => setTimeout(r, 300));
    await this.ricarica();
  }

  protected async nuova(): Promise<void> {
    const ultima = this.situazioni()[0];
    const contratto = this.cantieri().find((c) => c.id === this.cantiere());
    const esito = await this.parametri({
      nuova: true,
      asOf: fineMesePrecedente(),
      companySharePct: ultima?.companySharePct ?? 100,
      variations: ultima?.variations ?? 0,
      advance: ultima?.advance ?? 0,
      bidProfit: ultima?.bidProfit ?? null,
      overheadPeriods: ultima?.overheadPeriods ?? [],
      sgCantiere: contratto?.overheadPct ?? null,
    });
    if (!esito) return;
    const dati: DatiSituazione = {
      ...esito,
      siteId: this.cantiere(),
      itemIds: Object.fromEntries(VOCI.map((v) => [v, uuidv7()])),
      status: 'draft',
      rows: [],
    };
    await this.salva(dati, 'Situazione creata', null);
  }

  protected async modificaParametri(): Promise<void> {
    const s = this.scelta();
    if (!s) return;
    const esito = await this.parametri({
      nuova: false,
      asOf: s.asOf,
      companySharePct: s.companySharePct,
      variations: s.variations,
      advance: s.advance,
      bidProfit: s.bidProfit,
      overheadPeriods: s.overheadPeriods,
      sgCantiere: this.cantieri().find((c) => c.id === s.siteId)?.overheadPct ?? null,
    });
    if (!esito) return;
    await this.salva({ ...datiSituazione(s), ...esito }, 'Situazione salvata');
  }

  private async parametri(data: DatiDialogoParametri): Promise<EsitoParametri | undefined> {
    const ref = this.dialog.open<SituazioneParametriDialog, DatiDialogoParametri, EsitoParametri>(
      SituazioneParametriDialog,
      { data, width: '720px', maxWidth: '96vw' },
    );
    return firstValueFrom(ref.afterClosed());
  }

  protected async apriRiga(sezione: SezioneRiga, riga?: RigaSituazione): Promise<void> {
    const s = this.scelta();
    if (!s) return;
    const righe = s.rows.filter((r) => r.section === sezione);
    const indice = riga ? righe.findIndex((r) => r.id === riga.id) : righe.length;
    const ref = this.dialog.open<RigaSituazioneDialog, DatiDialogoRiga, EsitoRiga>(
      RigaSituazioneDialog,
      {
        data: {
          sezione,
          riga,
          codice: codiceRiga(this.codice(), sezione, indice),
          sola: !this.puoScrivere(),
        },
        width: '760px',
        maxWidth: '96vw',
      },
    );
    const esito = await firstValueFrom(ref.afterClosed());
    if (!esito) return;
    const dati = datiSituazione(s);
    if (esito.azione === 'elimina' && riga) {
      dati.rows = dati.rows.filter((r) => r.id !== riga.id);
      await this.salva(dati, 'Riga tolta');
    } else if (esito.azione === 'salva') {
      dati.rows = riga
        ? dati.rows.map((r) => (r.id === riga.id ? esito.riga : r))
        : [...dati.rows, esito.riga];
      await this.salva(dati, 'Riga salvata');
    }
  }

  protected allegatiVoce(voce: string, titolo: string): void {
    const s = this.scelta();
    const id = s?.itemIds[voce];
    if (!s || !id) return;
    this.dialog.open<AllegatiVoceDialog, DatiDialogoAllegatiVoce>(AllegatiVoceDialog, {
      data: { titolo: `Allegati · ${titolo}`, codice: codiceVoce(this.codice(), voce), entityId: id },
      width: '640px',
      maxWidth: '96vw',
    });
  }

  protected async conferma(): Promise<void> {
    const s = this.scelta();
    if (!s) return;
    const ok = await openConfirm(this.dialog, {
      title: `Confermare la situazione al ${dataIt(s.asOf)}?`,
      message:
        'SAL, accordi bonari e costi industriali vengono fotografati come sono adesso e la situazione si blocca: ' +
        'non cambia più finché non la si sblocca, e finisce nello storico.',
      confirm: 'Conferma e blocca',
    });
    if (!ok) return;
    await this.salva({ ...datiSituazione(s), status: 'confirmed' }, 'Situazione confermata e bloccata');
  }

  protected async sblocca(): Promise<void> {
    const s = this.scelta();
    if (!s) return;
    const ok = await openConfirm(this.dialog, {
      title: 'Sbloccare la situazione?',
      message:
        'La fotografia dei numeri si perde: in bozza SAL, accordi e costi si ricalcolano fino alla data.',
      confirm: 'Sblocca',
    });
    if (!ok) return;
    await this.salva({ ...datiSituazione(s), status: 'draft' }, 'Situazione sbloccata');
  }

  protected async elimina(): Promise<void> {
    const s = this.scelta();
    if (!s) return;
    const ok = await openConfirm(this.dialog, {
      title: `Eliminare la situazione al ${dataIt(s.asOf)}?`,
      message: 'Le righe scritte a mano si perdono con la situazione.',
      confirm: 'Elimina',
    });
    if (!ok) return;
    await this.service.eliminaSituazione(s);
    this.situazioni.update((t) => t.filter((x) => x.id !== s.id));
    this.sceltaId.set('');
    this.snack.open('Situazione eliminata', undefined, { duration: 3000 });
    await this.caricaFigure();
  }

  protected async esportaExcel(): Promise<void> {
    const s = this.scelta();
    const f = this.figure();
    const c = this.calcolo();
    if (!s || !f || !c) return;
    const { esportaSituazione } = await import('./excel-contabilita');
    await esportaSituazione(s, f, c, `situazione-${f.site.code}-${s.asOf}.xlsx`);
  }

  protected stampa(): void {
    const s = this.scelta();
    const f = this.figure();
    const c = this.calcolo();
    if (s && f && c) stampaSituazione(s, f, c);
  }
}

/** Ultimo giorno del mese precedente: la data più comune di una situazione (30/06, 30/09, 31/12…). */
function fineMesePrecedente(oggi = oggiIso()): string {
  const [a, m] = oggi.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, 0)).toISOString().slice(0, 10);
}
