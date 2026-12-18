import {
  Component,
  DOCUMENT,
  DestroyRef,
  OnInit,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { AllegatiService } from '../../core/allegati/allegati.service';
import { AllegatiComponent } from '../allegati/allegati.component';
import { AvvisiService } from '../../shared/avvisi';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { openConfirm } from '../../shared/dialogo-conferma';
import { MezziGiornoComponent } from '../attrezzature/mezzi-giorno.component';
import { CantieriService } from '../cantieri/cantieri.service';
import { SceltaGiornoComponent, formatoOre } from '../maestranze/ore-comandi';
import { giornoIso } from '../maestranze/ore.service';
import { DatiDialogoRacconti, RaccontiDialog } from './racconti.dialog';
import { ChiusuraDialog, DatiChiusura } from './chiusura.dialog';
import { PresentiGiornoComponent, RiepilogoPresenti } from './presenti-giorno.component';
import { SincronizzazioneService } from '../../core/sincronizzazione/sincronizzazione.service';
import {
  GiornoRapportino,
  Gruppo,
  Lavorazione,
  METEO,
  Meteo,
  PropostaSmistamento,
  RapportiniService,
  Rapportino,
  csvRapportino,
  gruppiConDitteAggiunte,
} from './rapportini.service';
import { CantiereCorrenteService } from '../../core/cantiere-corrente/cantiere-corrente.service';

import { firstValueFrom } from 'rxjs';

interface Passo {
  id: 'meteo' | 'presenti' | 'lavori' | 'foto';
  nome: string;
  icona: string;
  fatto: boolean;
  stato: string;
  /** Non serve per chiudere né conta nell'avanzamento (le foto). */
  facoltativo?: boolean;
}

const FORMATO_GIORNO = new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'long' });

const FORMATO_CHIUSURA = new Intl.DateTimeFormat('it-IT', {
  day: 'numeric',
  month: 'long',
  hour: '2-digit',
  minute: '2-digit',
});

/**
 * Rapportino del giorno (voce 1.13a), pensato prima per il telefono del capocantiere: presenti e ore presi dalle ore
 * del giorno e raggruppati per squadra e ditta, meteo, lavorazioni per gruppo, note, chiusura e riapertura.
 * Si può dettare con il microfono della tastiera oppure raccontare tutta la giornata in «Detta o scrivi tutto»
 * (voce 1.13b): l'IA trascrive e propone come dividere il testo tra squadre e ditte.
 * Al telefono (voce 4.5, prototipo `rapportino-mobile-v1`): passi Meteo, Presenti e Lavorazioni con lo stato e il
 * salto alla sezione, presenti con − / + sulle ore del giorno, barra d'azione fissa in basso e chiusura con riepilogo.
 */
