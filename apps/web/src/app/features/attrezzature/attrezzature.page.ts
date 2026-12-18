import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatMenuModule } from '@angular/material/menu';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { firstValueFrom } from 'rxjs';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { openConfirm } from '../../shared/dialogo-conferma';
import { DatiImportExcel, ImportaExcelDialog } from '../../shared/importa-excel.dialog';
import { euro } from '../../shared/euro';
import { CantieriService } from '../cantieri/cantieri.service';
import { CALENDARIO_PREDEFINITO, Calendario } from '../gantt/gantt.calendario';
import { GanttService } from '../gantt/gantt.service';
import {
  AttrezzaturaDialog,
  DatiDialogoAttrezzatura,
  EsitoDialogoAttrezzatura,
  Opzione,
} from './attrezzatura.dialog';
import {
  Attrezzatura,
  ETICHETTE_ORIGINE,
  ETICHETTE_STATO_MEZZO,
  Origine,
  Segnalazione,
  categorie,
  corrisponde,
  dataIt,
  dismessa,
  libere,
  maturato,
  scadenze,
  sulCantiere,
  testoScadenza,
} from './attrezzature.model';
import { RigaImportAttrezzatura, esportaParco, righeImport } from './attrezzature.excel';
import { AttrezzatureService } from './attrezzature.service';
import { CaricaDialog, DatiDialogoCarica, EsitoDialogoCarica } from './carica.dialog';
import { CantiereCorrenteService } from '../../core/cantiere-corrente/cantiere-corrente.service';

export type Modo = 'parco' | 'inventario' | 'noleggi';

interface Filtro {
  chiave: string;
  etichetta: string;
  prova: (a: Attrezzatura) => boolean;
}

const TITOLI: Record<Modo, string> = {
  parco: 'Parco di proprietà',
  inventario: 'Inventario di cantiere',
  noleggi: 'Noleggi e acquisti',
};

/**
 * Attrezzature (voce 1.16a), una pagina per tre voci di menu:
 * - «Parco di proprietà»: l'elenco unico dell'impresa, dove si trova ogni cosa e cosa è libero;
 * - «Inventario di cantiere»: cosa c'è sul cantiere scelto (parco caricato, noleggi, acquisti), con «Carica dal parco»;
 * - «Noleggi e acquisti»: per cantiere, con le scadenze dei noleggi e il costo maturato.
 */
