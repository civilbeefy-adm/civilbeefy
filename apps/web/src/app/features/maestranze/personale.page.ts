import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatMenuModule } from '@angular/material/menu';
import { MatPaginatorIntl, MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { firstValueFrom } from 'rxjs';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { openConfirm } from '../../shared/dialogo-conferma';
import { euro } from '../../shared/euro';
import { paginatoreItaliano } from '../../shared/paginator-it';
import { UtentiService } from '../utenti/utenti.service';
import { CantieriService } from '../cantieri/cantieri.service';
import { DatiImportExcel, ImportaExcelDialog } from '../../shared/importa-excel.dialog';
import {
  ContestoImport,
  RigaImportPersona,
  esportaPersonale,
  righeImport,
} from './personale.excel';
import { DatiDialogoPersona, EsitoDialogoPersona, Opzione, PersonaDialog } from './persona.dialog';
import {
  Gruppo,
  conteggi,
  filtra,
  statoImpegno,
  testoImpegno,
  testoSquadra,
} from './personale.filtri';
import { Persona, PersonaleService, nomeCompleto, oggiIso } from './personale.service';
import { CantiereCorrenteService } from '../../core/cantiere-corrente/cantiere-corrente.service';

const GRUPPI: readonly { chiave: Exclude<Gruppo, ''>; etichetta: string }[] = [
  { chiave: 'company', etichetta: 'Ditta' },
  { chiave: 'subcontract', etichetta: 'Subappalto' },
  { chiave: 'piecework', etichetta: 'Cottimo' },
  { chiave: 'impegnati', etichetta: 'Impegnati' },
  { chiave: 'disponibili', etichetta: 'Disponibili' },
  { chiave: 'inattivi', etichetta: 'Non attivi' },
];

/** Persone per pagina proposte (come in Utenti); la scelta si ricorda nel browser. */
const DIMENSIONI_PAGINA = [20, 50, 100];
const CHIAVE_DIMENSIONE = 'civil-beefy.personale.pagina';

function dimensioneSalvata(): number {
  const n = Number(globalThis.localStorage?.getItem(CHIAVE_DIMENSIONE));
  return DIMENSIONI_PAGINA.includes(n) ? n : DIMENSIONI_PAGINA[0];
}

/**
 * Elenco personale (voce 1.12a): ricerca e filtri, scheda in sola lettura con «Modifica», «Aggiungi persona»,
 * «Impegna sul cantiere» e «Rilascia» anche su più persone selezionate. Dalla voce 1.12i: export e import in Excel.
 * Dalla voce 1.12x l'elenco è tutto il personale dell'azienda, qualunque sia il cantiere corrente: questo serve solo
 * a «Impegna su questo cantiere». Dalla voce 1.12y: paginazione come in Utenti e «Rilascia» attivo solo se tra le
 * selezionate c'è chi ha un cantiere.
 */
@Component({
  selector: 'app-personale',
  imports: [
    FormsModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatMenuModule,
    MatPaginatorModule,
    MatSelectModule,
  ],
  providers: [{ provide: MatPaginatorIntl, useFactory: paginatoreItaliano }],
  template: `
    <div class="page">
      <div class="page-header">
        <h1>Elenco personale</h1>
        <span class="subtitle">{{ conta().tutti }} attivi</span>
        <span class="spacer"></span>
        <button mat-stroked-button [matMenuTriggerFor]="menuExcel" data-testid="workers-excel">
          <mat-icon>table_view</mat-icon>Excel<mat-icon iconPositionEnd>arrow_drop_down</mat-icon>
        </button>
        <mat-menu #menuExcel="matMenu">
          <button mat-menu-item [disabled]="visibili().length === 0" (click)="esporta()">
            <mat-icon>download</mat-icon>
            <span
              >Esporta in Excel ({{ visibili().length }}
              {{ visibili().length === 1 ? 'persona' : 'persone' }})</span
            >
          </button>
          @if (puoModificare()) {
            <button mat-menu-item (click)="importa()" data-testid="import-workers">
              <mat-icon>upload</mat-icon><span>Importa da Excel</span>
            </button>
          }
        </mat-menu>
        @if (puoModificare()) {
          <button mat-flat-button (click)="apri()" data-testid="new-worker">
            <mat-icon>person_add</mat-icon>Aggiungi persona
          </button>
        }
      </div>

      @if (persone().length > 0) {
        <mat-button-toggle-group
          class="sintesi"
          aria-label="Filtra per gruppo"
          hideSingleSelectionIndicator
          [value]="gruppo()"
          (change)="filtraGruppo($event.value ?? '')"
        >
          <mat-button-toggle value=""
            ><span class="conta">{{ conta().tutti }}</span> Tutti</mat-button-toggle
          >
          @for (g of gruppi; track g.chiave) {
            <mat-button-toggle [value]="g.chiave" [disabled]="conta()[g.chiave] === 0">
              <span class="conta">{{ conta()[g.chiave] }}</span> {{ g.etichetta }}
            </mat-button-toggle>
          }
        </mat-button-toggle-group>

        <div class="filtri">
          <mat-form-field subscriptSizing="dynamic" class="cerca">
            <mat-label>Cerca per nome, qualifica o ditta</mat-label>
            <input
              matInput
              [ngModel]="ricerca()"
              (ngModelChange)="cerca($event)"
              data-testid="worker-search"
            />
            <mat-icon matSuffix aria-hidden="true">search</mat-icon>
          </mat-form-field>
        </div>
      }

      @if (selezionate().length > 0) {
        <div class="azioni-multiple" role="toolbar" aria-label="Azioni sulle persone selezionate">
          <span
            ><strong>{{ selezionate().length }}</strong> selezionate</span
          >
          <span class="spacer"></span>
          <button
            mat-stroked-button
            [disabled]="!cantiere() || impegnabili().length === 0"
            (click)="impegna(cantiere())"
          >
            <mat-icon>construction</mat-icon>Impegna su questo cantiere
          </button>
          <button
            mat-stroked-button
            [disabled]="rilasciabili().length === 0"
            (click)="impegna(null)"
          >
            <mat-icon>logout</mat-icon>Rilascia
          </button>
          <button mat-icon-button (click)="selezione.set([])" aria-label="Annulla la selezione">
            <mat-icon>close</mat-icon>
          </button>
        </div>
      }

      @if (caricamento()) {
        <div class="elenco" aria-busy="true" aria-label="Caricamento del personale">
          @for (n of [1, 2, 3, 4]; track n) {
            <div class="riga scheletro" aria-hidden="true">
              <span></span><span></span><span></span>
            </div>
          }
        </div>
      } @else if (persone().length === 0) {
        <section class="vuoto">
          <mat-icon aria-hidden="true">engineering</mat-icon>
          <h2>Nessuna persona in elenco</h2>
          @if (puoModificare()) {
            <p>
              Aggiungi operai, capisquadra e personale dei subappaltatori: serviranno per segnare le
              ore in cantiere.
            </p>
            <button mat-flat-button (click)="apri()">
              <mat-icon>person_add</mat-icon>Aggiungi la prima persona
            </button>
          } @else {
            <p>Il personale inserito dall'ufficio comparirà qui.</p>
          }
        </section>
      } @else if (visibili().length === 0) {
        <section class="vuoto">
          <mat-icon aria-hidden="true">filter_alt_off</mat-icon>
          <h2>Nessuna persona corrisponde ai filtri</h2>
          <button mat-button (click)="azzera()">Azzera i filtri</button>
        </section>
      } @else {
        <div class="elenco">
          <div class="intestazione" [class.con-selezione]="puoModificare()">
            @if (puoModificare()) {
              <mat-checkbox
                [checked]="tutteSelezionate()"
                [indeterminate]="selezionate().length > 0 && !tutteSelezionate()"
                (change)="selezionaTutte($event.checked)"
                aria-label="Seleziona tutte"
              />
            }
            <span>Persona</span><span>Cantiere</span><span class="dx">Costo orario</span>
          </div>
          <div class="righe" role="list">
            @for (p of pagina(); track p.id) {
              <div
                class="riga"
                role="listitem"
                [class.con-selezione]="puoModificare()"
                [class.spenta]="!p.active"
              >
                @if (puoModificare()) {
                  <mat-checkbox
                    class="col-sel"
                    [checked]="selezione().includes(p.id)"
                    (change)="seleziona(p.id, $event.checked)"
                    [attr.aria-label]="'Seleziona ' + nome(p)"
                  />
                }
                <button type="button" class="col-nome" (click)="apri(p)">
                  <span class="titolo">
                    {{ nome(p) }}
                    @if (p.teamLeader) {
                      <span class="etichetta"
                        ><mat-icon aria-hidden="true">star</mat-icon>Caposquadra</span
                      >
                    }
                  </span>
                  <span class="sotto"
                    >{{ p.qualification || 'Qualifica non indicata'
                    }}{{ p.companyName ? ' · ' + p.companyName : '' }}</span
                  >
                </button>
                <span class="col-cantiere" [class.libero]="p.active && !p.siteId">
                  @if (!p.active) {
                    Non attiva
                  } @else if (p.siteId) {
                    {{ nomeCantiere(p.siteId) }}
                    <span class="sotto" [class.scaduto]="stato(p) === 'scaduto'">{{
                      impegno(p)
                    }}</span>
                  } @else {
                    <mat-icon aria-hidden="true">event_available</mat-icon>Disponibile
                  }
                  @if (p.active && p.kind === 'company') {
                    <span class="sotto squadra" [class.senza]="!p.squadId">
                      <mat-icon aria-hidden="true">{{
                        p.squadId ? 'groups' : 'person_off'
                      }}</mat-icon>
                      {{ squadra(p) }}
                    </span>
                  }
                </span>
                <span class="col-costo num">{{ euro(p.hourlyCost) }}/h</span>
              </div>
            }
          </div>
        </div>
        <mat-paginator
          [length]="visibili().length"
          [pageIndex]="indicePagina()"
          [pageSize]="dimensionePagina()"
          [pageSizeOptions]="dimensioni"
          (page)="cambiaPagina($event)"
          showFirstLastButtons
        />
      }
    </div>
  `,
  styles: `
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
    .filtri {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      margin-bottom: 20px;
    }
    .cerca {
      flex: 1 1 280px;
    }
    .azioni-multiple {
      position: sticky;
      top: 0;
      z-index: 2;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      padding: 8px 12px 8px 20px;
      margin-bottom: 12px;
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .spacer {
      flex: 1;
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
      grid-template-columns: minmax(0, 2.2fr) minmax(150px, 1.6fr) minmax(110px, 0.8fr);
      align-items: center;
      column-gap: 20px;
      padding: 0 20px;
      box-sizing: border-box;
    }
    .intestazione.con-selezione,
    .riga.con-selezione {
      grid-template-columns: 40px minmax(0, 2.2fr) minmax(150px, 1.6fr) minmax(110px, 0.8fr);
      padding-left: 8px;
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
    mat-paginator {
      background: transparent;
    }
    .riga:hover {
      background: var(--mat-sys-surface-container-low);
    }
    .riga.spenta {
      color: var(--mat-sys-on-surface-variant);
    }
    .col-nome {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 2px;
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
    .titolo {
      display: flex;
      align-items: center;
      gap: 8px;
      font: var(--mat-sys-title-small);
    }
    .etichetta {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      padding: 0 8px 0 4px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-tertiary);
      color: var(--mat-sys-on-tertiary);
      font: var(--mat-sys-label-small);
    }
    .etichetta mat-icon {
      font-size: 14px;
      width: 14px;
      height: 14px;
    }
    .col-cantiere {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }
    .col-cantiere.libero {
      flex-direction: row;
      align-items: center;
      gap: 4px;
      color: var(--mat-sys-primary);
      font-weight: 500;
    }
    .col-cantiere mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
    .sotto {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .sotto.scaduto {
      color: var(--mat-sys-error);
      font-weight: 500;
    }
    .sotto.squadra {
      display: flex;
      align-items: center;
      gap: 4px;
    }
    .sotto.squadra mat-icon {
      flex: none;
      font-size: 16px;
      width: 16px;
      height: 16px;
    }
    .num,
    .col-costo {
      font-variant-numeric: tabular-nums;
    }
    .col-costo {
      text-align: right;
    }

    .scheletro {
      min-height: 56px;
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
      max-width: 44ch;
    }

    @media (max-width: 900px) {
      .intestazione > span {
        display: none;
      }
      .intestazione {
        min-height: 40px;
      }
      .sintesi {
        flex-wrap: nowrap;
        overflow-x: auto;
        scrollbar-width: none;
      }
      .riga,
      .riga.con-selezione {
        grid-template-columns: auto 1fr auto;
        grid-template-areas:
          'sel nome costo'
          'sel cantiere cantiere';
        row-gap: 6px;
        padding: 12px 16px 12px 8px;
      }
      .riga:not(.con-selezione) {
        grid-template-columns: 1fr auto;
        grid-template-areas:
          'nome costo'
          'cantiere cantiere';
        padding-left: 16px;
      }
      .col-sel {
        grid-area: sel;
      }
      .col-nome {
        grid-area: nome;
      }
      .col-cantiere {
        grid-area: cantiere;
        font: var(--mat-sys-body-small);
      }
      .col-costo {
        grid-area: costo;
      }
    }
  `,
})
export class PersonalePage implements OnInit {
  private readonly corrente = inject(CantiereCorrenteService);
  private readonly service = inject(PersonaleService);
  private readonly cantieriService = inject(CantieriService);
  private readonly utentiService = inject(UtentiService);
  private utenti: Opzione[] = [];
  private readonly profile = inject(ProfiloService);
  private readonly dialog = inject(MatDialog);
  private readonly snack = inject(MatSnackBar);

  readonly euro = euro;
  readonly gruppi = GRUPPI;
  readonly nome = nomeCompleto;

  readonly ricerca = signal('');
  readonly gruppo = signal<Gruppo>('');
  /** Il cantiere scelto nell'intestazione (ADR 0064). */
  readonly cantiere = computed(() => this.corrente.id() ?? '');
  readonly caricamento = signal(true);
  readonly persone = signal<Persona[]>([]);
  readonly cantieri = signal<Opzione[]>([]);
  readonly selezione = signal<string[]>([]);
  readonly dimensioni = DIMENSIONI_PAGINA;
  readonly indicePagina = signal(0);
  readonly dimensionePagina = signal(dimensioneSalvata());

  /** Tutto il personale dell'azienda, qualunque sia il cantiere corrente (voce 1.12x). */
  readonly conta = computed(() => conteggi(this.persone()));
  readonly visibili = computed(() =>
    filtra(this.persone(), { gruppo: this.gruppo(), ricerca: this.ricerca() }),
  );
  readonly pagina = computed(() => {
    const da = this.indicePagina() * this.dimensionePagina();
    return this.visibili().slice(da, da + this.dimensionePagina());
  });
  readonly selezionate = computed(() => {
    const ids = new Set(this.selezione());
    return this.visibili().filter((p) => ids.has(p.id));
  });
  readonly tutteSelezionate = computed(
    () => this.visibili().length > 0 && this.selezionate().length === this.visibili().length,
  );

  puoModificare(): boolean {
    return this.profile.hasPermission('maestranze-elenco:edit');
  }

  readonly oggi = oggiIso();

  stato(p: Persona) {
    return statoImpegno(p, this.oggi);
  }

  impegno(p: Persona): string {
    return testoImpegno(p, this.oggi);
  }

  squadra(p: Persona): string {
    return testoSquadra(p);
  }

  nomeCantiere(id: string): string {
    return this.cantieri().find((c) => c.id === id)?.etichetta ?? 'Cantiere non visibile';
  }

  seleziona(id: string, si: boolean): void {
    this.selezione.update((s) => (si ? [...s, id] : s.filter((x) => x !== id)));
  }

  selezionaTutte(si: boolean): void {
    this.selezione.set(si ? this.visibili().map((p) => p.id) : []);
  }

  azzera(): void {
    this.ricerca.set('');
    this.gruppo.set('');
    this.indicePagina.set(0);
  }

  filtraGruppo(g: Gruppo): void {
    this.gruppo.set(g);
    this.selezione.set([]);
    this.indicePagina.set(0);
  }

  cerca(testo: string): void {
    this.ricerca.set(testo);
    this.indicePagina.set(0);
  }

  cambiaPagina(evento: PageEvent): void {
    this.indicePagina.set(evento.pageIndex);
    this.dimensionePagina.set(evento.pageSize);
    globalThis.localStorage?.setItem(CHIAVE_DIMENSIONE, String(evento.pageSize));
  }

  /** Rilegge l'elenco; una pagina oltre la fine (persone eliminate o rilasciate) torna all'ultima utile. */
  private async ricarica(): Promise<void> {
    this.persone.set(await this.service.load());
    const ultima = Math.max(0, Math.ceil(this.visibili().length / this.dimensionePagina()) - 1);
    this.indicePagina.update((i) => Math.min(i, ultima));
  }

  /** Le persone mostrate (con i filtri) in un file .xlsx. */
  async esporta(): Promise<void> {
    await esportaPersonale(
      this.visibili(),
      (id) => this.nomeCantiere(id),
      `personale-${this.oggi}.xlsx`,
    );
  }

  /** Import da Excel con anteprima: le righe confermate si salvano in outbox come le modifiche a mano. */
  async importa(): Promise<void> {
    const contesto: ContestoImport = {
      persone: this.persone(),
      cantieri: this.cantieri(),
      nomeCantiere: (id) => this.nomeCantiere(id),
      oggi: this.oggi,
    };
    const data: DatiImportExcel<RigaImportPersona> = {
      titolo: 'Importa il personale da Excel',
      istruzioni: [
        'Servono almeno le colonne Cognome e Nome; le altre sono quelle di «Esporta in Excel» ' +
          '(Tipo, Ditta, Qualifica, Costo orario, Telefono, Email, Attiva, Cantiere, In cantiere dal, Fino al, Note).',
        "Chi è già in elenco si riconosce dall'email o da cognome, nome e ditta e viene aggiornato, non duplicato. " +
          'Le celle vuote non cancellano nulla; «Disponibile» nella colonna Cantiere rilascia la persona. ' +
          "Vedrai l'anteprima prima di salvare.",
      ],
      leggi: (tabella) => righeImport(tabella, contesto),
      cosa: ['persona', 'persone'],
      testId: 'import-workers',
    };
    const ref = this.dialog.open<
      ImportaExcelDialog<RigaImportPersona>,
      DatiImportExcel<RigaImportPersona>,
      RigaImportPersona[]
    >(ImportaExcelDialog, { data, width: '720px', maxWidth: '95vw' });
    const righe = await firstValueFrom(ref.afterClosed());
    if (!righe?.length) {
      return;
    }
    await this.service.importa(righe.map((r) => ({ esistente: r.esistente, dati: r.dati! })));
    await this.ricarica();
    const nuove = righe.filter((r) => r.esito === 'nuova').length;
    const aggiornate = righe.length - nuove;
    this.snack.open(
      [
        nuove ? `${nuove} ${nuove === 1 ? 'persona aggiunta' : 'persone aggiunte'}` : '',
        aggiornate
          ? `${aggiornate} ${aggiornate === 1 ? 'persona aggiornata' : 'persone aggiornate'}`
          : '',
      ]
        .filter(Boolean)
        .join(' · '),
      undefined,
      { duration: 4000 },
    );
  }

  async ngOnInit(): Promise<void> {
    try {
      if (this.puoModificare()) {
        await this.service.allineaDagliUtenti();
      }
      const [persone, cantieri, utenti] = await Promise.all([
        this.service.load(),
        this.caricaCantieri(),
        this.caricaUtenti(),
      ]);
      this.persone.set(persone);
      this.cantieri.set(cantieri);
      this.utenti = utenti;
    } finally {
      this.caricamento.set(false);
    }
  }

  /** Utenti collegabili alle schede: solo chi gestisce gli utenti può elencarli. */
  private async caricaUtenti(): Promise<Opzione[]> {
    if (!this.profile.hasPermission('users:manage')) {
      return [];
    }
    try {
      return (await this.utentiService.list())
        .filter((u) => u.enabled)
        .map((u) => ({
          id: u.id,
          etichetta: [u.firstName, u.lastName].filter(Boolean).join(' ').trim() || u.username,
        }));
    } catch {
      return [];
    }
  }

  /** Cantieri non chiusi (per impegnare le persone); chi non vede i cantieri ha un elenco vuoto. */
  private async caricaCantieri(): Promise<Opzione[]> {
    if (!this.profile.hasPermission('cantieri-elenco:view')) {
      return [];
    }
    return (await this.cantieriService.load())
      .filter((c) => c.status !== 'closed')
      .map((c) => ({
        id: c.id,
        etichetta: `${c.code ? c.code + ' · ' : ''}${c.name}`,
        fine: c.endDate,
      }));
  }

  async apri(persona?: Persona): Promise<void> {
    const data: DatiDialogoPersona = {
      persona,
      cantieri: this.cantieri(),
      utenti: this.utenti,
      puoModificare: this.puoModificare(),
    };
    const ref = this.dialog.open<PersonaDialog, DatiDialogoPersona, EsitoDialogoPersona>(
      PersonaDialog,
      {
        data,
        width: '640px',
        maxWidth: '95vw',
        autoFocus: persona ? 'dialog' : 'first-tabbable',
      },
    );
    const esito = await firstValueFrom(ref.afterClosed());
    if (!esito) {
      return;
    }
    if (esito.azione === 'elimina' && persona) {
      const ok = await openConfirm(this.dialog, {
        title: 'Eliminare questa persona?',
        message: `${nomeCompleto(persona)} non comparirà più nell'elenco.`,
        confirm: 'Elimina',
      });
      if (ok) {
        await this.service.remove(persona);
        this.snack.open('Persona eliminata', undefined, { duration: 3000 });
      }
    } else if (esito.azione === 'salva') {
      if (persona) {
        await this.service.save(persona, esito.dati);
      } else {
        await this.service.create(esito.dati);
      }
      this.snack.open('Salvato', undefined, { duration: 3000 });
    }
    await this.ricarica();
  }

  /**
   * Chi della selezione si può impegnare sul cantiere: attivo, senza cantiere (chi ne ha uno prima va rilasciato,
   * voce 1.12w) e non in una squadra (si sposta da Gestione squadre, ADR 0066).
   */
  readonly impegnabili = computed(() =>
    this.selezionate().filter((p) => p.active && !p.siteId && (!p.squadId || p.squadId === p.id)),
  );

  /** Chi della selezione si può rilasciare: attivo, con un cantiere e non nella squadra di un altro. */
  readonly rilasciabili = computed(() =>
    this.selezionate().filter((p) => p.active && p.siteId && (!p.squadId || p.squadId === p.id)),
  );

  async impegna(siteId: string | null): Promise<void> {
    // Chi è nella squadra di un caposquadra ha il suo cantiere: si sposta dalla pagina Gestione squadre. Il
    // caposquadra invece si rilascia da qui, e la sua squadra si scioglie (voce 1.12w).
    const attive = this.selezionate().filter((p) => p.active);
    const fuoriSquadra = attive.filter((p) => !p.squadId || p.squadId === p.id);
    const inSquadra = attive.length - fuoriSquadra.length;
    const scelte = fuoriSquadra.filter((p) => (siteId ? !p.siteId : !!p.siteId));
    const giaImpegnate = siteId ? fuoriSquadra.length - scelte.length : 0;
    const fine = this.cantieri().find((c) => c.id === siteId)?.fine ?? null;
    await this.service.assegnaCantiere(scelte, siteId, fine);
    this.selezione.set([]);
    await this.ricarica();
    const note = [
      inSquadra > 0 ? `${inSquadra} in squadra: si cambiano da Gestione squadre` : '',
      giaImpegnate > 0 ? `${giaImpegnate} già su un cantiere: prima vanno rilasciate` : '',
    ].filter(Boolean);
    if (scelte.length === 0) {
      this.snack.open(note.join('; ') || 'Nessuna persona da impegnare', undefined, {
        duration: 5000,
      });
      return;
    }
    const una = scelte.length === 1;
    const chi = una ? '1 persona' : `${scelte.length} persone`;
    const cosa = siteId
      ? una
        ? 'impegnata sul cantiere'
        : 'impegnate sul cantiere'
      : una
        ? 'rilasciata'
        : 'rilasciate';
    const sciolte = siteId ? 0 : scelte.filter((p) => p.teamLeader).length;
    const squadre =
      sciolte === 1 ? '; la squadra è sciolta' : sciolte > 1 ? '; le squadre sono sciolte' : '';
    this.snack.open(
      `${chi} ${cosa}${squadre}${note.length ? ` (${note.join('; ')})` : ''}`,
      undefined,
      { duration: note.length || sciolte ? 5000 : 3000 },
    );
  }
}
