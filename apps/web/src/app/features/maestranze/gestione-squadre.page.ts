import { Component, OnInit, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  MatAutocompleteModule,
  MatAutocompleteSelectedEvent,
} from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatMenuModule } from '@angular/material/menu';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { CantiereCorrenteService } from '../../core/cantiere-corrente/cantiere-corrente.service';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { openConfirm } from '../../shared/dialogo-conferma';
import { CompitiDelGiornoComponent } from './compiti-del-giorno.component';
import { SceltaGiornoComponent } from './ore-comandi';
import { CambioCapocantiere, daConfermare, datiCapocantiere } from './ore-squadre.model';
import {
  Ambito,
  DatiOperaio,
  OreService,
  PersonaOre,
  RigaOre,
  VistaOre,
  csvOre,
  giornoIso,
} from './ore.service';
import { ETICHETTE_TIPO, Persona, PersonaleService, nomeCompleto } from './personale.service';
import { RigaOreComponent } from './riga-ore.component';
import {
  SquadraDiCapo,
  assegnabile,
  corrisponde,
  nomeSquadra,
  personeSenzaSquadra,
  squadreDelCantiere,
} from './squadre.model';
import { SquadreService } from './squadre.service';

/** Quanti suggerimenti mostra l'autocompletamento. */
const SUGGERIMENTI = 8;

/**
 * Gestione squadre (voci 1.12q, 1.12r e 1.12t, ADR 0066 e 0067): squadre e ore del giorno nella stessa pagina, in due
 * modalità per il capocantiere: «Componi squadre» (aggiungi, togli, nomina, revoca) e «Ore del giorno».
 * - Chi vede l'elenco personale (il capocantiere): sul cantiere scelto nell'intestazione le squadre, una per riga
 *   a tutta larghezza, e sotto le persone senza squadra. Con `maestranze-elenco:edit` nomina e revoca i caposquadra
 *   e sposta le persone; con `maestranze-personale` vede le ore inviate, le corregge e le conferma (anche tutta la
 *   squadra) ed esporta il giorno in Excel.
 * - Gli altri (operai e caposquadra): solo la propria squadra di oggi. L'operaio scrive e invia la propria riga e dei
 *   compagni vede solo il nome; il caposquadra scrive e invia anche le righe della sua squadra. Sopra, i compiti del
 *   giorno della lista da fare.
 * Le regole le applica il server; le scritture passano dalla outbox.
 */