@Component({
  selector: 'app-attrezzature',
  imports: [
    FormsModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatMenuModule,
    MatSelectModule,
  ],
  template: `
    <div class="page">
      <div class="page-header">
        <h1>{{ titolo }}</h1>
        <span class="subtitle">{{ sottotitolo() }}</span>
        <span class="spacer"></span>
        @if (modo === 'parco') {
          <button mat-stroked-button [matMenuTriggerFor]="menuExcel" data-testid="equipment-excel">
            <mat-icon>table_view</mat-icon>Excel<mat-icon iconPositionEnd>arrow_drop_down</mat-icon>
          </button>
          <mat-menu #menuExcel="matMenu">
            <button mat-menu-item [disabled]="daEsportare().length === 0" (click)="esporta()">
              <mat-icon>download</mat-icon>
              <span
                >Esporta in Excel ({{ daEsportare().length }}
                {{ daEsportare().length === 1 ? 'attrezzatura' : 'attrezzature' }})</span
              >
            </button>
            @if (puo('attrezzature-parco:edit')) {
              <button mat-menu-item (click)="importa()" data-testid="import-equipment">
                <mat-icon>upload</mat-icon><span>Importa da Excel</span>
              </button>
            }
          </mat-menu>
        }
        @if (modo === 'parco' && puo('attrezzature-parco:edit')) {
          <button mat-flat-button (click)="nuova('owned')" data-testid="new-equipment">
            <mat-icon>add</mat-icon>Aggiungi al parco
          </button>
        }
        @if (modo === 'inventario' && puo('attrezzature-inventario:edit') && cantiere()) {
          <button mat-flat-button (click)="carica()" data-testid="load-from-fleet">
            <mat-icon>local_shipping</mat-icon>Carica dal parco
          </button>
        }
        @if (modo === 'inventario' && puo('attrezzature-noleggi:edit') && cantiere()) {
          <button mat-stroked-button class="secondario" (click)="nuova('rented')">
            <mat-icon>add</mat-icon>Noleggio o acquisto
          </button>
        }
        @if (modo === 'noleggi' && puo('attrezzature-noleggi:edit')) {
          <button mat-flat-button (click)="nuova('rented')" data-testid="new-rental">
            <mat-icon>add</mat-icon>Noleggio o acquisto
          </button>
        }
      </div>

      @if (offline()) {
        <p class="offline" role="status">
          <mat-icon aria-hidden="true">cloud_off</mat-icon>Sei offline: vedi i dati dell'ultimo
          aggiornamento. Le modifiche partono quando torna la rete.
        </p>
      }

      @if (caricamento()) {
        <div class="elenco" aria-busy="true" aria-label="Caricamento delle attrezzature">
          @for (n of [1, 2, 3, 4]; track n) {
            <div class="riga scheletro" aria-hidden="true">
              <span></span><span></span><span></span>
            </div>
          }
        </div>
      } @else if (modo === 'inventario' && !cantiere()) {
        <section class="vuoto">
          <mat-icon aria-hidden="true">location_on</mat-icon>
          <h2>Scegli un cantiere</h2>
          <p>
            Vedrai le attrezzature di proprietà caricate, i noleggi e gli acquisti del cantiere.
          </p>
        </section>
      } @else if (base().length === 0) {
        <section class="vuoto">
          <mat-icon aria-hidden="true">{{
            modo === 'noleggi' ? 'receipt_long' : 'construction'
          }}</mat-icon>
          <h2>{{ testoVuoto() }}</h2>
          @if (modo === 'parco' && puo('attrezzature-parco:edit')) {
            <p>
              Inserisci mezzi e attrezzature dell'impresa: quelle importanti con targa e scadenze,
              le altre (puntelli, casseri…) a quantità.
            </p>
            <button mat-flat-button (click)="nuova('owned')">
              <mat-icon>add</mat-icon>Aggiungi la prima attrezzatura
            </button>
          } @else if (modo === 'inventario' && puo('attrezzature-inventario:edit')) {
            <p>Carica qui i mezzi del parco o registra un noleggio per questo cantiere.</p>
            <button mat-flat-button (click)="carica()">
              <mat-icon>local_shipping</mat-icon>Carica dal parco
            </button>
          } @else if (modo === 'noleggi' && puo('attrezzature-noleggi:edit')) {
            <p>Registra i mezzi presi a noleggio e le attrezzature comprate per un cantiere.</p>
            <button mat-flat-button (click)="nuova('rented')">
              <mat-icon>add</mat-icon>Registra un noleggio
            </button>
          }
        </section>
      } @else {
        <mat-button-toggle-group
          class="sintesi"
          aria-label="Filtra le attrezzature"
          hideSingleSelectionIndicator
          [value]="filtro()"
          (change)="filtro.set($event.value ?? '')"
        >
          @for (f of filtri; track f.chiave) {
            <mat-button-toggle
              [value]="f.chiave"
              [disabled]="f.chiave !== '' && conta()[f.chiave] === 0"
            >
              <span class="conta">{{ conta()[f.chiave] }}</span> {{ f.etichetta }}
            </mat-button-toggle>
          }
        </mat-button-toggle-group>

        <mat-form-field subscriptSizing="dynamic" class="cerca">
          <mat-label>Cerca per nome, categoria, targa o fornitore</mat-label>
          <input matInput [ngModel]="ricerca()" (ngModelChange)="ricerca.set($event)" />
          <mat-icon matSuffix aria-hidden="true">search</mat-icon>
        </mat-form-field>

        @if (visibili().length === 0) {
          <section class="vuoto">
            <mat-icon aria-hidden="true">filter_alt_off</mat-icon>
            <h2>Nessuna attrezzatura corrisponde ai filtri</h2>
            <button mat-button (click)="filtro.set(''); ricerca.set('')">Azzera i filtri</button>
          </section>
        } @else {
          <div class="elenco">
            <div class="intestazione">
              <span>Attrezzatura</span>
              <span>{{
                modo === 'parco'
                  ? 'Dove si trova'
                  : modo === 'inventario'
                    ? 'Provenienza'
                    : 'Cantiere e periodo'
              }}</span>
              <span>Stato e scadenze</span>
              <span class="dx">{{ intestazioneUltima() }}</span>
            </div>
            <div class="righe" role="list">
              @for (a of visibili(); track a.id) {
                <div class="riga" role="listitem" [class.spenta]="dismessa(a)">
                  <button type="button" class="col-nome" (click)="apri(a)">
                    <span
                      class="icona"
                      [class.rented]="a.origin === 'rented'"
                      [class.purchased]="a.origin === 'purchased'"
                      aria-hidden="true"
                    >
                      <mat-icon>{{ icona(a) }}</mat-icon>
                    </span>
                    <span class="testi">
                      <span class="titolo">{{ a.name }}</span>
                      <span class="sotto">{{ dettaglio(a) }}</span>
                    </span>
                  </button>
                  <span class="col-dove">
                    @switch (modo) {
                      @case ('parco') {
                        @if (a.soldOn) {
                          Venduta il {{ data(a.soldOn) }}
                        } @else {
                          @for (c of suQuestoCantiere(a); track c.id) {
                            <span
                              >{{ a.detailed ? '' : c.quantity + ' · '
                              }}{{ nomeCantiere(c.siteId) }}</span
                            >
                          }
                          @if (libere(a) > 0) {
                            <span class="libero">
                              <mat-icon aria-hidden="true">event_available</mat-icon>
                              {{ a.detailed ? 'Disponibile' : libere(a) + ' disponibili' }}
                            </span>
                          }
                        }
                      }
                      @case ('inventario') {
                        <span>{{ origini[a.origin] }}</span>
                        @if (a.supplier) {
                          <span class="sotto">{{ a.supplier }}</span>
                        }
                      }
                      @default {
                        <span>{{ nomeCantiere(a.siteId) }}</span>
                        <span class="sotto">{{ periodo(a) }}</span>
                      }
                    }
                  </span>
                  <span class="col-stato">
                    @if (a.condition !== 'ok') {
                      <span class="chip errore"
                        ><mat-icon aria-hidden="true">build_circle</mat-icon
                        >{{ stati[a.condition] }}</span
                      >
                    }
                    @for (s of scadenzeDi(a).slice(0, 2); track s.cosa) {
                      <span class="chip" [class.errore]="s.livello === 'scaduta'"
                        ><mat-icon aria-hidden="true">event</mat-icon>{{ testoScadenza(s) }}</span
                      >
                    }
                    @if (a.returnedOn) {
                      <span class="sotto">Restituita il {{ data(a.returnedOn) }}</span>
                    } @else if (a.condition === 'ok' && scadenzeDi(a).length === 0) {
                      <span class="ok"
                        ><mat-icon aria-hidden="true">check_circle</mat-icon>In ordine</span
                      >
                    }
                  </span>
                  <span class="col-ultima">
                    @if (modo === 'inventario') {
                      @if (a.origin === 'owned') {
                        <span class="num grande">{{ sulCantiere(a, cantiere()) }}</span>
                        @if (puo('attrezzature-inventario:edit')) {
                          <button
                            mat-button
                            (click)="carica(a)"
                            [attr.aria-label]="'Cambia quantità o rilascia ' + a.name"
                          >
                            {{ a.detailed ? 'Rilascia' : 'Cambia' }}
                          </button>
                        }
                      } @else {
                        <span class="num grande">{{ a.quantity }}</span>
                      }
                    } @else {
                      <span class="num">{{ importo(a) }}</span>
                      @if (modo === 'noleggi' && maturatoDi(a) !== null) {
                        <span class="sotto">maturato {{ euro(maturatoDi(a)!) }}</span>
                      }
                    }
                  </span>
                </div>
              }
            </div>
          </div>
        }
      }
    </div>
  `,
  styles: `
    .spacer {
      flex: 1;
    }
    .secondario {
      margin-left: 8px;
    }
    .offline {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 10px 16px;
      margin: 0 0 16px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface-container-high);
      color: var(--mat-sys-on-surface-variant);
    }
    .sintesi {
      display: flex;
      flex-wrap: wrap;
      width: fit-content;
      max-width: 100%;
      margin-bottom: 16px;
    }
    .sintesi mat-button-toggle {
      flex: 0 0 auto;
    }
    .conta {
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      margin-right: 4px;
    }
    .cerca {
      width: 100%;
      max-width: 520px;
      margin-bottom: 20px;
    }
    /* Le righe sono la lista; l'intestazione (ordinamento, selezione) resta fuori. */
    .righe {
      display: contents;
    }
    .elenco {
      display: flex;
      flex-direction: column;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface);
      overflow: hidden;
    }
    .intestazione,
    .riga {
      display: grid;
      grid-template-columns: minmax(0, 2.2fr) minmax(140px, 1.3fr) minmax(170px, 1.4fr) minmax(
          120px,
          0.8fr
        );
      align-items: center;
      column-gap: 20px;
      padding: 0 20px;
    }
    .intestazione {
      min-height: 44px;
      background: var(--mat-sys-surface-container-low);
      border-bottom: 1px solid var(--mat-sys-outline-variant);
      font: var(--mat-sys-label-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .dx {
      text-align: right;
    }
    .riga {
      min-height: 56px;
      padding-block: 10px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
      transition: background-color 150ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    .riga:last-child {
      border-bottom: 0;
    }
    .riga:hover {
      background: var(--mat-sys-surface-container-low);
    }
    .riga.spenta {
      color: var(--mat-sys-on-surface-variant);
    }
    .col-nome {
      display: flex;
      align-items: center;
      gap: 14px;
      min-width: 0;
      padding: 4px 0;
      border: 0;
      background: none;
      color: inherit;
      text-align: left;
      cursor: pointer;
      font: inherit;
    }
    .col-nome:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 2px;
      border-radius: var(--mat-sys-corner-extra-small);
    }
    .icona {
      display: grid;
      place-items: center;
      flex: 0 0 40px;
      height: 40px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
    }
    .icona.rented {
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .icona.purchased {
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
    }
    .testi {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }
    .titolo {
      font: var(--mat-sys-title-small);
    }
    .sotto {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .col-dove,
    .col-stato,
    .col-ultima {
      display: flex;
      flex-direction: column;
      gap: 4px;
      min-width: 0;
    }
    .col-stato {
      align-items: flex-start;
    }
    .col-ultima {
      align-items: flex-end;
      text-align: right;
    }
    .libero,
    .ok {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-weight: 500;
    }
    .libero {
      color: var(--mat-sys-primary);
    }
    .ok {
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-small);
    }
    .libero mat-icon,
    .ok mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
    .chip {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 10px 2px 6px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-tertiary);
      color: var(--mat-sys-on-tertiary);
      font: var(--mat-sys-label-small);
      white-space: nowrap;
    }
    .chip.errore {
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
    .chip mat-icon {
      font-size: 14px;
      width: 14px;
      height: 14px;
    }
    .num {
      font-variant-numeric: tabular-nums;
    }
    .grande {
      font: var(--mat-sys-title-medium);
    }
    .scheletro span {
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
    @keyframes luccica {
      to {
        background-position: -200% 0;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .scheletro span {
        animation: none;
      }
      .riga {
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
      max-width: 48ch;
    }
    @media (max-width: 900px) {
      .intestazione {
        display: none;
      }
      .sintesi {
        flex-wrap: nowrap;
        overflow-x: auto;
        scrollbar-width: none;
      }
      .riga {
        grid-template-columns: 1fr auto;
        grid-template-areas:
          'nome ultima'
          'dove stato';
        row-gap: 8px;
        padding: 12px 16px;
      }
      .col-nome {
        grid-area: nome;
      }
      .col-dove {
        grid-area: dove;
        font: var(--mat-sys-body-small);
      }
      .col-stato {
        grid-area: stato;
        align-items: flex-end;
      }
      .col-ultima {
        grid-area: ultima;
      }
    }
  `,
})
export class AttrezzaturePage implements OnInit {
  private readonly corrente = inject(CantiereCorrenteService);
  private readonly service = inject(AttrezzatureService);
  private readonly cantieriService = inject(CantieriService);
  private readonly gantt = inject(GanttService);
  private readonly profile = inject(ProfiloService);
  private readonly dialog = inject(MatDialog);
  private readonly snack = inject(MatSnackBar);

