import { SelectionModel } from '@angular/cdk/collections';
import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  Directive,
  ElementRef,
  TemplateRef,
  booleanAttribute,
  computed,
  contentChildren,
  inject,
  input,
  output,
  signal,
  linkedSignal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { ActivatedRoute } from '@angular/router';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatChipsModule } from '@angular/material/chips';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorIntl, MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { paginatoreItaliano } from '../paginator-it';
import { MatSortModule, Sort } from '@angular/material/sort';
import { MatTableModule } from '@angular/material/table';
import { MatTooltipModule } from '@angular/material/tooltip';

/** Una colonna dell'elenco: il contenuto della cella arriva dalla pagina con `<ng-template appCella="chiave">`. */
export interface ColonnaElenco<T> {
  chiave: string;
  etichetta: string;
  /** Valore su cui ordinare; senza, la colonna non si ordina. */
  ordina?: (riga: T) => string | number;
  /** Allinea a destra (importi, quantità). */
  numerica?: boolean;
  /** Si nasconde sugli schermi stretti: il contenuto deve stare anche in un'altra colonna o nel dettaglio. */
  secondaria?: boolean;
}

/** Un filtro a chip, con il conteggio delle righe che lo soddisfano. La chiave '' è «tutte». */
export interface FiltroElenco<T> {
  chiave: string;
  etichetta: string;
  prova: (riga: T) => boolean;
}

export type Densita = 'comoda' | 'compatta';

/** Righe per pagina proposte; la scelta si ricorda nel browser (come in Utenti). */
const DIMENSIONI_PAGINA = [20, 50, 100];
const CHIAVE_DIMENSIONE = 'civil-beefy.elenco.pagina';

function dimensioneSalvata(): number {
  const n = Number(globalThis.localStorage?.getItem(CHIAVE_DIMENSIONE));
  return DIMENSIONI_PAGINA.includes(n) ? n : DIMENSIONI_PAGINA[0];
}

/** Modello di una cella: `<ng-template appCella="nome" let-riga>…</ng-template>`. */
@Directive({ selector: 'ng-template[appCella]' })
export class CellaElenco<T> {
  readonly chiave = input.required<string>({ alias: 'appCella' });
  /** Le stesse righe date all'elenco: servono solo a dare il tipo a `let-riga` nel modello. */
  readonly appCellaRighe = input<readonly T[]>([]);
  readonly template = inject<TemplateRef<{ $implicit: T }>>(TemplateRef);

  static ngTemplateContextGuard<T>(_dir: CellaElenco<T>, _ctx: unknown): _ctx is { $implicit: T } {
    return true;
  }
}

/** Elemento che riceve il focus da tastiera senza essere un campo: le scorciatoie non lo interrompono. */
function staScrivendo(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement | null;
  return !!t?.closest('input, textarea, select, [contenteditable="true"], .cdk-overlay-container');
}

/**
 * Elenco unico delle pagine-elenco (voce 4.6a, ADR 0068): `mat-table` con `MatSort`, filtri a chip con conteggi,
 * ricerca («/» porta il focus nel campo), densità comoda o compatta, selezione multipla con le azioni di gruppo
 * proiettate (`[azioniGruppo]`) e navigazione da tastiera tra le righe (↑ ↓ Inizio Fine, Invio apre, Spazio
 * seleziona). Il dettaglio non è qui: la pagina riceve `apri` e decide (pannello laterale, finestra, pagina).
 */