@Component({
  selector: 'app-gestione-squadre',
  imports: [
    CompitiDelGiornoComponent,
    FormsModule,
    MatAutocompleteModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatMenuModule,
    MatSelectModule,
    MatTooltipModule,
    RigaOreComponent,
    SceltaGiornoComponent,
  ],
  template: `
    <div class="page">
      <div class="page-header">
        <h1>Gestione squadre</h1>
        @if (capocantiere() && cantiere()) {
          <span class="subtitle">
            {{ squadre().length }} {{ squadre().length === 1 ? 'squadra' : 'squadre' }}
          </span>
          @if (vedeOre() && !componi()) {
            <button mat-stroked-button class="esporta" (click)="esporta()" [disabled]="!vista()">
              <mat-icon>download</mat-icon>Esporta in Excel
            </button>
          }
        }
      </div>

      @if (dueModalita() && cantiere()) {
        <mat-button-toggle-group
          class="modalita"
          aria-label="Cosa vuoi fare"
          [value]="modalita()"
          (change)="modalita.set($event.value); annullaSelezione()"
          hideSingleSelectionIndicator
        >
          <mat-button-toggle value="componi" data-testid="mode-compose">
            <mat-icon>group</mat-icon>Componi squadre
          </mat-button-toggle>
          <mat-button-toggle value="ore" data-testid="mode-hours">
            <mat-icon>schedule</mat-icon>Ore del giorno
          </mat-button-toggle>
        </mat-button-toggle-group>
      }
      @if (!componi()) {
        <app-scelta-giorno [(giorno)]="giorno" [massimo]="oggi" [centrato]="true" />
      }
      @if (offline()) {
        <p class="avviso" role="status">
          <mat-icon aria-hidden="true">cloud_off</mat-icon>Senza connessione: vedi le ore salvate
          sul dispositivo, quelle che segni partono appena torna la rete.
        </p>
      }

      @if (caricamento()) {
        <div class="scheletro" aria-busy="true" aria-label="Caricamento"></div>
        <div class="scheletro" aria-hidden="true"></div>
      } @else if (capocantiere()) {
        @if (!cantiere()) {
          <p class="vuoto">Scegli un cantiere in alto per vederne le squadre.</p>
        } @else {
          @if (componi()) {
            <!-- Componi squadre: chi è in quale squadra, niente ore (voce 1.12t). -->
            <section aria-labelledby="t-squadre">
              <h2 id="t-squadre" class="cdk-visually-hidden">Squadre</h2>
              @if (squadre().length === 0) {
                <p class="vuoto">
                  Nessun caposquadra su questo cantiere. Nominane uno dall'elenco qui sotto.
                </p>
              }
              @for (s of squadre(); track s.capo.id) {
                <article
                  class="squadra"
                  [class.chiusa]="chiusa(s)"
                  [attr.aria-label]="nome(s.capo)"
                  data-testid="squad"
                >
                  <header>
                    <button
                      type="button"
                      class="apri"
                      (click)="apriChiudi(s)"
                      [attr.aria-expanded]="!chiusa(s)"
                    >
                      <mat-icon aria-hidden="true">{{
                        chiusa(s) ? 'chevron_right' : 'expand_more'
                      }}</mat-icon>
                      <span class="titolo">
                        <h3>{{ nome(s.capo) }}</h3>
                        <span class="conta">
                          {{ s.membri.length + 1 }}
                          {{ s.membri.length === 0 ? 'persona' : 'persone' }}
                        </span>
                      </span>
                    </button>
                    @if (!s.capo.userId) {
                      <mat-icon
                        class="senza-utente"
                        [matTooltip]="senzaUtente(s.capo)"
                        [attr.aria-label]="senzaUtente(s.capo)"
                        data-testid="leader-without-user"
                        >no_accounts</mat-icon
                      >
                    }
                    <button
                      mat-icon-button
                      class="menu-squadra"
                      [matMenuTriggerFor]="menuSquadra"
                      [attr.aria-label]="'Altre azioni sulla ' + nome(s.capo).toLowerCase()"
                    >
                      <mat-icon>more_vert</mat-icon>
                    </button>
                    <mat-menu #menuSquadra="matMenu">
                      <button mat-menu-item (click)="revoca(s)" data-testid="revoke">
                        <mat-icon>person_off</mat-icon>Revoca caposquadra
                      </button>
                    </mat-menu>
                  </header>
                  @if (!chiusa(s)) {
                    @for (m of [s.capo].concat(s.membri); track m.id) {
                      <app-riga-ore
                        [class.appena]="appena().has(m.id)"
                        [persona]="m"
                        [giorno]="giorno()"
                        modo="nome"
                        [capo]="m.id === s.capo.id"
                      >
                        @if (m.id !== s.capo.id) {
                          <button
                            mat-button
                            (click)="togli(m)"
                            [attr.aria-label]="'Togli ' + nomeCompleto(m) + ' dalla squadra'"
                          >
                            <mat-icon>person_remove</mat-icon>Togli
                          </button>
                        }
                      </app-riga-ore>
                    }
                    <div class="aggiungi-riga">
                      <mat-form-field class="aggiungi" subscriptSizing="dynamic">
                        <mat-label>Aggiungi persona</mat-label>
                        <mat-icon matPrefix>person_add</mat-icon>
                        <input
                          #campo
                          matInput
                          [matAutocomplete]="acSquadra"
                          (input)="scrivi(s.capo.id, campo.value)"
                          data-testid="add-member"
                        />
                        <mat-autocomplete
                          #acSquadra="matAutocomplete"
                          (optionSelected)="
                            aggiungi($event, s.capo); campo.value = ''; scrivi(s.capo.id, '')
                          "
                        >
                          @for (p of candidati(s.capo.id); track p.id) {
                            <mat-option [value]="p.id">
                              {{ nomeCompleto(p) }}
                              @if (p.qualification) {
                                <span class="opzione-dettaglio">{{ p.qualification }}</span>
                              }
                            </mat-option>
                          } @empty {
                            <mat-option disabled>Nessuna persona libera</mat-option>
                          }
                        </mat-autocomplete>
                      </mat-form-field>
                    </div>
                  }
                </article>
              }
            </section>
          } @else {
            <!-- Ore del giorno: una sola azione per riga, il resto nel dettaglio della persona (voce 1.12t). -->
            @if (vedeOre()) {
              <ul class="riepilogo" aria-label="Riepilogo delle ore del giorno">
                <li>
                  <strong>{{ riepilogo().daConfermare }}</strong> da confermare
                </li>
                <li>
                  <strong>{{ riepilogo().nonInviate }}</strong> non inviate
                </li>
                <li>
                  <strong>{{ riepilogo().confermate }}</strong> confermate
                </li>
              </ul>
            }
            <section aria-labelledby="t-squadre">
              <h2 id="t-squadre" class="cdk-visually-hidden">Squadre</h2>
              @if (squadre().length === 0) {
                <p class="vuoto">
                  Nessun caposquadra su questo cantiere.
                  @if (puoModificare()) {
                    Nominane uno da «Componi squadre».
                  }
                </p>
              }
              @for (s of squadre(); track s.capo.id) {
                <article
                  class="squadra"
                  [class.chiusa]="chiusa(s)"
                  [attr.aria-label]="nome(s.capo)"
                  data-testid="squad"
                >
                  <header>
                    <button
                      type="button"
                      class="apri"
                      (click)="apriChiudi(s)"
                      [attr.aria-expanded]="!chiusa(s)"
                    >
                      <mat-icon aria-hidden="true">{{
                        chiusa(s) ? 'chevron_right' : 'expand_more'
                      }}</mat-icon>
                      <span class="titolo">
                        <h3>{{ nome(s.capo) }}</h3>
                        <span class="conta">
                          @if (vedeOre()) {
                            {{ confermateIn(s) }} di {{ s.membri.length + 1 }} confermate
                          } @else {
                            {{ s.membri.length + 1 }}
                            {{ s.membri.length === 0 ? 'persona' : 'persone' }}
                          }
                        </span>
                      </span>
                    </button>
                    @if (vedeOre()) {
                      <span class="avanzamento" aria-hidden="true">
                        <span
                          [style.width.%]="(confermateIn(s) / (s.membri.length + 1)) * 100"
                        ></span>
                      </span>
                    }
                    @if (puoConfermare() && daConfermareIn(s).length) {
                      <button
                        matButton="tonal"
                        class="conferma-squadra"
                        (click)="conferma(daConfermareIn(s))"
                        [disabled]="salvataggio()"
                      >
                        <mat-icon>done_all</mat-icon>Conferma tutte ({{ daConfermareIn(s).length }})
                      </button>
                    }
                  </header>
                  @if (!chiusa(s)) {
                    @for (m of [s.capo].concat(s.membri); track m.id) {
                      <app-riga-ore
                        [persona]="m"
                        [riga]="rigaDi(m.id)"
                        [giorno]="giorno()"
                        [modo]="vedeOre() ? 'capocantiere' : 'nome'"
                        [capo]="m.id === s.capo.id"
                        [puoScrivere]="puoConfermare()"
                        (correggi)="correggi(m, $event)"
                      />
                    }
                  }
                </article>
              }
            </section>
          }

          <section aria-labelledby="t-libere">
            <h2 id="t-libere">Persone senza squadra</h2>
            <p class="aiuto">
              Le persone di questo cantiere e quelle disponibili che non sono in una squadra.
              @if (componi()) {
                Seleziona una o più persone e aggiungile a una squadra; dal menu della persona la
                nomini caposquadra.
              } @else if (vedeOre()) {
                Per chi è della ditta e lavora qui puoi segnare anche le ore.
              }
            </p>
            <mat-form-field class="ricerca" subscriptSizing="dynamic">
              <mat-label>Cerca per nome, qualifica o ditta</mat-label>
              <mat-icon matPrefix>search</mat-icon>
              <input
                matInput
                [ngModel]="ricerca()"
                (ngModelChange)="ricerca.set($event)"
                [matAutocomplete]="acRicerca"
                data-testid="search"
              />
              @if (ricerca()) {
                <button
                  matSuffix
                  mat-icon-button
                  aria-label="Cancella la ricerca"
                  (click)="ricerca.set('')"
                >
                  <mat-icon>close</mat-icon>
                </button>
              }
              <mat-autocomplete #acRicerca="matAutocomplete">
                @for (p of suggerimenti(); track p.id) {
                  <mat-option [value]="nomeCompleto(p)">
                    {{ nomeCompleto(p) }}
                    <span class="opzione-dettaglio">{{ p.qualification || tipo(p) }}</span>
                  </mat-option>
                }
              </mat-autocomplete>
            </mat-form-field>

            <div class="elenco" role="list">
              @if (componi() && selezionabili().length) {
                <div class="seleziona-tutte">
                  <mat-checkbox
                    [checked]="tutteSelezionate()"
                    [indeterminate]="!tutteSelezionate() && scelte().length > 0"
                    (change)="selezionaTutte($event.checked)"
                    data-testid="select-all"
                  >
                    Seleziona tutte ({{ selezionabili().length }})
                  </mat-checkbox>
                </div>
              }
              @for (p of visibili(); track p.id) {
                <div
                  class="riga-libera"
                  role="listitem"
                  [class.selezionata]="selezionata(p)"
                  (click)="tocca(p, $event)"
                >
                  @if (componi()) {
                    @if (assegnabile(p)) {
                      <mat-checkbox
                        class="casella"
                        [checked]="selezionata(p)"
                        (change)="seleziona(p, $event.checked)"
                        [aria-label]="'Seleziona ' + nomeCompleto(p)"
                      />
                    } @else {
                      <span class="casella" aria-hidden="true"></span>
                    }
                  }
                  <app-riga-ore
                    [class.appena]="appena().has(p.id)"
                    [persona]="p"
                    [riga]="rigaDi(p.id)"
                    [giorno]="giorno()"
                    [modo]="!componi() && conOre(p) ? 'capocantiere' : 'nome'"
                    [puoScrivere]="puoConfermare()"
                    [etichette]="etichetteDi(p)"
                    (correggi)="correggi(p, $event)"
                    data-testid="free-person"
                  >
                    @if (componi() && assegnabile(p)) {
                      <button
                        mat-icon-button
                        [matMenuTriggerFor]="menuPersona"
                        [attr.aria-label]="'Squadra di ' + nomeCompleto(p)"
                      >
                        <mat-icon>group_add</mat-icon>
                      </button>
                      <mat-menu #menuPersona="matMenu">
                        @for (s of squadre(); track s.capo.id) {
                          <button mat-menu-item (click)="assegna(p, s.capo)">
                            <mat-icon>group_add</mat-icon>Aggiungi alla
                            {{ nome(s.capo).toLowerCase() }}
                          </button>
                        }
                        <button mat-menu-item (click)="nomina(p)" data-testid="appoint">
                          <mat-icon>military_tech</mat-icon>Nomina caposquadra
                        </button>
                      </mat-menu>
                    }
                  </app-riga-ore>
                </div>
              } @empty {
                <p class="vuoto">
                  {{
                    ricerca()
                      ? 'Nessuna persona corrisponde alla ricerca.'
                      : 'Tutte le persone del cantiere sono in una squadra.'
                  }}
                </p>
              }
            </div>
          </section>

          @if (componi() && scelte().length) {
            <!-- Assegnare più persone insieme (voce 1.12v): la barra compare con la prima selezionata. -->
            <div class="barra-selezione" role="region" aria-label="Persone selezionate">
              <strong>
                {{ scelte().length }} {{ scelte().length === 1 ? 'selezionata' : 'selezionate' }}
              </strong>
              <mat-form-field class="destinazione" subscriptSizing="dynamic">
                <mat-label>Aggiungi alla squadra</mat-label>
                <mat-select
                  [value]="destinazione()"
                  (selectionChange)="destinazione.set($event.value)"
                  data-testid="bulk-squad"
                >
                  @for (s of squadre(); track s.capo.id) {
                    <mat-option [value]="s.capo.id">{{ nome(s.capo) }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>
              <span class="spazio"></span>
              <button mat-button (click)="annullaSelezione()">Annulla</button>
              <button
                mat-flat-button
                (click)="aggiungiSelezionate()"
                [disabled]="!destinazione() || salvataggio()"
                data-testid="bulk-add"
              >
                Aggiungi
              </button>
            </div>
          }

          @if (!componi() && puoConfermare() && tutteDaConfermare().length) {
            <!-- Sul telefono la conferma di tutto resta a portata di pollice. -->
            <div class="barra-conferma">
              <span>
                <strong>{{ tutteDaConfermare().length }} da confermare</strong>
                <span class="aiuto-barra">in tutte le squadre</span>
              </span>
              <button
                mat-flat-button
                (click)="conferma(tutteDaConfermare())"
                [disabled]="salvataggio()"
              >
                Conferma tutte
              </button>
            </div>
          }
        }
      } @else {
        @if (miaVista()?.me; as me) {
          <app-compiti-del-giorno [giorno]="giorno()" [nome]="me.firstName + ' ' + me.lastName" />
          @if (!me.siteId) {
            <p class="vuoto">
              Non sei impegnato su un cantiere: chiedi al capocantiere di assegnarti.
            </p>
          } @else {
            <article class="squadra" aria-labelledby="t-mia">
              <header>
                <h2 id="t-mia">{{ me.squadName ?? 'La tua giornata' }}</h2>
                @if (cantiereMio(); as c) {
                  <span class="conta">{{ c }}</span>
                }
              </header>
              @for (p of miaVista()!.people; track p.id) {
                <app-riga-ore
                  [persona]="p"
                  [riga]="rigaDi(p.id)"
                  [giorno]="giorno()"
                  [modo]="guidoLaSquadra() || p.id === me.id ? 'operaio' : 'nome'"
                  [capo]="!!p.squadId && p.id === p.squadId"
                  [tu]="p.id === me.id"
                  (inviaOre)="invia(p, $event)"
                />
              }
            </article>
          }
        } @else {
          <section class="vuoto">
            <h2>Il tuo utente non è collegato all'elenco personale</h2>
            <p>Chiedi all'ufficio di collegarlo alla tua scheda per segnare le ore.</p>
          </section>
        }
      }
    </div>
  `,
  styles: `
    section {
      margin-bottom: 32px;
    }
    h2 {
      margin: 0 0 12px;
      font: var(--mat-sys-title-medium);
    }
    .page-header .esporta {
      margin-left: auto;
    }
    app-scelta-giorno {
      display: block;
      margin-bottom: 16px;
    }
    .avviso {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 8px 12px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface-container-high);
      font: var(--mat-sys-body-medium);
    }
    .aiuto,
    .vuoto {
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-medium);
    }
    .aiuto {
      margin: -4px 0 12px;
    }
    .scheletro {
      height: 160px;
      margin-bottom: 16px;
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface-container-high);
    }
    .squadra {
      margin-bottom: 16px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface-container-low);
      overflow: hidden;
    }
    .modalita {
      margin-bottom: 16px;
    }
    .modalita mat-icon {
      margin-right: 8px;
      vertical-align: middle;
    }
    .riepilogo {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin: 0 0 16px;
      padding: 0;
      list-style: none;
    }
    .riepilogo li {
      padding: 6px 12px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface-container-lowest);
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-medium);
    }
    .riepilogo strong {
      margin-right: 2px;
      color: var(--mat-sys-on-surface);
      font: var(--mat-sys-title-medium);
    }
    .squadra header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 16px;
      min-height: 56px;
      padding: 6px 12px 6px 16px;
      background: var(--mat-sys-surface-container);
    }
    .squadra.chiusa header {
      background: var(--mat-sys-surface-container-low);
    }
    .titolo {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .squadra header h2,
    .squadra header h3 {
      margin: 0;
      font: var(--mat-sys-title-medium);
      white-space: nowrap;
    }
    .apri {
      display: flex;
      flex: 1 1 auto;
      align-items: center;
      gap: 8px;
      min-width: 0;
      margin: -6px 0 -6px -10px;
      padding: 6px 10px;
      border: none;
      border-radius: var(--mat-sys-corner-medium);
      background: none;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    .apri:hover {
      background: var(--mat-sys-surface-container-high);
    }
    .apri:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
    }
    .squadra:not(:has(.apri)) header .titolo {
      flex: 1;
    }
    .avanzamento {
      width: 120px;
      height: 6px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-surface-container-highest);
      overflow: hidden;
    }
    .avanzamento span {
      display: block;
      height: 100%;
      background: var(--mat-sys-primary);
    }
    .aggiungi-riga {
      padding: 10px 16px 12px;
      border-top: 1px dashed var(--mat-sys-outline-variant);
    }
    .barra-conferma {
      display: none;
    }
    .seleziona-tutte {
      padding: 8px 16px;
      background: var(--mat-sys-surface-container);
    }
    .riga-libera {
      display: flex;
      align-items: center;
      border-top: 1px solid var(--mat-sys-outline-variant);
    }
    .elenco .riga-libera:first-child {
      border-top: none;
    }
    .riga-libera app-riga-ore {
      flex: 1;
      min-width: 0;
      border-top: none;
    }
    .riga-libera .casella {
      flex: none;
      width: 40px;
      margin-left: 8px;
    }
    .riga-libera.selezionata {
      background: var(--mat-sys-surface-container-highest);
    }
    .barra-selezione {
      position: sticky;
      bottom: 12px;
      z-index: 2;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 12px;
      margin-top: 12px;
      padding: 8px 12px 8px 20px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface-container-high);
      color: var(--mat-sys-on-surface);
      box-shadow: var(--mat-sys-level3);
    }
    .barra-selezione .destinazione {
      width: 260px;
    }

    /* Telefono: la barra «Conferma tutte» resta in basso; l'avanzamento lascia spazio al nome. */
    @media (max-width: 760px) {
      .avanzamento {
        display: none;
      }
      .conferma-squadra {
        flex: 1 1 100%;
      }
      .modalita {
        display: flex;
      }
      .riepilogo {
        flex-wrap: nowrap;
      }
      .riepilogo li {
        flex: 1;
        padding: 6px 8px;
        text-align: center;
        font: var(--mat-sys-body-small);
      }
      .modalita mat-button-toggle {
        flex: 1;
      }
      .barra-conferma {
        position: sticky;
        bottom: 0;
        z-index: 1;
        display: flex;
        align-items: center;
        gap: 12px;
        margin: 0 -16px;
        padding: 12px 16px;
        border-top: 1px solid var(--mat-sys-outline-variant);
        background: var(--mat-sys-surface-container-lowest);
      }
      .barra-selezione .destinazione {
        flex: 1 1 100%;
        width: auto;
      }
      .barra-selezione .spazio {
        display: none;
      }
      .barra-selezione > button {
        flex: 1;
      }
      .barra-conferma > span {
        display: flex;
        flex: 1;
        flex-direction: column;
      }
      .aiuto-barra {
        color: var(--mat-sys-on-surface-variant);
        font: var(--mat-sys-body-small);
      }
    }
    .senza-utente {
      color: var(--mat-sys-error);
    }
    .conta {
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-medium);
    }
    .spazio {
      flex: 1;
    }
    .aggiungi {
      width: min(100%, 360px);
    }
    .squadra app-riga-ore:first-of-type {
      border-top: none;
    }
    .opzione-dettaglio {
      margin-left: 8px;
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-small);
    }
    .ricerca {
      width: min(100%, 480px);
      margin-bottom: 12px;
    }
    .elenco {
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-medium);
      overflow: hidden;
    }
    .elenco app-riga-ore:first-child {
      border-top: none;
    }
    .elenco .vuoto {
      margin: 0;
      padding: 16px;
    }
    /* Chi ha appena cambiato posto si fa notare un momento: dice dove è finito. */
    .appena {
      animation: appena 1.2s ease-out;
    }
    @keyframes appena {
      from {
        background: var(--mat-sys-tertiary-container);
      }
      to {
        background: transparent;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .appena {
        animation: none;
      }
    }
  `,
})
export class GestioneSquadrePage implements OnInit {
  private readonly corrente = inject(CantiereCorrenteService);
  private readonly service = inject(SquadreService);
  private readonly personale = inject(PersonaleService);
  private readonly ore = inject(OreService);
  private readonly profile = inject(ProfiloService);
  private readonly dialog = inject(MatDialog);
  private readonly snack = inject(MatSnackBar);