  readonly modo: Modo = (inject(ActivatedRoute).snapshot.data['modo'] as Modo) ?? 'parco';
  readonly titolo = TITOLI[this.modo];
  readonly euro = euro;
  readonly data = dataIt;
  readonly origini = ETICHETTE_ORIGINE;
  readonly stati = ETICHETTE_STATO_MEZZO;
  readonly libere = libere;
  readonly sulCantiere = sulCantiere;
  readonly dismessa = dismessa;
  readonly testoScadenza = testoScadenza;

  readonly caricamento = signal(true);
  readonly offline = signal(false);
  readonly tutte = signal<Attrezzatura[]>([]);
  readonly segnalazioni = signal<Segnalazione[]>([]);
  readonly cantieri = signal<Opzione[]>([]);
  private readonly calendari = signal<Map<string, Calendario>>(new Map());
  /**
   * Il cantiere dell'intestazione (ADR 0064). Il parco mostra i mezzi di proprietà su questo cantiere e quelli
   * disponibili in magazzino, non quelli che stanno su altri cantieri.
   */
  readonly cantiere = computed(() => this.corrente.id() ?? '');
  readonly filtro = signal('');
  readonly ricerca = signal('');

  readonly filtri: Filtro[] = this.creaFiltri();

  /** Le attrezzature della voce di menu, prima dei filtri. */
  readonly base = computed(() => {
    const lista = this.tutte();
    const sito = this.cantiere();
    switch (this.modo) {
      case 'parco':
        return lista.filter(
          (a) =>
            a.origin === 'owned' &&
            (!sito || !!a.soldOn || libere(a) > 0 || sulCantiere(a, sito) > 0),
        );
      case 'inventario':
        return lista.filter((a) =>
          a.origin === 'owned'
            ? !a.soldOn && sulCantiere(a, sito) > 0
            : a.siteId === sito && !dismessa(a),
        );
      default:
        return lista.filter((a) => a.origin !== 'owned' && (!sito || a.siteId === sito));
    }
  });