@Component({
  selector: 'app-elenco',
  imports: [
    NgTemplateOutlet,
    MatButtonModule,
    MatButtonToggleModule,
    MatCheckboxModule,
    MatChipsModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatPaginatorModule,
    MatSortModule,
    MatTableModule,
    MatTooltipModule,
  ],
  host: { '(document:keydown)': 'scorciatoia($event)' },
  providers: [{ provide: MatPaginatorIntl, useFactory: paginatoreItaliano }],
  template: `
    <div class="strumenti">
      @if (filtri().length > 1) {
        <mat-chip-listbox
          class="filtri"
          [attr.aria-label]="etichettaFiltri()"
          hideSingleSelectionIndicator
          [value]="filtro()"
          (change)="filtro.set($event.value ?? '')"
        >
          @for (f of filtri(); track f.chiave) {
            <mat-chip-option
              [value]="f.chiave"
              [selectable]="filtro() !== f.chiave"
              [disabled]="f.chiave !== '' && conta()[f.chiave] === 0"
            >
              {{ f.etichetta }} <span class="n">{{ conta()[f.chiave] }}</span>
            </mat-chip-option>
          }
        </mat-chip-listbox>
      }
      <mat-form-field class="cerca" subscriptSizing="dynamic" appearance="outline">
        <mat-icon matPrefix aria-hidden="true">search</mat-icon>
        <mat-label>{{ segnapostoRicerca() }}</mat-label>
        <input
          #campoRicerca
          matInput
          type="search"
          autocomplete="off"
          aria-keyshortcuts="/"
          [value]="ricerca()"
          (input)="ricerca.set(campoRicerca.value)"
          (keydown.escape)="ricerca() && $event.stopPropagation(); ricerca.set('')"
          (keydown.arrowdown)="$event.preventDefault(); focalizzaRiga(paginaRighe()[0]?.id)"
        />
        <kbd matSuffix class="tasto" aria-hidden="true">/</kbd>
      </mat-form-field>
      <mat-button-toggle-group
        class="densita"
        aria-label="Densità delle righe"
        hideSingleSelectionIndicator
        [value]="densita()"
        (change)="densita.set($event.value)"
      >
        <mat-button-toggle value="comoda">Comoda</mat-button-toggle>
        <mat-button-toggle value="compatta">Compatta</mat-button-toggle>
      </mat-button-toggle-group>
    </div>

    @if (selezionabile() && selezionate().length > 0) {
      <div class="gruppo" role="region" aria-label="Azioni sulle righe selezionate">
        <span class="quante">{{ testoSelezionate() }}</span>
        <ng-content select="[azioniGruppo]" />
        <span class="spazio"></span>
        <button
          mat-icon-button
          (click)="deseleziona()"
          aria-label="Deseleziona tutto"
          matTooltip="Deseleziona tutto"
        >
          <mat-icon>close</mat-icon>
        </button>
      </div>
    }

    <div
      class="contenitore"
      [class.compatta]="densita() === 'compatta'"
      [class.ridotto]="ridotto()"
    >
      @if (caricamento()) {
        <div
          class="scheletro"
          aria-busy="true"
          [attr.aria-label]="'Caricamento delle ' + nomi()[1]"
        >
          @for (n of [1, 2, 3, 4, 5, 6]; track n) {
            <div class="riga-finta" aria-hidden="true">
              <span class="quadro"></span>
              <span class="testi"><span></span><span></span></span>
              <span class="corto"></span>
            </div>
          }
        </div>
      } @else if (visibili().length === 0) {
        <section class="vuoto">
          <mat-icon aria-hidden="true">filter_alt_off</mat-icon>
          <h2>Nessuna {{ nomi()[0] }} corrisponde</h2>
          <p>Prova a togliere un filtro o a cercare con un'altra parola.</p>
          <button mat-stroked-button (click)="azzera()">Azzera filtri e ricerca</button>
        </section>
      } @else {
        <table
          mat-table
          [dataSource]="paginaRighe()"
          [trackBy]="traccia"
          matSort
          [matSortActive]="ordine().active"
          [matSortDirection]="ordine().direction"
          (matSortChange)="ordine.set($event)"
        >
          <caption class="cdk-visually-hidden">
            {{
              descrizione()
            }}
          </caption>
          @if (selezionabile()) {
            <ng-container matColumnDef="_sel">
              <th mat-header-cell *matHeaderCellDef class="sel">
                <mat-checkbox
                  [checked]="tutteSelezionate()"
                  [indeterminate]="qualcunaSelezionata() && !tutteSelezionate()"
                  (change)="selezionaVisibili($event.checked)"
                  aria-label="Seleziona tutte le righe visibili"
                />
              </th>
              <td mat-cell *matCellDef="let r" class="sel" (click)="$event.stopPropagation()">
                <mat-checkbox
                  tabindex="-1"
                  [checked]="selezionata(r)"
                  (change)="alterna(r)"
                  [aria-label]="'Seleziona ' + etichettaRiga()(r)"
                />
              </td>
            </ng-container>
          }
          @for (c of colonne(); track c.chiave) {
            <ng-container [matColumnDef]="c.chiave">
              <th
                mat-header-cell
                *matHeaderCellDef
                [mat-sort-header]="c.chiave"
                [disabled]="!c.ordina"
                [arrowPosition]="c.numerica ? 'before' : 'after'"
                [class.num]="c.numerica"
                [class.secondaria]="c.secondaria"
              >
                {{ c.etichetta }}
              </th>
              <td
                mat-cell
                *matCellDef="let r"
                [class.num]="c.numerica"
                [class.secondaria]="c.secondaria"
              >
                <ng-container
                  [ngTemplateOutlet]="modelli().get(c.chiave) ?? null"
                  [ngTemplateOutletContext]="{ $implicit: r }"
                />
              </td>
            </ng-container>
          }
          <tr mat-header-row *matHeaderRowDef="chiaviColonne(); sticky: true"></tr>
          <tr
            mat-row
            *matRowDef="let r; columns: chiaviColonne()"
            [attr.data-id]="r.id"
            [attr.tabindex]="r.id === rigaConFocus() ? 0 : -1"
            [attr.aria-selected]="selezionabile() ? selezionata(r) : null"
            [attr.aria-current]="r.id === attiva() ? 'true' : null"
            [class.attiva]="r.id === attiva()"
            [class.selezionata]="selezionata(r)"
            [class.spenta]="spenta()(r)"
            (focus)="fuoco.set(r.id)"
            (click)="apriRiga(r, false)"
            (keydown)="tasto($event, r)"
          ></tr>
        </table>
      }
    </div>

    @if (!caricamento() && visibili().length > 0) {
      <mat-paginator
        class="pagine"
        [length]="visibili().length"
        [pageIndex]="paginaCorrente()"
        [pageSize]="dimensionePagina()"
        [pageSizeOptions]="dimensioni"
        (page)="cambiaPagina($event)"
        showFirstLastButtons
      />
    }

    @if (selezionabile()) {
      <span class="cdk-visually-hidden" aria-live="polite">{{
        selezionate().length ? testoSelezionate() : ''
      }}</span>
    }
    @if (!caricamento()) {
      <div class="piede">
        <span aria-live="polite">{{ testoConteggio() }}</span>
        <span class="aiuto" aria-hidden="true">
          <kbd>↑</kbd> <kbd>↓</kbd> scorri · <kbd>Invio</kbd> dettaglio
          @if (selezionabile()) {
            · <kbd>Spazio</kbd> seleziona
          }
          · <kbd>/</kbd> cerca
        </span>
      </div>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 12px;
      min-width: 0;
    }
    .strumenti {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px 16px;
    }
    .filtri {
      flex: 1 1 auto;
      min-width: 0;
    }
    .n {
      margin-left: 6px;
      font-variant-numeric: tabular-nums;
      font-weight: 600;
      opacity: 0.8;
    }
    .cerca {
      flex: 0 1 340px;
      min-width: 220px;
      --mat-form-field-container-height: 44px;
      --mat-form-field-container-vertical-padding: 10px;
    }
    .tasto,
    kbd {
      display: inline-grid;
      place-items: center;
      min-width: 1.6em;
      padding: 0 5px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-bottom-width: 2px;
      border-radius: var(--mat-sys-corner-extra-small);
      font: var(--mat-sys-label-small);
      font-family: inherit;
      color: var(--mat-sys-on-surface-variant);
      background: var(--mat-sys-surface-container-low);
    }
    .tasto {
      margin-right: 12px;
    }
    .densita {
      --mat-standard-button-toggle-height: 36px;
    }

    .gruppo {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
      padding: 4px 4px 4px 16px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
      animation: entra 160ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    .quante {
      font: var(--mat-sys-title-small);
      margin-right: 8px;
      font-variant-numeric: tabular-nums;
    }
    .spazio {
      flex: 1;
    }
    @keyframes entra {
      from {
        opacity: 0;
        transform: translateY(-4px);
      }
    }

    .contenitore {
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface);
      overflow: auto;
      min-height: 0;
    }
    table {
      width: 100%;
      background: transparent;
      --mat-table-row-item-container-height: 64px;
      --mat-table-header-container-height: 44px;
    }
    .compatta table {
      --mat-table-row-item-container-height: 44px;
    }
    th.mat-mdc-header-cell {
      background: var(--mat-sys-surface-container-low);
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-label-large);
      white-space: nowrap;
    }
    .num {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    th.num ::ng-deep .mat-sort-header-container {
      justify-content: flex-end;
    }
    /* Con il dettaglio accanto l'elenco tiene solo le colonne principali: le altre sono nel pannello. */
    .ridotto .secondaria {
      display: none;
    }
    .sel {
      width: 48px;
      padding-right: 0;
    }
    tr.mat-mdc-row {
      cursor: pointer;
      transition: background-color 120ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    tr.mat-mdc-row:hover {
      background: var(--mat-sys-surface-container-low);
    }
    tr.mat-mdc-row.selezionata {
      background: var(--mat-sys-surface-container);
    }
    tr.mat-mdc-row.attiva {
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    tr.mat-mdc-row:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: -2px;
    }
    tr.mat-mdc-row.spenta {
      color: var(--mat-sys-on-surface-variant);
    }
    tr.mat-mdc-row:last-child td {
      border-bottom: 0;
    }

    .piede {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 8px 16px;
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
      font-variant-numeric: tabular-nums;
    }
    .aiuto kbd {
      min-width: 1.4em;
    }

    .scheletro {
      display: flex;
      flex-direction: column;
    }
    .riga-finta {
      display: flex;
      align-items: center;
      gap: 14px;
      padding: 14px 20px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .riga-finta:last-child {
      border-bottom: 0;
    }
    .riga-finta span:not(.testi) {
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
    .quadro {
      flex: 0 0 36px;
      height: 36px;
    }
    .testi {
      display: grid;
      gap: 6px;
      flex: 1;
    }
    .testi span:first-child {
      width: 45%;
      height: 12px;
    }
    .testi span:last-child {
      width: 25%;
      height: 10px;
    }
    .corto {
      width: 90px;
      height: 20px;
      border-radius: var(--mat-sys-corner-full) !important;
    }
    @keyframes luccica {
      to {
        background-position: -200% 0;
      }
    }

    .vuoto {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
      padding: 56px 24px;
      text-align: center;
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
      max-width: 48ch;
    }

    @media (max-width: 900px) {
      .secondaria {
        display: none;
      }
      .filtri ::ng-deep .mdc-evolution-chip-set__chips {
        flex-wrap: nowrap;
        overflow-x: auto;
        scrollbar-width: none;
      }
      .cerca {
        flex: 1 1 100%;
      }
      .aiuto {
        display: none;
      }
    }
    /*
     * Sul telefono la regola globale (styles.scss, 700 px) fa di ogni riga una scheda con le etichette delle colonne.
     * L'elenco ne tiene la forma a scheda ma senza etichette, senza colonne secondarie (stanno nel dettaglio), senza
     * selezione né densità: due righe di testo per mezzo, da toccare.
     */
    @media (max-width: 700px) {
      .densita,
      th.sel,
      td.mat-mdc-cell.sel,
      td.mat-mdc-cell.secondaria {
        display: none;
      }
      table.mat-mdc-table td.mat-mdc-cell {
        justify-content: flex-start;
        text-align: left;
        min-height: 0;
        padding: 2px 16px;
      }
      table.mat-mdc-table td.mat-mdc-cell::before {
        content: none;
      }
      table.mat-mdc-table tr.mat-mdc-row {
        padding: 10px 0;
      }
    }
  `,
})
export class ElencoComponent<T extends { id: string }> {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  // Non obbligatori: la pagina può leggere `visibili()` (es. nell'intestazione) prima che l'elenco riceva gli input.
  readonly righe = input<T[]>([]);
  readonly colonne = input<ColonnaElenco<T>[]>([]);
  readonly filtri = input<FiltroElenco<T>[]>([]);
  readonly etichettaFiltri = input('Filtra l’elenco');
  readonly cerca = input<(riga: T, testo: string) => boolean>(() => true);
  readonly segnapostoRicerca = input('Cerca');
  /** Didascalia per i lettori di schermo. */
  readonly descrizione = input('');
  /** Singolare e plurale di ciò che l'elenco contiene, per conteggi e messaggi. */
  readonly nomi = input<[string, string]>(['riga', 'righe']);
  /** Nome della riga per le etichette accessibili (checkbox). */
  readonly etichettaRiga = input<(riga: T) => string>((r) => r.id);
  readonly spenta = input<(riga: T) => boolean>(() => false);
  readonly selezionabile = input(false, { transform: booleanAttribute });
  readonly caricamento = input(false, { transform: booleanAttribute });
  /** La riga aperta nel dettaglio: evidenziata, e le frecce aprono la successiva. */
  readonly attiva = input<string | null>(null);
  /** Il dettaglio occupa parte dello spazio: si nascondono le colonne `secondaria`. */
  readonly ridotto = input(false, { transform: booleanAttribute });