  readonly nomeCompleto = nomeCompleto;
  readonly nome = nomeSquadra;
  readonly assegnabile = assegnabile;

  readonly oggi = giornoIso();
  readonly giorno = signal(this.oggi);
  readonly caricamento = signal(true);
  readonly salvataggio = signal(false);
  readonly offline = signal(false);
  readonly persone = signal<Persona[]>([]);
  readonly vista = signal<VistaOre | null>(null);
  readonly ricerca = signal('');
  /** Testo dei campi «Aggiungi persona», per caposquadra. */
  private readonly testi = signal<Record<string, string>>({});
  /** L'ultima persona spostata: la si evidenzia dove è finita. */
  readonly appena = signal<ReadonlySet<string>>(new Set());
  /** Persone selezionate in «Componi squadre» per assegnarle insieme (voce 1.12v), per id. */
  private readonly selezione = signal<ReadonlySet<string>>(new Set());
  /** Il caposquadra della squadra scelta nella barra. */
  readonly destinazione = signal<string | null>(null);
  /** Il capocantiere compone le squadre o segna le ore del giorno, mai le due cose insieme (voce 1.12t). */
  readonly modalita = signal<'componi' | 'ore'>('ore');
  readonly componi = computed(() => this.modalita() === 'componi');
  /** Le squadre richiuse, per id del caposquadra. */
  private readonly chiuse = signal<ReadonlySet<string>>(new Set());
  /** Per operaio e caposquadra: da dove vengono le ore («mine» o «team»). */
  private readonly ambito = signal<Ambito>({ tipo: 'mine' });