  readonly conta = computed(() => {
    const risultato: Record<string, number> = {};
    for (const f of this.filtri) risultato[f.chiave] = this.base().filter(f.prova).length;
    return risultato;
  });

  readonly visibili = computed(() => {
    const f = this.filtri.find((x) => x.chiave === this.filtro()) ?? this.filtri[0];
    return this.base().filter((a) => f.prova(a) && corrisponde(a, this.ricerca()));
  });

  /** Le attrezzature mostrate nel parco (con i filtri), senza quelle vendute: quelle che finiscono nel file. */
  readonly daEsportare = computed(() => this.visibili().filter((a) => !a.soldOn));

  readonly sottotitolo = computed(() => {
    const n = this.conta()[''] ?? 0;
    return n === 1 ? '1 attrezzatura' : `${n} attrezzature`;
  });

  puo(permesso: string): boolean {
    return this.profile.hasPermission(permesso);
  }

  private creaFiltri(): Filtro[] {
    const conScadenze = (a: Attrezzatura) => scadenze(a).length > 0;
    switch (this.modo) {
      case 'parco':
        return [
          { chiave: '', etichetta: 'Tutte', prova: (a) => !a.soldOn },
          { chiave: 'libere', etichetta: 'Disponibili', prova: (a) => !a.soldOn && libere(a) > 0 },
          {
            chiave: 'cantieri',
            etichetta: 'Su questo cantiere',
            prova: (a) => sulCantiere(a, this.cantiere() || undefined) > 0,
          },
          { chiave: 'scadenze', etichetta: 'Con scadenze', prova: conScadenze },
          {
            chiave: 'guaste',
            etichetta: 'Guaste',
            prova: (a) => !a.soldOn && a.condition !== 'ok',
          },
          { chiave: 'vendute', etichetta: 'Vendute', prova: (a) => !!a.soldOn },
        ];
      case 'inventario':
        return [
          { chiave: '', etichetta: 'Tutte', prova: () => true },
          { chiave: 'owned', etichetta: 'Di proprietà', prova: (a) => a.origin === 'owned' },
          { chiave: 'rented', etichetta: 'A noleggio', prova: (a) => a.origin === 'rented' },
          { chiave: 'purchased', etichetta: 'Acquistate', prova: (a) => a.origin === 'purchased' },
          { chiave: 'scadenze', etichetta: 'Con scadenze', prova: conScadenze },
        ];
      default:
        return [
          { chiave: '', etichetta: 'In corso', prova: (a) => !dismessa(a) },
          {
            chiave: 'rented',
            etichetta: 'A noleggio',
            prova: (a) => a.origin === 'rented' && !a.returnedOn,
          },
          { chiave: 'purchased', etichetta: 'Acquistate', prova: (a) => a.origin === 'purchased' },
          { chiave: 'scadenze', etichetta: 'In scadenza', prova: conScadenze },
          { chiave: 'resi', etichetta: 'Restituite', prova: (a) => !!a.returnedOn },
        ];
    }
  }