  /** `focus` vero con Invio: la pagina sposta il focus nel dettaglio; falso con clic e frecce. */
  readonly apri = output<{ riga: T; focus: boolean }>();

  /** Chiave del filtro chiesta dall'indirizzo (`?filtro=scadenze`), per i link già filtrati della dashboard (voce 4.8). */
  private readonly filtroIndirizzo =
    inject(ActivatedRoute, { optional: true })?.snapshot.queryParamMap.get('filtro') ?? '';
  /**
   * Il filtro scelto: parte da quello dell'indirizzo se è uno dei chip, altrimenti da «tutte»; se i filtri cambiano
   * resta la scelta fatta, finché è ancora uno dei chip.
   */
  readonly filtro = linkedSignal<FiltroElenco<T>[], string>({
    source: this.filtri,
    computation: (filtri, prima) => {
      const valida = (k: string | undefined) =>
        k !== undefined && filtri.some((f) => f.chiave === k);
      if (prima?.source.length && valida(prima.value)) return prima.value;
      return valida(this.filtroIndirizzo) ? this.filtroIndirizzo : '';
    },
  });
  readonly ricerca = signal('');
  readonly densita = signal<Densita>('comoda');
  readonly dimensioni = DIMENSIONI_PAGINA;
  readonly dimensionePagina = signal<number>(dimensioneSalvata());
  /** Torna alla prima pagina a ogni cambio di filtro, ricerca o ordine. */
  readonly indicePagina = linkedSignal<unknown, number>({
    source: () => [this.filtro(), this.ricerca(), this.ordine()],
    computation: () => 0,
  });
  readonly ordine = signal<Sort>({ active: '', direction: '' });
  /** La riga con tabindex 0 (roving tabindex): l'ultima toccata, altrimenti quella attiva o la prima. */
  readonly fuoco = signal<string | null>(null);