  /** Vista del capocantiere: chi vede l'elenco personale. Gli altri vedono la propria squadra. */
  readonly capocantiere = signal(false);
  /** Il cantiere scelto nell'intestazione (ADR 0064). */
  readonly cantiere = computed(() => this.corrente.id() ?? '');
  readonly squadre = computed(() => squadreDelCantiere(this.persone(), this.cantiere()));
  readonly libere = computed(() => personeSenzaSquadra(this.persone(), this.cantiere()));
  readonly visibili = computed(() => this.libere().filter((p) => corrisponde(p, this.ricerca())));
  /** Le persone che si possono selezionare tra quelle trovate dalla ricerca. */
  readonly selezionabili = computed(() => this.visibili().filter(assegnabile));
  /** Le persone selezionate e ancora assegnabili (la ricerca non toglie la selezione). */
  readonly scelte = computed(() =>
    this.libere().filter((p) => assegnabile(p) && this.selezione().has(p.id)),
  );
  readonly tutteSelezionate = computed(
    () =>
      this.selezionabili().length > 0 &&
      this.selezionabili().every((p) => this.selezione().has(p.id)),
  );
  readonly suggerimenti = computed(() =>
    this.ricerca().trim() ? this.visibili().slice(0, SUGGERIMENTI) : [],
  );
  readonly miaVista = computed(() => (this.capocantiere() ? null : this.vista()));
  readonly guidoLaSquadra = computed(() => this.ambito().tipo === 'team');
  readonly cantiereMio = computed(() => {
    const v = this.miaVista();
    const c = v?.sites.find((s) => s.id === v.me?.siteId);
    return c ? `${c.code ? c.code + ' · ' : ''}${c.name}` : '';
  });
  /** Le persone di cui il capocantiere segna le ore: le squadre e chi è della ditta senza squadra. */
  private readonly conLeOre = computed(() => [
    ...this.squadre().flatMap((s) => [s.capo, ...s.membri]),
    ...this.libere().filter((p) => this.conOre(p)),
  ]);
  readonly tutteDaConfermare = computed(() =>
    daConfermare(this.conLeOre().map((p) => this.rigaDi(p.id))),
  );
  readonly riepilogo = computed(() => {
    const righe = this.conLeOre().map((p) => this.rigaDi(p.id));
    return {
      daConfermare: this.tutteDaConfermare().length,
      nonInviate: righe.filter((r) => !r?.workerSentAt && !r?.confirmedAt).length,
      confermate: righe.filter((r) => r?.confirmedAt).length,
    };
  });
  /** Righe del giorno, per persona. */
  private readonly righe = computed(() => {
    const perPersona = new Map<string, RigaOre>();
    for (const r of this.vista()?.rows ?? []) {
      if (r.workDate === this.giorno()) {
        perPersona.set(r.workerId, r);
      }
    }
    return perPersona;
  });