  async ngOnInit(): Promise<void> {
    try {
      const [attrezzature, cantieri] = await Promise.all([
        this.service.load(),
        this.caricaCantieri(),
        this.caricaSegnalazioni(),
      ]);
      this.tutte.set(attrezzature.attrezzature);
      this.offline.set(attrezzature.offline);
      this.cantieri.set(cantieri);
      if (this.modo === 'noleggi') void this.caricaCalendari(attrezzature.attrezzature);
    } finally {
      this.caricamento.set(false);
    }
  }

  private async caricaCantieri(): Promise<Opzione[]> {
    if (!this.puo('cantieri-elenco:view')) return [];
    try {
      return (await this.cantieriService.load())
        .filter((c) => c.status !== 'closed')
        .map((c) => ({ id: c.id, etichetta: `${c.code ? c.code + ' · ' : ''}${c.name}` }));
    } catch {
      return [];
    }
  }

  private async caricaSegnalazioni(): Promise<void> {
    if (
      !this.puo('attrezzature-segnalazioni:view') &&
      !this.puo('attrezzature-segnalazioni:edit')
    ) {
      return;
    }
    try {
      this.segnalazioni.set((await this.service.segnalazioni()).segnalazioni);
    } catch {
      this.segnalazioni.set([]);
    }
  }