  /** La riga raggiungibile con Tab: quella toccata per ultima se è ancora visibile, poi l'attiva, poi la prima. */
  readonly rigaConFocus = computed(() => {
    const v = this.paginaRighe();
    const c = (id: string | null) => (id && v.some((r) => r.id === id) ? id : null);
    return c(this.fuoco()) ?? c(this.attiva()) ?? v[0]?.id ?? null;
  });

  private readonly celle = contentChildren(CellaElenco<T>);
  readonly modelli = computed(
    () => new Map(this.celle().map((c) => [c.chiave(), c.template] as const)),
  );

  private readonly selezione = new SelectionModel<string>(true);
  private readonly versioneSelezione = signal(0);

  readonly traccia = (_: number, r: T) => r.id;

  readonly chiaviColonne = computed(() => [
    ...(this.selezionabile() ? ['_sel'] : []),
    ...this.colonne().map((c) => c.chiave),
  ]);

  readonly conta = computed(() => {
    const out: Record<string, number> = {};
    for (const f of this.filtri()) out[f.chiave] = this.righe().filter(f.prova).length;
    return out;
  });

  /**
   * Tutte le righe dopo filtro, ricerca e ordinamento, anche quelle fuori pagina: la pagina le esporta e ne fa i totali.
   */
  readonly visibili = computed(() => {
    const f = this.filtri().find((x) => x.chiave === this.filtro()) ?? this.filtri()[0];
    const testo = this.ricerca().trim();
    const cerca = this.cerca();
    const righe = this.righe().filter((r) => (!f || f.prova(r)) && (!testo || cerca(r, testo)));
    const { active, direction } = this.ordine();
    const valore = this.colonne().find((c) => c.chiave === active)?.ordina;
    if (!valore || !direction) return righe;
    const verso = direction === 'asc' ? 1 : -1;
    return [...righe].sort((a, b) => {
      const x = valore(a);
      const y = valore(b);
      const d =
        typeof x === 'number' && typeof y === 'number'
          ? x - y
          : String(x).localeCompare(String(y), 'it', { numeric: true, sensitivity: 'base' });
      return d * verso;
    });
  });