  constructor() {
    // Cambiando giorno o cantiere si rileggono le ore.
    effect(() => {
      const giorno = this.giorno();
      const cantiere = this.cantiere();
      untracked(() => {
        if (!this.caricamento()) {
          void this.caricaOre(giorno, cantiere);
        }
      });
    });
  }

  vedeOre(): boolean {
    return this.profile.hasPermission('maestranze-personale:view');
  }

  puoConfermare(): boolean {
    return this.profile.hasPermission('maestranze-personale:edit');
  }

  puoModificare(): boolean {
    return this.profile.hasPermission('maestranze-elenco:edit');
  }

  /** Il selettore compare solo a chi può sia comporre le squadre sia vedere le ore. */
  dueModalita(): boolean {
    return this.puoModificare() && this.vedeOre();
  }

  chiusa(s: SquadraDiCapo): boolean {
    return this.chiuse().has(s.capo.id);
  }

  apriChiudi(s: SquadraDiCapo): void {
    this.chiuse.update((c) => {
      const nuove = new Set(c);
      if (!nuove.delete(s.capo.id)) {
        nuove.add(s.capo.id);
      }
      return nuove;
    });
  }

  confermateIn(s: SquadraDiCapo): number {
    return [s.capo, ...s.membri].filter((m) => this.rigaDi(m.id)?.confirmedAt).length;
  }