  private async ricarica(): Promise<void> {
    const r = await this.service.load();
    this.tutte.set(r.attrezzature);
    this.offline.set(r.offline);
    if (this.modo === 'noleggi') void this.caricaCalendari(r.attrezzature);
  }

  /** Le quantità del mezzo sul cantiere corrente (le altre non si mostrano: ADR 0064). */
  suQuestoCantiere(a: Attrezzatura): Attrezzatura['assignments'] {
    const sito = this.cantiere();
    return sito ? a.assignments.filter((c) => c.siteId === sito) : a.assignments;
  }

  nomeCantiere(id: string | null): string {
    return this.cantieri().find((c) => c.id === id)?.etichetta ?? 'Cantiere non visibile';
  }

  icona(a: Attrezzatura): string {
    if (a.origin === 'rented') return 'schedule';
    if (a.origin === 'purchased') return 'shopping_cart';
    return a.detailed ? 'agriculture' : 'handyman';
  }

  dettaglio(a: Attrezzatura): string {
    const parti = [a.category, a.serial, a.detailed ? null : `${a.quantity} pz`].filter(Boolean);
    return parti.join(' · ') || ETICHETTE_ORIGINE[a.origin];
  }

  periodo(a: Attrezzatura): string {
    if (a.origin === 'purchased') return `Acquistata il ${dataIt(a.purchaseDate)}`;
    return `Dal ${dataIt(a.rentalFrom)} al ${dataIt(a.rentalTo)}`;
  }