  /** La pagina corrente (con l'indirizzo riportato nei limiti se le righe sono diminuite). */
  readonly paginaCorrente = computed(() => {
    const ultima = Math.max(0, Math.ceil(this.visibili().length / this.dimensionePagina()) - 1);
    return Math.min(this.indicePagina(), ultima);
  });

  /** Le righe che la tabella mostra: solo la pagina corrente. Frecce, selezione e focus lavorano su queste. */
  readonly paginaRighe = computed(() => {
    const d = this.dimensionePagina();
    const inizio = this.paginaCorrente() * d;
    return this.visibili().slice(inizio, inizio + d);
  });

  readonly selezionate = computed(() => {
    this.versioneSelezione();
    return this.righe().filter((r) => this.selezione.isSelected(r.id));
  });
  readonly qualcunaSelezionata = computed(() => {
    this.versioneSelezione();
    return this.paginaRighe().some((r) => this.selezione.isSelected(r.id));
  });
  readonly tutteSelezionate = computed(() => {
    this.versioneSelezione();
    const v = this.paginaRighe();
    return v.length > 0 && v.every((r) => this.selezione.isSelected(r.id));
  });

  readonly testoSelezionate = computed(() => {
    const n = this.selezionate().length;
    return n === 1 ? '1 selezionata' : `${n} selezionate`;
  });