  async ngOnInit(): Promise<void> {
    try {
      await this.profile.load();
      this.capocantiere.set(this.profile.hasPermission('maestranze-elenco:view'));
      if (this.capocantiere()) {
        // Chi non vede le ore ma compone le squadre parte (e resta) su «Componi squadre».
        if (this.puoModificare() && !this.vedeOre()) {
          this.modalita.set('componi');
        }
        this.persone.set(await this.personale.load());
      } else {
        this.ambito.set({
          tipo: this.profile.hasPermission('maestranze-squadra:view') ? 'team' : 'mine',
        });
      }
      await this.caricaOre(this.giorno(), this.cantiere());
    } finally {
      this.caricamento.set(false);
    }
  }

  rigaDi(personaId: string): RigaOre | undefined {
    return this.righe().get(personaId);
  }

  /** Le ore delle persone senza squadra si segnano solo per chi è della ditta e lavora su questo cantiere. */
  conOre(p: Persona): boolean {
    return this.vedeOre() && p.kind === 'company' && p.siteId === this.cantiere();
  }

  etichetteDi(p: Persona): string[] {
    return [
      ...(p.kind === 'company' ? [] : [p.companyName || ETICHETTE_TIPO[p.kind]]),
      ...(p.siteId ? [] : ['Disponibile']),
    ];
  }