  scadenzeDi(a: Attrezzatura) {
    return scadenze(a);
  }

  testoVuoto(): string {
    if (this.modo === 'parco') return 'Il parco è vuoto';
    if (this.modo === 'inventario') return 'Nessuna attrezzatura su questo cantiere';
    return this.cantiere()
      ? 'Nessun noleggio o acquisto su questo cantiere'
      : 'Nessun noleggio o acquisto';
  }

  intestazioneUltima(): string {
    if (this.modo === 'inventario') return 'Quantità';
    return this.modo === 'parco' ? 'Costo orario' : 'Costo';
  }

  importo(a: Attrezzatura): string {
    if (!a.costsVisible) return '';
    if (a.origin === 'owned') return `${euro(a.hourlyCost ?? 0)}/h`;
    if (a.origin === 'purchased') return a.purchasePrice != null ? euro(a.purchasePrice) : '—';
    if (a.rentalRate == null) return '—';
    const per = { day: 'giorno', week: 'settimana', month: 'mese' }[a.rentalRateUnit ?? 'day'];
    return `${euro(a.rentalRate)}/${per}`;
  }

  /** Maturato del noleggio a giorni lavorativi del calendario del suo cantiere (voce 1.16f). */
  maturatoDi(a: Attrezzatura): number | null {
    const cal = (a.siteId && this.calendari().get(a.siteId)) || CALENDARIO_PREDEFINITO;
    return maturato(a, new Date(), cal);
  }

  /** Calendari dei cantieri dei noleggi con la tariffa visibile, per il maturato. */
  private async caricaCalendari(lista: Attrezzatura[]): Promise<void> {
    const siti = [
      ...new Set(
        lista
          .filter((a) => a.origin === 'rented' && a.costsVisible && a.siteId)
          .map((a) => a.siteId as string),
      ),
    ].filter((s) => !this.calendari().has(s));
    if (!siti.length) return;
    const letti = await Promise.all(
      siti.map(async (s) => [s, await this.gantt.loadCalendario(s).catch(() => null)] as const),
    );
    this.calendari.update((m) => {
      const nuova = new Map(m);
      for (const [s, c] of letti) if (c) nuova.set(s, c);
      return nuova;
    });
  }

  private puoModificare(a: Attrezzatura | Origine): boolean {
    const origine = typeof a === 'string' ? a : a.origin;
    return this.puo(origine === 'owned' ? 'attrezzature-parco:edit' : 'attrezzature-noleggi:edit');
  }

  async esporta(): Promise<void> {
    const lista = this.daEsportare();
    await esportaParco(
      lista,
      lista.some((a) => a.costsVisible),
      `parco-attrezzature-${new Date().toISOString().slice(0, 10)}.xlsx`,
    );
  }