@Component({
  selector: 'app-rapportino-giorno',
  imports: [
    FormsModule,
    RouterLink,
    MatButtonModule,
    MatButtonToggleModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
    SceltaGiornoComponent,
    MezziGiornoComponent,
    PresentiGiornoComponent,
    AllegatiComponent,
  ],
  template: `
    <div class="page">
      <div class="page-header">
        <h1>Rapportino del giorno</h1>
        <span class="subtitle">{{ cantiere()?.name }}</span>
        <span class="spacer"></span>
        <button
          mat-stroked-button
          type="button"
          class="esporta"
          (click)="esporta()"
          [disabled]="!dati()"
        >
          <mat-icon>download</mat-icon>Esporta in Excel
        </button>
      </div>

      @if (cantieri().length === 0 && !caricamento()) {
        <section class="vuoto">
          <mat-icon aria-hidden="true">construction</mat-icon>
          <h2>Nessun cantiere</h2>
          <p>Il rapportino si scrive sui cantieri in corso di cui sei responsabile.</p>
        </section>
      } @else {
        <div class="filtri">
          <app-scelta-giorno [(giorno)]="giorno" [massimo]="oggi" [conCalendario]="true" />
        </div>

        @if (offline()) {
          <p class="avviso" role="status">
            <mat-icon aria-hidden="true">cloud_off</mat-icon>Server non raggiungibile: vedi il
            rapportino salvato sul dispositivo, le modifiche partono appena torna la rete.
          </p>
        }

        @if (caricamento()) {
          <div class="scheletro" aria-busy="true" aria-label="Caricamento del rapportino"></div>
        } @else if (!dati()) {
          <section class="vuoto">
            <mat-icon aria-hidden="true">cloud_off</mat-icon>
            <h2>Rapportino non disponibile senza rete</h2>
            <p>Apri questo giorno almeno una volta con la rete per averlo anche offline.</p>
          </section>
        } @else {
          @if (dati()!.bozza) {
            <div class="stato bozza" role="status" data-testid="draft-banner">
              <mat-icon aria-hidden="true">edit_note</mat-icon>
              <div class="stato-testo">
                <strong>Bozza sul telefono</strong>
                <span>{{ testoBozza() }}</span>
              </div>
            </div>
          }
          @if (chiuso()) {
            <div class="stato chiuso" role="status">
              <mat-icon aria-hidden="true">lock</mat-icon>
              <div class="stato-testo">
                <strong>Rapportino chiuso</strong>
                <span>{{ chiusoIl() }}. Presenti e ore restano come erano alla chiusura.</span>
              </div>
              @if (puoModificare()) {
                <button mat-stroked-button type="button" (click)="riapri()">
                  <mat-icon>lock_open</mat-icon>Riapri per modificare
                </button>
              }
            </div>
          } @else if (dati()!.unconfirmed > 0) {
            <div class="stato" role="status">
              <mat-icon aria-hidden="true">schedule</mat-icon>
              <div class="stato-testo">
                <strong
                  >{{
                    dati()!.unconfirmed === 1
                      ? '1 persona ha'
                      : dati()!.unconfirmed + ' persone hanno'
                  }}
                  ore non ancora confermate</strong
                >
                <span>Confermale prima di chiudere il rapportino.</span>
              </div>
              <a mat-button routerLink="/maestranze/squadre">Vai alle ore</a>
            </div>
          }

          <nav class="passi" aria-label="Sezioni del rapportino">
            <ol>
              @for (p of passi(); track p.id) {
                <li>
                  <button
                    type="button"
                    class="passo"
                    [class.fatto]="p.fatto"
                    (click)="vaiA(p.id)"
                    [attr.data-testid]="'step-' + p.id"
                  >
                    <span class="tondo" aria-hidden="true">
                      <mat-icon>{{ p.fatto ? 'check' : p.icona }}</mat-icon>
                    </span>
                    <span class="passo-testo">
                      <span class="passo-nome">{{ p.nome }}</span>
                      <span class="passo-stato">{{ p.stato }}</span>
                    </span>
                    <span class="cdk-visually-hidden">, {{ p.fatto ? 'fatto' : 'da fare' }}</span>
                  </button>
                </li>
              }
            </ol>
            <div class="avanzamento" aria-hidden="true">
              <i [style.width.%]="avanzamento()"></i>
            </div>
          </nav>

          @if (!solaLettura()) {
            <section class="racconta" aria-labelledby="t-racconta">
              <button
                mat-fab
                type="button"
                class="racconta-mic"
                (click)="apriRacconti()"
                aria-labelledby="t-racconta"
                data-testid="open-dictation"
              >
                <mat-icon>mic</mat-icon>
              </button>
              <div class="racconta-testo">
                <h2 id="t-racconta">Detta o scrivi tutto</h2>
                <span>{{ statoRacconti() }}</span>
              </div>
            </section>
          }

          <section class="blocco" id="passo-meteo" aria-labelledby="t-meteo">
            <header class="titolo-blocco">
              <h2 id="t-meteo" tabindex="-1">Meteo</h2>
              <span class="stato-passo" [class.ok]="passo('meteo').fatto">{{
                passo('meteo').stato
              }}</span>
            </header>
            <mat-button-toggle-group
              class="meteo"
              aria-labelledby="t-meteo"
              hideSingleSelectionIndicator
              [disabled]="solaLettura()"
              [value]="report()?.weather"
              (change)="salvaMeteo({ weather: $event.value })"
            >
              @for (m of meteo; track m.valore) {
                <mat-button-toggle [value]="m.valore">
                  <span class="meteo-voce">
                    <mat-icon aria-hidden="true">{{ m.icona }}</mat-icon>{{ m.etichetta }}
                  </span>
                </mat-button-toggle>
              }
            </mat-button-toggle-group>
            <div class="meteo-campi">
              <mat-form-field subscriptSizing="dynamic" class="temperatura">
                <mat-label>Temperatura</mat-label>
                <input
                  matInput
                  type="number"
                  inputmode="decimal"
                  min="-40"
                  max="60"
                  step="0.5"
                  [disabled]="solaLettura()"
                  [ngModel]="report()?.temperature"
                  (change)="salvaMeteo({ temperature: numero($event) })"
                />
                <span matTextSuffix>°C</span>
              </mat-form-field>
              <mat-form-field subscriptSizing="dynamic" class="nota-meteo">
                <mat-label>Nota sul meteo</mat-label>
                <input
                  matInput
                  maxlength="500"
                  placeholder="Es. pioggia dalle 14, fermi 2 ore"
                  [disabled]="solaLettura()"
                  [ngModel]="report()?.weatherNote"
                  (change)="salvaMeteo({ weatherNote: testo($event) })"
                />
              </mat-form-field>
            </div>
          </section>

          <section class="blocco" id="passo-presenti" aria-labelledby="t-presenti">
            <header class="titolo-blocco">
              <h2 id="t-presenti" tabindex="-1">Presenti</h2>
              <span class="stato-passo" [class.ok]="passo('presenti').fatto">{{
                passo('presenti').stato
              }}</span>
            </header>
            <app-presenti-giorno
              [siteId]="siteId()!"
              [giorno]="giorno()"
              [modificabile]="!solaLettura()"
              [oreCantiere]="oreCantiere()"
              [gruppi]="dati()!.groups"
              [bozza]="!!dati()!.bozza"
              (riepilogo)="presenti.set($event)"
              (scritto)="aggiornaGruppi($event)"
            />
          </section>

          <section class="blocco" id="passo-lavori" aria-labelledby="t-lavori">
            <header class="titolo-blocco">
              <h2 id="t-lavori" tabindex="-1">Lavorazioni</h2>
              <span class="stato-passo" [class.ok]="passo('lavori').fatto">{{
                passo('lavori').stato
              }}</span>
            </header>

            @for (g of gruppi(); track g.kind + g.key) {
              <article class="gruppo" [attr.aria-label]="g.label">
                <header>
                  <mat-icon aria-hidden="true">{{ icone[g.kind] }}</mat-icon>
                  <h3>{{ g.label }}</h3>
                  @if (g.people.length && dati()!.bozza) {
                    <span class="ore-gruppo">ore al ritorno della rete</span>
                  } @else if (g.people.length) {
                    <span class="ore-gruppo"
                      >{{ g.people.length === 1 ? '1 persona' : g.people.length + ' persone' }} ·
                      {{ formato(g.hours) }} h
                      @if (g.cigHours) {
                        <span> · {{ formato(g.cigHours) }} h cassa int.</span>
                      }
                    </span>
                  } @else {
                    <span class="ore-gruppo">senza ore segnate</span>
                  }
                </header>
                @if (solaLettura()) {
                  <p class="testo-letto" [class.assente]="!testoDi(g)">
                    {{ testoDi(g) || 'Nessuna lavorazione scritta' }}
                  </p>
                } @else {
                  <mat-form-field subscriptSizing="dynamic" class="lavorazioni">
                    <mat-label>Lavorazioni</mat-label>
                    <textarea
                      matInput
                      rows="3"
                      maxlength="4000"
                      placeholder="Scrivi o detta con il microfono della tastiera"
                      [ngModel]="testoDi(g)"
                      (change)="salvaLavorazione(g, testo($event))"
                      [attr.data-testid]="'works-' + g.kind"
                    ></textarea>
                  </mat-form-field>
                }
                @if (
                  !solaLettura() && (g.suggestion || (!g.people.length && g.kind === 'company'))
                ) {
                  <div class="azioni-gruppo">
                    @if (g.suggestion && !contiene(g)) {
                      <button mat-button type="button" (click)="inserisci(g)">
                        <mat-icon>playlist_add</mat-icon>Inserisci nel rapportino
                      </button>
                    }
                    @if (!g.people.length && g.kind === 'company') {
                      <button mat-button type="button" (click)="togliDitta(g)">
                        <mat-icon>remove_circle_outline</mat-icon>Togli questa ditta
                      </button>
                    }
                  </div>
                  @if (g.suggestion && !contiene(g)) {
                    <p class="suggerimento">{{ origineProposta() }}: «{{ g.suggestion }}»</p>
                  }
                }
              </article>
            } @empty {
              <div class="vuoto piccolo">
                <mat-icon aria-hidden="true">engineering</mat-icon>
                <p>
                  Nessuna squadra o ditta con ore per il giorno scelto: segna i presenti qui sopra o
                  aggiungi una ditta.
                </p>
              </div>
            }

            @if (!solaLettura()) {
              <form class="aggiungi" (ngSubmit)="aggiungiDitta()">
                <mat-form-field subscriptSizing="dynamic">
                  <mat-label>Ditta presente senza ore segnate</mat-label>
                  <input matInput name="ditta" maxlength="200" [(ngModel)]="nuovaDitta" />
                </mat-form-field>
                <button mat-stroked-button type="submit" [disabled]="!nuovaDitta.trim()">
                  <mat-icon>add</mat-icon>Aggiungi una ditta
                </button>
              </form>
            }

            <h3 class="sotto-titolo" id="t-note">Note del giorno</h3>
            @if (solaLettura()) {
              <p class="testo-letto" [class.assente]="!report()?.notes">
                {{ report()?.notes || 'Nessuna nota' }}
              </p>
            } @else {
              <mat-form-field subscriptSizing="dynamic" class="lavorazioni">
                <mat-label>Visite, prove, ordini di servizio, consegne</mat-label>
                <textarea
                  matInput
                  rows="3"
                  maxlength="4000"
                  [ngModel]="report()?.notes"
                  (change)="salvaMeteo({ notes: testo($event) })"
                  data-testid="report-notes"
                ></textarea>
              </mat-form-field>
            }
          </section>

          <section class="blocco" id="passo-foto" aria-labelledby="t-foto">
            <header class="titolo-blocco">
              <h2 id="t-foto" tabindex="-1">Foto</h2>
              <span class="stato-passo" [class.ok]="passo('foto').fatto">{{
                passo('foto').stato
              }}</span>
            </header>
            <p class="aiuto-foto">
              Scatta dal telefono: le foto restano sul telefono e partono appena c’è rete.
            </p>
            @if (idGiorno(); as idFoto) {
              <app-attachments
                entityType="daily_reports"
                [entityId]="idFoto"
                [titolo]="null"
                [soloLettura]="solaLettura()"
              />
            }
          </section>

          <section class="blocco" aria-labelledby="t-mezzi">
            <app-mezzi-giorno
              [siteId]="siteId()!"
              [giorno]="giorno()"
              [solaLettura]="solaLettura()"
            />
          </section>

          @if (puoModificare() && !chiuso()) {
            <div class="barra-azione" data-testid="action-bar">
              <span class="salvato" aria-live="polite">
                <mat-icon aria-hidden="true">{{ statoSalvataggio().icona }}</mat-icon>
                {{ statoSalvataggio().testo }}
              </span>
              <button
                mat-flat-button
                type="button"
                (click)="chiudi()"
                [disabled]="salvataggio()"
                data-testid="close-report"
              >
                <mat-icon>lock</mat-icon>Chiudi rapportino
              </button>
            </div>
          }
        }
      }
    </div>
  `,
  styles: `
    .spacer {
      flex: 1;
    }
    .filtri {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px;
      margin-bottom: 16px;
    }
    .avviso,
    .stato,
    .racconta {
      box-sizing: border-box;
    }
    .avviso,
    .stato {
      display: flex;
      align-items: center;
      gap: 12px;
      max-width: 880px;
      padding: 12px 16px;
      margin: 0 0 16px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface-container-high);
    }
    .stato.chiuso {
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .stato.bozza {
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
    }
    .stato-testo {
      display: flex;
      flex-direction: column;
      flex: 1;
      font: var(--mat-sys-body-medium);
    }
    .scheletro {
      height: 360px;
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface-container);
    }

    /* Passi (prototipo rapportino-mobile-v1): restano in alto mentre si scorre, un tocco porta alla sezione. */
    .passi {
      position: sticky;
      top: 0;
      z-index: 2;
      max-width: 880px;
      margin: 0 0 16px;
      padding: 8px 0 0;
      background: var(--mat-sys-surface);
    }
    .passi ol {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 8px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .passo {
      display: flex;
      align-items: center;
      gap: 10px;
      width: 100%;
      min-height: 56px;
      padding: 6px 10px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface);
      color: var(--mat-sys-on-surface);
      font: inherit;
      text-align: left;
      cursor: pointer;
      touch-action: manipulation;
      transition: background-color 0.15s ease-out;
    }
    .passo:hover {
      background: var(--mat-sys-surface-container-low);
    }
    .passo:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 2px;
    }
    .passo.fatto {
      border-color: transparent;
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .tondo {
      flex: none;
      display: grid;
      place-items: center;
      width: 32px;
      height: 32px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-surface-container-highest);
      color: var(--mat-sys-on-surface-variant);
    }
    .fatto .tondo {
      background: var(--mat-sys-primary);
      color: var(--mat-sys-on-primary);
    }
    .tondo mat-icon {
      font-size: 20px;
      width: 20px;
      height: 20px;
    }
    .passo-testo {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .passo-nome {
      font: var(--mat-sys-label-large);
    }
    .passo-stato {
      font: var(--mat-sys-body-small);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      opacity: 0.85;
    }
    .avanzamento {
      height: 4px;
      margin-top: 8px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-surface-container-highest);
      overflow: hidden;
    }
    .avanzamento i {
      display: block;
      height: 100%;
      background: var(--mat-sys-primary);
      transition: width 0.3s cubic-bezier(0.22, 1, 0.36, 1);
    }

    .racconta {
      display: flex;
      align-items: center;
      gap: 16px;
      max-width: 880px;
      padding: 16px 20px;
      margin-bottom: 28px;
      border-radius: var(--mat-sys-corner-extra-large);
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
    }
    .racconta-testo {
      display: flex;
      flex-direction: column;
      flex: 1;
      min-width: 0;
      font: var(--mat-sys-body-medium);
    }
    .racconta-testo h2 {
      font: var(--mat-sys-title-medium);
      margin: 0;
    }
    .blocco {
      max-width: 880px;
      margin-bottom: 32px;
      /* Il salto da un passo lascia la sezione sotto la barra dei passi. */
      scroll-margin-top: 132px;
    }
    .aiuto-foto {
      margin: 4px 0 8px;
      font: var(--mat-sys-body-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .blocco h2 {
      font: var(--mat-sys-title-large);
      margin: 0;
    }
    .blocco h2:focus {
      outline: none;
    }
    .titolo-blocco {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 4px 12px;
      margin-bottom: 12px;
    }
    .stato-passo {
      padding: 2px 10px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-surface-container-high);
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-label-medium);
      font-variant-numeric: tabular-nums;
    }
    .stato-passo.ok {
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .sotto-titolo {
      font: var(--mat-sys-title-small);
      margin: 24px 0 4px;
    }
    .meteo {
      display: flex;
      flex-wrap: wrap;
    }
    .meteo mat-button-toggle {
      min-height: 48px;
    }
    .meteo-voce {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .meteo-campi {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      margin-top: 12px;
    }
    .temperatura {
      width: 168px;
    }
    .nota-meteo {
      flex: 1;
      min-width: 240px;
    }
    .gruppo {
      padding: 16px 20px;
      margin-bottom: 12px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface);
    }
    .gruppo header {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }
    .gruppo header mat-icon {
      color: var(--mat-sys-primary);
    }
    .gruppo h3 {
      font: var(--mat-sys-title-small);
      margin: 0;
      flex: 1;
      min-width: 0;
    }
    .ore-gruppo {
      font: var(--mat-sys-label-large);
      color: var(--mat-sys-on-surface-variant);
      font-variant-numeric: tabular-nums;
    }
    .testo-letto {
      margin: 12px 0 0;
      font: var(--mat-sys-body-large);
      white-space: pre-line;
    }
    .testo-letto.assente {
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-medium);
    }
    .lavorazioni {
      width: 100%;
      margin-top: 8px;
    }
    .azioni-gruppo {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 4px;
    }
    .suggerimento {
      margin: 4px 0 0;
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
      white-space: pre-line;
    }
    .aggiungi {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px;
      margin-top: 8px;
    }
    .aggiungi mat-form-field {
      flex: 1;
      min-width: 240px;
    }

    /*
     * Barra d'azione fissa in basso, a portata di pollice: resta sopra la navigazione in basso della 4.7b
     * (la cornice mette il contenuto sopra la barra di navigazione, quindi basta l'appoggio in fondo).
     */
    .barra-azione {
      position: sticky;
      bottom: 0;
      z-index: 2;
      display: flex;
      align-items: center;
      gap: 12px;
      max-width: 880px;
      padding: 12px 0 calc(12px + var(--app-safe-bottom, 0px));
      background: var(--mat-sys-surface);
      border-top: 1px solid var(--mat-sys-outline-variant);
    }
    .barra-azione button {
      min-height: 48px;
    }
    .salvato {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      flex: 1;
      min-width: 0;
      font: var(--mat-sys-body-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .salvato mat-icon {
      flex: none;
      font-size: 20px;
      width: 20px;
      height: 20px;
    }
    /* Un campo che prende il focus non finisce sotto la barra dei passi o sotto la barra d'azione. */
    :host :is(input, textarea, button) {
      scroll-margin: 132px 0 96px;
    }

    .vuoto {
      text-align: center;
      padding: 40px 16px;
    }
    .vuoto.piccolo {
      padding: 24px 16px;
      border: 1px dashed var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
    }
    .vuoto mat-icon {
      font-size: 40px;
      width: 40px;
      height: 40px;
      color: var(--mat-sys-on-surface-variant);
    }
    /* Telefono: campi a tutta larghezza, passi compatti, chiusura a portata di pollice. */
    @media (max-width: 760px) {
      /* L'esportazione in Excel è un lavoro da ufficio: al telefono lascia il posto al rapportino. */
      .esporta {
        display: none;
      }
      .gruppo {
        padding: 14px;
      }
      .meteo mat-button-toggle {
        flex: 1 1 33%;
      }
      .passo {
        flex-direction: column;
        gap: 2px;
        padding: 6px 4px;
        text-align: center;
      }
      .passo-testo {
        align-items: center;
        max-width: 100%;
      }
      .racconta {
        padding: 12px 16px;
        margin-bottom: 24px;
      }
      .stato {
        flex-wrap: wrap;
      }
      .barra-azione button {
        flex: none;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .avanzamento i {
        transition: none;
      }
    }
  `,
})
export class RapportinoGiornoPage implements OnInit {
  private readonly corrente = inject(CantiereCorrenteService);
  private readonly service = inject(RapportiniService);
  private readonly cantieriService = inject(CantieriService);
  private readonly profilo = inject(ProfiloService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly dialog = inject(MatDialog);
  private readonly avvisi = inject(AvvisiService);
  private readonly sync = inject(SincronizzazioneService);
  private readonly document = inject(DOCUMENT);

  protected readonly meteo = METEO;
  protected readonly icone: Record<string, string> = {
    team: 'groups',
    person: 'person',
    company: 'business',
  };
  protected readonly oggi = giornoIso();
  protected readonly formato = formatoOre;

  protected readonly cantieri = this.corrente.cantieri;
  protected readonly siteId = this.corrente.id;
  protected readonly giorno = signal(giornoIso());
  protected readonly dati = signal<GiornoRapportino | null>(null);
  protected readonly offline = signal(false);
  protected readonly caricamento = signal(true);
  protected readonly salvataggio = signal(false);
  /** Conteggi del passo «Presenti», dal componente dei presenti. */
  protected readonly presenti = signal<RiepilogoPresenti | null>(null);
  protected nuovaDitta = '';
  private aggiornamento?: ReturnType<typeof setTimeout>;

  protected readonly cantiere = computed(() => this.cantieri().find((c) => c.id === this.siteId()));
  protected readonly report = computed(() => this.dati()?.report ?? null);
  protected readonly chiuso = computed(() => this.report()?.status === 'closed');
  protected readonly puoModificare = computed(() =>
    this.profilo.permissions().has('rapportini-giorno:edit'),
  );
  protected readonly solaLettura = computed(() => !this.puoModificare() || this.chiuso());
  protected readonly gruppi = computed(() => {
    const d = this.dati();
    return d ? gruppiConDitteAggiunte(d.groups, d.works) : [];
  });
  /** Può scrivere le ore del cantiere come capocantiere (− / + e «Tutti presenti»). */
  protected readonly oreCantiere = computed(() => {
    const p = this.profilo.permissions();
    return p.has('maestranze-personale:edit') || p.has('maestranze-subappalto:edit');
  });
  protected readonly lavorazioniScritte = computed(
    () => (this.dati()?.works ?? []).filter((l) => !!l.description?.trim()).length,
  );
  private readonly allegati = inject(AllegatiService);
  /** Id del rapportino del giorno, anche se non esiste ancora: le foto si legano a questo. */
  protected readonly idGiorno = signal<string | null>(null);
  protected readonly numeroFoto = computed(() =>
    this.idGiorno() ? this.allegati.items().length : 0,
  );
  protected readonly passi = computed<Passo[]>(() => {
    const meteo = METEO.find((m) => m.valore === this.report()?.weather);
    const pr = this.presenti();
    const n = this.lavorazioniScritte();
    return [
      {
        id: 'meteo',
        nome: 'Meteo',
        icona: 'wb_sunny',
        fatto: !!meteo,
        stato: meteo?.etichetta ?? 'Da fare',
      },
      {
        id: 'presenti',
        nome: 'Presenti',
        icona: 'groups',
        fatto: !!pr && pr.persone > 0 && pr.decisi === pr.persone,
        stato: !pr || pr.persone === 0 ? 'Da fare' : `${pr.presenti} di ${pr.persone}`,
      },
      {
        id: 'lavori',
        nome: 'Lavori',
        icona: 'construction',
        fatto: n > 0,
        stato: n ? (n === 1 ? '1 scritta' : `${n} scritte`) : 'Da fare',
      },
      {
        id: 'foto',
        nome: 'Foto',
        icona: 'photo_camera',
        fatto: this.numeroFoto() > 0,
        stato: this.numeroFoto()
          ? this.numeroFoto() === 1
            ? '1 foto'
            : `${this.numeroFoto()} foto`
          : 'Facoltative',
        facoltativo: true,
      },
    ];
  });
  protected readonly avanzamento = computed(() => {
    const p = this.passi().filter((x) => !x.facoltativo);
    return (p.filter((x) => x.fatto).length / p.length) * 100;
  });
  /** Testo della barra d'azione: dove sono le modifiche (sul server, in invio o solo sul telefono). */
  protected readonly statoSalvataggio = computed(() => {
    const n = this.sync.pending();
    if (!this.sync.online() || this.offline()) {
      return {
        icona: 'cloud_off',
        testo: n ? `Sul telefono, ${n} da inviare` : 'Salvato sul telefono',
      };
    }
    return n
      ? { icona: 'cloud_upload', testo: `${n === 1 ? '1 modifica' : n + ' modifiche'} da inviare` }
      : { icona: 'cloud_done', testo: 'Tutto salvato' };
  });
  protected readonly statoRacconti = computed(() => {
    const r = this.dati()?.dictations ?? [];
    const daFare = r.filter((x) => x.status !== 'sorted').length;
    if (!r.length) {
      return 'Racconta la giornata a voce: l\u2019IA la divide tra squadre e ditte';
    }
    return daFare
      ? `${daFare === 1 ? '1 racconto' : daFare + ' racconti'} da aggiungere al rapportino`
      : 'Racconti già aggiunti al rapportino';
  });
  /** Da dove vengono le schede della bozza (voce 4.4). */
  protected readonly testoBozza = computed(() => {
    const da = this.dati()?.bozza?.da;
    return da
      ? `Squadre e ditte ${this.quando(da)}, senza ore: le ore e le modifiche partono appena torna la rete.`
      : 'Nessun giorno recente sul telefono da cui copiare le squadre: aggiungi le ditte presenti. Le modifiche partono appena torna la rete.';
  });
  /** Testo davanti alle lavorazioni proposte: dalle ore o, nella bozza, dal giorno copiato. */
  protected readonly origineProposta = computed(() => {
    const da = this.dati()?.bozza?.da;
    if (!da) {
      return 'Dalle ore';
    }
    return da === giornoIso(this.giorno(), -1) ? 'Ieri' : `Il ${this.giornoBreve(da)}`;
  });

  protected readonly chiusoIl = computed(() => {
    const at = this.report()?.closedAt;
    return at ? `Chiuso il ${FORMATO_CHIUSURA.format(new Date(at))}` : 'Chiuso';
  });

  constructor() {
    // Con la barra d'azione i messaggi brevi compaiono sopra di essa (regola in styles.scss).
    effect(() => {
      this.document.body.classList.toggle(
        'con-barra-azione',
        this.puoModificare() && !this.chiuso(),
      );
    });
    inject(DestroyRef).onDestroy(() => {
      this.document.body.classList.remove('con-barra-azione');
      clearTimeout(this.aggiornamento);
    });
    effect(() => {
      const siteId = this.siteId();
      const giorno = this.giorno();
      untracked(() => {
        this.idGiorno.set(null);
        if (siteId) {
          void this.service.idRapportino(siteId, giorno).then((id) => {
            if (this.siteId() === siteId && this.giorno() === giorno) {
              this.idGiorno.set(id);
            }
          });
          void this.carica(siteId, giorno);
          void this.router.navigate([], {
            queryParams: { site: siteId, date: giorno },
            replaceUrl: true,
          });
        }
      });
    });
  }

  async ngOnInit(): Promise<void> {
    await this.profilo.load();
    const query = this.route.snapshot.queryParamMap;
    const data = query.get('date');
    if (data && /^\d{4}-\d{2}-\d{2}$/.test(data) && data <= this.oggi) {
      this.giorno.set(data);
    }
    const cantieri = await this.cantieriService.load();
    // Un link con il cantiere (notifiche, archivio) lo rende il cantiere corrente (ADR 0064).
    const richiesto = cantieri.find((c) => c.id === query.get('site'));
    if (richiesto) {
      this.corrente.scegli(richiesto.id);
    }
    if (cantieri.length === 0) {
      this.caricamento.set(false);
    }
  }

  protected numero(evento: Event): number | null {
    const v = (evento.target as HTMLInputElement).value;
    const n = Number(v);
    return v === '' || !Number.isFinite(n) ? null : Math.min(60, Math.max(-40, n));
  }

  protected testo(evento: Event): string {
    return (evento.target as HTMLInputElement | HTMLTextAreaElement).value;
  }

  protected testoDi(g: Gruppo): string {
    return this.lavorazioneDi(g)?.description ?? '';
  }

  protected contiene(g: Gruppo): boolean {
    return !!g.suggestion && this.testoDi(g).includes(g.suggestion);
  }

  protected async salvaMeteo(
    cambio: Partial<Pick<Rapportino, 'weather' | 'temperature' | 'weatherNote' | 'notes'>> & {
      weather?: Meteo | null;
    },
  ): Promise<void> {
    await this.salvaStato(this.report()?.status ?? 'open', cambio);
  }

  protected async salvaLavorazione(g: Gruppo, descrizione: string): Promise<void> {
    const siteId = this.siteId();
    if (!siteId || descrizione.trim() === this.testoDi(g).trim()) {
      return;
    }
    const l = await this.service.salvaLavorazione(
      siteId,
      this.giorno(),
      g.kind,
      g.key,
      descrizione,
    );
    this.sostituisciLavorazione(l);
  }

  protected async inserisci(g: Gruppo): Promise<void> {
    const attuale = this.testoDi(g).trim();
    await this.salvaLavorazione(g, attuale ? `${attuale}\n${g.suggestion}` : g.suggestion!);
  }

  protected async aggiungiDitta(): Promise<void> {
    const nome = this.nuovaDitta.trim();
    if (!nome) {
      return;
    }
    const esiste = this.gruppi().some(
      (g) => g.kind === 'company' && g.key.toLocaleLowerCase('it') === nome.toLocaleLowerCase('it'),
    );
    this.nuovaDitta = '';
    if (esiste) {
      this.avvisi.avvisa(`«${nome}» è già nel rapportino`);
      return;
    }
    const siteId = this.siteId()!;
    const l = await this.service.salvaLavorazione(siteId, this.giorno(), 'company', nome, null);
    this.sostituisciLavorazione(l);
  }

  protected async togliDitta(g: Gruppo): Promise<void> {
    const l = this.lavorazioneDi(g);
    if (!l) {
      // Ditta copiata nella bozza e non ancora scritta: si toglie solo dalla vista.
      this.dati.update((d) =>
        d ? { ...d, groups: d.groups.filter((x) => x.kind !== g.kind || x.key !== g.key) } : d,
      );
      return;
    }
    const ok = await openConfirm(this.dialog, {
      title: 'Togliere questa ditta?',
      message: `«${g.label}» e le sue lavorazioni non saranno più nel rapportino.`,
      confirm: 'Togli',
    });
    if (ok) {
      await this.service.togliLavorazione(l);
      this.dati.update((d) => (d ? { ...d, works: d.works.filter((x) => x.id !== l.id) } : d));
    }
  }

  protected passo(id: Passo['id']): Passo {
    return this.passi().find((p) => p.id === id)!;
  }

  /** Salto alla sezione di un passo: scorre e porta il focus sul titolo, per chi usa un lettore di schermo. */
  protected vaiA(id: Passo['id']): void {
    const titolo = this.document.getElementById(`t-${id}`);
    this.document.getElementById(`passo-${id}`)?.scrollIntoView({ block: 'start' });
    titolo?.focus({ preventScroll: true });
  }

  /**
   * Le ore cambiate dai presenti cambiano squadre e ditte delle lavorazioni: si ricarica il giorno in silenzio dopo
   * che la scrittura è partita (con «Tutti presenti» dopo il tempo per annullare).
   */
  protected aggiornaGruppi(ritardoMs: number): void {
    const siteId = this.siteId();
    const giorno = this.giorno();
    clearTimeout(this.aggiornamento);
    this.aggiornamento = setTimeout(async () => {
      if (!siteId || this.dati()?.bozza) {
        return;
      }
      await this.service.invia();
      const { giorno: g, offline } = await this.service.giorno(siteId, giorno);
      if (g && !offline && this.siteId() === siteId && this.giorno() === giorno) {
        this.dati.update((d) => (d ? { ...d, groups: g.groups, unconfirmed: g.unconfirmed } : d));
      }
    }, ritardoMs + 1500);
  }

  protected async chiudi(): Promise<void> {
    const d = this.dati();
    if (!d) {
      return;
    }
    const pr = this.presenti();
    const dati: DatiChiusura = {
      quando: d.date === this.oggi ? 'di oggi' : this.quando(d.date),
      meteo: METEO.find((m) => m.valore === d.report?.weather)?.etichetta ?? null,
      persone: pr?.persone ?? 0,
      presenti: pr?.presenti ?? 0,
      senzaOre: pr ? pr.persone - pr.decisi : 0,
      ore: pr?.ore ?? 0,
      lavorazioni: this.lavorazioniScritte(),
      unconfirmed: d.unconfirmed,
      bozza: !!d.bozza,
      assenti: pr?.assenti ?? 0,
      assentiSenzaMotivo: pr?.assentiSenzaMotivo ?? 0,
      foto: this.numeroFoto(),
    };
    const telefono = this.document.defaultView?.matchMedia('(max-width: 760px)').matches;
    const ok = await firstValueFrom(
      this.dialog
        .open<ChiusuraDialog, DatiChiusura, boolean>(ChiusuraDialog, {
          data: dati,
          width: telefono ? '100vw' : '480px',
          maxWidth: '100vw',
          position: telefono ? { bottom: '0' } : undefined,
          autoFocus: 'first-tabbable',
        })
        .afterClosed(),
    );
    if (!ok) {
      return;
    }
    this.salvataggio.set(true);
    try {
      await this.salvaStato('closed', {});
      this.avvisi.avvisa(
        this.sync.online() ? 'Rapportino chiuso' : 'Rapportino chiuso: parte appena c\u2019è rete',
      );
    } finally {
      this.salvataggio.set(false);
    }
  }

  protected async riapri(): Promise<void> {
    await this.salvaStato('open', {});
    const siteId = this.siteId();
    // Prima la riapertura deve arrivare al server, poi si ricarica (altrimenti tornerebbe la copia chiusa).
    await this.service.invia();
    if (siteId) {
      // Riaperto, i presenti tornano a venire dalle ore di adesso.
      await this.carica(siteId, this.giorno());
    }
  }

  protected apriRacconti(): void {
    const siteId = this.siteId();
    const d = this.dati();
    if (!siteId || !d) {
      return;
    }
    const giorno = this.giorno();
    const dati: DatiDialogoRacconti = {
      siteId,
      date: giorno,
      racconti: d.dictations,
      ricarica: async () => {
        const { giorno: g } = await this.service.giorno(siteId, giorno);
        if (g && this.siteId() === siteId && this.giorno() === giorno) {
          this.dati.set(g);
        }
        return g?.dictations ?? [];
      },
      aggiungi: (p) => this.aggiungiProposta(p),
    };
    this.dialog
      .open(RaccontiDialog, { data: dati, width: '720px', maxWidth: '100vw', autoFocus: false })
      .afterClosed()
      .subscribe(() => {
        if (this.siteId() === siteId && this.giorno() === giorno) {
          void this.carica(siteId, giorno);
        }
      });
  }

  /** Accoda ogni parte della proposta alle lavorazioni del suo gruppo, il resto alle note del giorno. */
  private async aggiungiProposta(p: PropostaSmistamento): Promise<void> {
    for (const parte of p.groups) {
      const testo = parte.text.trim();
      if (!testo) {
        continue;
      }
      const g = this.gruppi().find((x) => x.kind === parte.kind && x.key === parte.key) ?? {
        kind: parte.kind,
        key: parte.key,
        label: parte.label,
        people: [],
        hours: 0,
        cigHours: 0,
        suggestion: null,
      };
      const attuale = this.testoDi(g).trim();
      if (attuale.includes(testo)) {
        continue; // già applicata (la finestra riaperta non ricorda le parti applicate)
      }
      await this.salvaLavorazione(g, attuale ? `${attuale}\n${testo}` : testo);
    }
    const note = this.report()?.notes?.trim() ?? '';
    const extra = [p.notes, p.unassigned]
      .map((x) => x?.trim())
      .filter((x) => !!x && !note.includes(x));
    if (extra.length) {
      await this.salvaMeteo({ notes: [note, ...extra].filter((x) => !!x).join('\n') });
    }
  }

  protected esporta(): void {
    const d = this.dati();
    if (!d) {
      return;
    }
    const blob = new Blob(['﻿' + csvRapportino(d, this.gruppi(), d.works)], {
      type: 'text/csv;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rapportino-${d.site.code || 'cantiere'}-${d.date}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  private async salvaStato(
    status: 'open' | 'closed',
    cambio: Partial<Pick<Rapportino, 'weather' | 'temperature' | 'weatherNote' | 'notes'>>,
  ): Promise<void> {
    const siteId = this.siteId();
    if (!siteId) {
      return;
    }
    const r = this.report();
    const nuovo = await this.service.salvaRapportino(siteId, this.giorno(), {
      weather: r?.weather ?? null,
      temperature: r?.temperature ?? null,
      weatherNote: r?.weatherNote ?? null,
      notes: r?.notes ?? null,
      ...cambio,
      status,
    });
    this.dati.update((d) => (d ? { ...d, report: nuovo } : d));
  }

  /** «di ieri» oppure «del 12 dicembre». */
  private quando(giorno: string): string {
    return giorno === giornoIso(this.giorno(), -1) ? 'di ieri' : `del ${this.giornoBreve(giorno)}`;
  }

  private giornoBreve(giorno: string): string {
    return FORMATO_GIORNO.format(new Date(`${giorno}T12:00:00`));
  }

  private lavorazioneDi(g: Gruppo): Lavorazione | undefined {
    return this.dati()?.works.find((l) => l.groupKind === g.kind && l.groupKey === g.key);
  }

  private sostituisciLavorazione(l: Lavorazione): void {
    this.dati.update((d) =>
      d ? { ...d, works: [...d.works.filter((x) => x.id !== l.id), l] } : d,
    );
  }

  private async carica(siteId: string, giorno: string): Promise<void> {
    this.caricamento.set(true);
    try {
      const { giorno: g, offline } = await this.service.giorno(siteId, giorno);
      if (this.siteId() === siteId && this.giorno() === giorno) {
        this.dati.set(g);
        this.offline.set(offline);
      }
    } finally {
      this.caricamento.set(false);
    }
  }
}