  daConfermareIn(s: SquadraDiCapo): RigaOre[] {
    return daConfermare([s.capo, ...s.membri].map((m) => this.rigaDi(m.id)));
  }

  tipo(p: Persona): string {
    return ETICHETTE_TIPO[p.kind];
  }

  scrivi(capoId: string, testo: string): void {
    this.testi.update((t) => ({ ...t, [capoId]: testo }));
  }

  /** Le persone libere della ditta che corrispondono a ciò che si scrive nel campo della squadra. */
  candidati(capoId: string): Persona[] {
    const testo = this.testi()[capoId] ?? '';
    return this.libere()
      .filter((p) => assegnabile(p) && corrisponde(p, testo))
      .slice(0, SUGGERIMENTI);
  }

  async aggiungi(evento: MatAutocompleteSelectedEvent, capo: Persona): Promise<void> {
    const p = this.persone().find((x) => x.id === evento.option.value);
    if (p) {
      await this.assegna(p, capo);
    }
  }

  selezionata(p: Persona): boolean {
    return this.selezione().has(p.id);
  }

  seleziona(p: Persona, si: boolean): void {
    this.selezione.update((s) => {
      const nuova = new Set(s);
      if (si) {
        nuova.add(p.id);
      } else {
        nuova.delete(p.id);
      }
      return nuova;
    });
    // Con una squadra sola la destinazione è già scelta.
    if (si && !this.destinazione() && this.squadre().length === 1) {
      this.destinazione.set(this.squadre()[0].capo.id);
    }
  }

  /** Toccare la riga seleziona la persona; i comandi della riga (casella, menu) fanno da sé. */
  tocca(p: Persona, evento: MouseEvent): void {
    const dove = evento.target as HTMLElement | null;
    if (!this.componi() || !assegnabile(p) || dove?.closest('button, a, input, mat-checkbox')) {
      return;
    }
    this.seleziona(p, !this.selezionata(p));
  }

  selezionaTutte(si: boolean): void {
    for (const p of this.selezionabili()) {
      this.seleziona(p, si);
    }
  }

  annullaSelezione(): void {
    this.selezione.set(new Set());
    this.destinazione.set(null);
  }

  /** Aggiunge le persone selezionate alla squadra scelta: una assegnazione per persona, dalla outbox. */
  async aggiungiSelezionate(): Promise<void> {
    const capo = this.squadre().find((s) => s.capo.id === this.destinazione())?.capo;
    const scelte = this.scelte();
    if (!capo || scelte.length === 0) {
      return;
    }
    this.salvataggio.set(true);
    const fatte: string[] = [];
    try {
      for (const p of scelte) {
        try {
          await this.service.assegna(p, capo);
          fatte.push(p.id);
        } catch {
          // Le altre restano fatte; il messaggio dice quante non sono riuscite.
        }
      }
    } finally {
      this.salvataggio.set(false);
    }
    const mancate = scelte.length - fatte.length;
    this.annullaSelezione();
    const squadra = nomeSquadra(capo).toLowerCase();
    await this.dopo(
      fatte,
      `${fatte.length === 1 ? '1 persona aggiunta' : `${fatte.length} persone aggiunte`} alla ${squadra}` +
        (mancate ? `; ${mancate} non aggiunte, riprova` : ''),
    );
  }

  async assegna(p: Persona, capo: Persona): Promise<void> {
    await this.service.assegna(p, capo);
    await this.dopo(p.id, `${nomeCompleto(p)} è nella ${nomeSquadra(capo).toLowerCase()}`);
  }

  async togli(p: Persona): Promise<void> {
    await this.service.togli(p);
    await this.dopo(p.id, `${nomeCompleto(p)} è tornato tra le persone senza squadra`);
  }

  async nomina(p: Persona): Promise<void> {
    await this.service.nomina(p, this.cantiere());
    // La nomina dà il ruolo «Caposquadra» all'utente della scheda (voce 1.12s): senza utente non entra come caposquadra.
    const senzaRuolo = p.userId
      ? ''
      : ', ma senza utente collegato non riceve il ruolo Caposquadra';
    await this.dopo(null, `${nomeCompleto(p)} è caposquadra${senzaRuolo}`);
  }