  /** Import da Excel con anteprima (voce 1.16h): le righe confermate si salvano in outbox come le modifiche a mano. */
  async importa(): Promise<void> {
    const tutte = this.tutte();
    const data: DatiImportExcel<RigaImportAttrezzatura> = {
      titolo: 'Importa il parco da Excel',
      istruzioni: [
        'Serve almeno la colonna Nome; le altre sono quelle del modello (Categoria, Matricola o targa, ' +
          'Marca e modello, Quantità, Con scheda, Costo orario, Stato, Scadenze di revisione, assicurazione e ' +
          'manutenzione, Note).',
        "Un'attrezzatura già nel parco si riconosce dalla matricola o targa (o, senza, dal nome) e viene " +
          "aggiornata, non duplicata. Le celle vuote non cancellano nulla. Vedrai l'anteprima prima di salvare.",
      ],
      leggi: (tabella) => righeImport(tabella, tutte),
      cosa: ['attrezzatura', 'attrezzature'],
      modello: () => esportaParco([], true, 'modello-parco-attrezzature.xlsx'),
      testId: 'import-equipment',
    };
    const ref = this.dialog.open<
      ImportaExcelDialog<RigaImportAttrezzatura>,
      DatiImportExcel<RigaImportAttrezzatura>,
      RigaImportAttrezzatura[]
    >(ImportaExcelDialog, { data, width: '720px', maxWidth: '95vw' });
    const righe = await firstValueFrom(ref.afterClosed());
    if (!righe?.length) return;
    await this.service.importa(righe.map((r) => ({ esistente: r.esistente, dati: r.dati! })));
    const nuove = righe.filter((r) => r.esito === 'nuova').length;
    const aggiornate = righe.length - nuove;
    this.snack.open(
      [
        nuove ? `${nuove} ${nuove === 1 ? 'attrezzatura aggiunta' : 'attrezzature aggiunte'}` : '',
        aggiornate
          ? `${aggiornate} ${aggiornate === 1 ? 'attrezzatura aggiornata' : 'attrezzature aggiornate'}`
          : '',
      ]
        .filter(Boolean)
        .join(' · '),
      undefined,
      { duration: 4000 },
    );
    await this.ricarica();
  }

  nuova(origine: Origine): Promise<void> {
    return this.scheda(undefined, origine);
  }

  apri(a: Attrezzatura): Promise<void> {
    return this.scheda(a, a.origin);
  }

  private async scheda(a: Attrezzatura | undefined, origine: Origine): Promise<void> {
    const data: DatiDialogoAttrezzatura = {
      attrezzatura: a,
      origine,
      cantiere: this.modo === 'parco' ? null : this.cantiere() || null,
      cantieri: this.cantieri(),
      categorie: categorie(this.tutte()),
      puoModificare: this.puoModificare(origine),
      segnalazioni: a ? this.segnalazioni().filter((s) => s.equipmentId === a.id) : [],
    };
    const ref = this.dialog.open<
      AttrezzaturaDialog,
      DatiDialogoAttrezzatura,
      EsitoDialogoAttrezzatura
    >(AttrezzaturaDialog, {
      data,
      width: '720px',
      maxWidth: '95vw',
      autoFocus: a ? 'dialog' : 'first-tabbable',
    });
    const esito = await firstValueFrom(ref.afterClosed());
    if (!esito) return;
    if (esito.azione === 'elimina' && a) {
      const ok = await openConfirm(this.dialog, {
        title: "Togliere dall'inventario?",
        message: `«${a.name}» non comparirà più negli elenchi e verrà rilasciata dai cantieri.`,
        confirm: 'Togli',
      });
      if (!ok) return;
      await this.service.remove(a);
      this.snack.open("Tolta dall'inventario", undefined, { duration: 3000 });
    } else if (esito.azione === 'salva') {
      if (a) {
        await this.service.save(a, esito.dati);
      } else {
        await this.service.create(esito.dati);
      }
      this.snack.open('Salvato', undefined, { duration: 3000 });
    }
    await this.ricarica();
  }

  async carica(scelta?: Attrezzatura): Promise<void> {
    const sito = this.cantiere();
    if (!sito) return;
    const data: DatiDialogoCarica = {
      parco: this.tutte().filter((a) => a.origin === 'owned' && !a.soldOn),
      siteId: sito,
      cantiere: this.nomeCantiere(sito),
      scelta,
    };
    const ref = this.dialog.open<CaricaDialog, DatiDialogoCarica, EsitoDialogoCarica>(
      CaricaDialog,
      {
        data,
        width: '520px',
        maxWidth: '95vw',
      },
    );
    const esito = await firstValueFrom(ref.afterClosed());
    if (!esito) return;
    await this.service.carica(esito.attrezzatura, sito, esito.quantita);
    this.snack.open(
      esito.quantita > 0 ? 'Caricata sul cantiere' : 'Rilasciata dal cantiere',
      undefined,
      {
        duration: 3000,
      },
    );
    // La copia locale è già aggiornata; il server conferma (o rifiuta, tra i conflitti) quando c'è rete.
    this.tutte.set((await this.service.load()).attrezzature);
  }
}