  readonly testoConteggio = computed(() => {
    const n = this.visibili().length;
    const [uno, molti] = this.nomi();
    const base = `${n} ${n === 1 ? uno : molti}`;
    const tutte = this.conta()[''] ?? this.righe().length;
    return this.filtro() || this.ricerca().trim() ? `${base} su ${tutte}` : base;
  });

  constructor() {
    this.selezione.changed.subscribe(() => this.versioneSelezione.update((v) => v + 1));
  }

  selezionata(r: T): boolean {
    this.versioneSelezione();
    return this.selezione.isSelected(r.id);
  }

  alterna(r: T): void {
    this.selezione.toggle(r.id);
  }

  selezionaVisibili(si: boolean): void {
    const ids = this.paginaRighe().map((r) => r.id);
    if (si) this.selezione.select(...ids);
    else this.selezione.deselect(...ids);
  }

  deseleziona(): void {
    this.selezione.clear();
  }

  cambiaPagina(e: PageEvent): void {
    if (e.pageSize !== this.dimensionePagina()) {
      this.dimensionePagina.set(e.pageSize);
      globalThis.localStorage?.setItem(CHIAVE_DIMENSIONE, String(e.pageSize));
    }
    this.indicePagina.set(e.pageIndex);
    const contenitore = this.host.nativeElement.querySelector<HTMLElement>('.contenitore');
    if (contenitore) contenitore.scrollTop = 0;
  }

  azzera(): void {
    this.filtro.set('');
    this.ricerca.set('');
    this.campo()?.focus();
  }

  /** Porta il focus su una riga (dopo la chiusura del dettaglio, o dalla ricerca con ↓). */
  focalizzaRiga(id: string | null | undefined): void {
    if (!id) return;
    this.fuoco.set(id);
    const riga = this.host.nativeElement.querySelector<HTMLElement>(
      `tr[data-id="${CSS.escape(id)}"]`,
    );
    riga?.focus();
  }

  apriRiga(r: T, focus: boolean): void {
    this.fuoco.set(r.id);
    this.apri.emit({ riga: r, focus });
  }

  tasto(e: KeyboardEvent, r: T): void {
    if (e.target !== e.currentTarget) return;
    const righe = this.paginaRighe();
    const i = righe.findIndex((x) => x.id === r.id);
    let prossima: T | undefined;
    switch (e.key) {
      case 'ArrowDown':
        prossima = righe[i + 1];
        break;
      case 'ArrowUp':
        prossima = righe[i - 1];
        break;
      case 'Home':
        prossima = righe[0];
        break;
      case 'End':
        prossima = righe[righe.length - 1];
        break;
      case 'Enter':
        e.preventDefault();
        this.apriRiga(r, true);
        return;
      case ' ':
        if (!this.selezionabile()) return;
        e.preventDefault();
        this.alterna(r);
        return;
      default:
        return;
    }
    e.preventDefault();
    if (!prossima) return;
    this.focalizzaRiga(prossima.id);
    // Con il dettaglio aperto il pannello segue la riga.
    if (this.attiva()) this.apri.emit({ riga: prossima, focus: false });
  }

  /** «/» porta nella ricerca da qualunque punto della pagina che non sia un campo. */
  scorciatoia(e: KeyboardEvent): void {
    if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || staScrivendo(e)) return;
    e.preventDefault();
    this.campo()?.focus();
  }

  private campo(): HTMLInputElement | null {
    return this.host.nativeElement.querySelector('input[type="search"]');
  }
}