  senzaUtente(p: Persona): string {
    return `${nomeCompleto(p)} non ha un utente collegato: non riceve il ruolo Caposquadra`;
  }

  async revoca(s: SquadraDiCapo): Promise<void> {
    if (s.membri.length > 0) {
      const ok = await openConfirm(this.dialog, {
        title: 'Revocare il caposquadra?',
        message:
          `${nomeCompleto(s.capo)} non guiderà più la squadra. ` +
          `${s.membri.length === 1 ? 'La persona della squadra torna' : `Le ${s.membri.length} persone della squadra tornano`} ` +
          'tra quelle senza squadra.',
        confirm: 'Revoca caposquadra',
      });
      if (!ok) return;
    }
    await this.service.revoca(s.capo);
    await this.dopo(s.capo.id, `${nomeCompleto(s.capo)} non è più caposquadra`);
  }

  /** Il capocantiere corregge o conferma le ore di una persona. */
  async correggi(p: Persona, cambio: CambioCapocantiere): Promise<void> {
    const prima = this.rigaDi(p.id);
    const siteId = prima?.siteId ?? this.cantiere();
    if (!siteId) {
      return;
    }
    const riga = await this.ore.salvaCapocantiere(
      p.id,
      siteId,
      this.giorno(),
      datiCapocantiere(prima, cambio),
    );
    this.sostituisci([riga]);
    if (cambio.confirmed) {
      this.snack.open(`Ore di ${nomeCompleto(p)} confermate`, undefined, { duration: 2500 });
    }
  }

  /** Conferma più righe insieme: una squadra o, dalla barra del telefono, tutte. */
  async conferma(righe: readonly RigaOre[]): Promise<void> {
    this.salvataggio.set(true);
    try {
      const nuove: RigaOre[] = [];
      for (const r of righe) {
        nuove.push(
          await this.ore.salvaCapocantiere(
            r.workerId,
            r.siteId,
            r.workDate,
            datiCapocantiere(r, { confirmed: true }),
          ),
        );
      }
      this.sostituisci(nuove);
      this.snack.open(
        `Confermate le ore di ${nuove.length} ${nuove.length === 1 ? 'persona' : 'persone'}`,
        undefined,
        { duration: 3000 },
      );
    } finally {
      this.salvataggio.set(false);
    }
  }

  /** L'operaio (o il caposquadra per lui) invia le ore al capocantiere. */
  async invia(p: PersonaOre, dati: DatiOperaio): Promise<void> {
    const siteId = this.rigaDi(p.id)?.siteId ?? p.siteId;
    if (!siteId) {
      this.snack.open(`${p.firstName} non è impegnato su un cantiere`, 'OK');
      return;
    }
    const riga = await this.ore.salvaOperaio(p.id, siteId, this.giorno(), dati);
    this.sostituisci([riga]);
    this.snack.open('Ore inviate al capocantiere', undefined, { duration: 2500 });
  }

  esporta(): void {
    const v = this.vista();
    if (!v) {
      return;
    }
    const ditta = new Set(v.people.filter((p) => p.kind === 'company').map((p) => p.id));
    const righe = v.rows.filter((r) => ditta.has(r.workerId));
    const blob = new Blob(['﻿' + csvOre(v, righe)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const c = this.corrente.cantiere();
    a.href = url;
    a.download = `ore-${c?.code ?? 'cantiere'}-${this.giorno()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  private async caricaOre(giorno: string, cantiere: string): Promise<void> {
    let ambito: Ambito | null = this.ambito();
    if (this.capocantiere()) {
      ambito = this.vedeOre() && cantiere ? { tipo: 'site', siteId: cantiere } : null;
    }
    if (!ambito) {
      this.vista.set(null);
      return;
    }
    let { vista, offline } = await this.ore.load(ambito, giorno, giorno);
    // Chi ha il permesso della squadra ma oggi non ne guida una scrive solo la propria riga.
    if (ambito.tipo === 'team' && !vista.me) {
      this.ambito.set({ tipo: 'mine' });
      ({ vista, offline } = await this.ore.load({ tipo: 'mine' }, giorno, giorno));
    }
    // Una risposta arrivata dopo un cambio di giorno o di cantiere non vale più.
    if (this.giorno() === giorno && this.cantiere() === cantiere) {
      this.vista.set(vista);
      this.offline.set(offline);
    }
  }

  private sostituisci(nuove: RigaOre[]): void {
    const id = new Set(nuove.map((r) => r.id));
    this.vista.update((v) =>
      v ? { ...v, rows: [...v.rows.filter((r) => !id.has(r.id)), ...nuove] } : v,
    );
  }

  private async dopo(
    spostate: string | readonly string[] | null,
    messaggio: string,
  ): Promise<void> {
    this.persone.set(await this.personale.load());
    this.appena.set(
      new Set(spostate == null ? [] : typeof spostate === 'string' ? [spostate] : spostate),
    );
    this.snack.open(messaggio, 'OK', { duration: 3000 });
  }
}
