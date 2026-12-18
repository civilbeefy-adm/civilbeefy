import { firstValueFrom } from 'rxjs';
import { Component, OnInit, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorIntl, MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { euro } from '../../shared/euro';
import { paginatoreItaliano } from '../../shared/paginator-it';
import { datiMancanti, datiNuovoCantiere } from './cantieri.completezza';
import { testoScostamento, testoTempi } from './cantieri.format';
import { Cantiere, CantieriService, ETICHETTE_STATO, StatoCantiere } from './cantieri.service';
import { NuovoCantiereDialog } from './nuovo-cantiere.dialog';
import { ChiaveOrdine, Direzione, ETICHETTE_ORDINE, ordina } from './cantieri.ordine';
import { SemaforoBadge } from './semaforo-badge.component';
import { calcolaSemaforo } from './semaforo';

/** Elenco dei cantieri: ricerca, filtro per stato e righe che aprono la scheda (voce 1.9). */
@Component({
  selector: 'app-cantieri',
  imports: [
    FormsModule,
    RouterLink,
    MatButtonModule,
    MatButtonToggleModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatPaginatorModule,
    MatProgressBarModule,
    MatSelectModule,
    SemaforoBadge,
  ],
  providers: [{ provide: MatPaginatorIntl, useFactory: paginatoreItaliano }],
  template: `
    <div class="page">
      <div class="page-header">
        <h1>Cantieri</h1>
        <span class="subtitle">{{ righe().length }} in totale</span>
        <span class="spacer"></span>
        @if (puoCreare()) {
          <button mat-flat-button (click)="nuovo()" [disabled]="creando()" data-testid="new-site">
            <mat-icon>add</mat-icon>Nuovo cantiere
          </button>
        }
      </div>

      @if (righe().length > 0) {
        <div class="filtri">
          <mat-form-field subscriptSizing="dynamic" class="cerca">
            <mat-label>Cerca per codice, nome o committente</mat-label>
            <input
              matInput
              [ngModel]="ricerca()"
              (ngModelChange)="filtra(ricerca, $event)"
              data-testid="site-search"
            />
            <mat-icon matSuffix aria-hidden="true">search</mat-icon>
          </mat-form-field>
          <mat-form-field subscriptSizing="dynamic" class="stato">
            <mat-label>Stato</mat-label>
            <mat-select [ngModel]="stato()" (ngModelChange)="filtra(stato, $event)">
              <mat-option value="">Tutti</mat-option>
              @for (s of stati; track s.chiave) {
                <mat-option [value]="s.chiave">{{ s.etichetta }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-button-toggle-group
            class="semafori"
            hideSingleSelectionIndicator
            aria-label="Filtra per semaforo"
            [value]="semaforo()"
            (change)="filtra(semaforo, $event.value ?? '')"
          >
            <mat-button-toggle value=""
              >Tutti<span class="n">{{ conteggi()[''] }}</span></mat-button-toggle
            >
            @for (g of livelli; track g.chiave) {
              <mat-button-toggle [value]="g.chiave"
                >{{ g.etichetta
                }}<span class="n">{{ conteggi()[g.chiave] }}</span></mat-button-toggle
              >
            }
          </mat-button-toggle-group>
          <!-- Su PC si ordina dalle intestazioni di colonna; su telefono, senza intestazioni, restano questi. -->
          <div class="ordinamento">
            <mat-form-field subscriptSizing="dynamic" class="stato">
              <mat-label>Ordina per</mat-label>
              <mat-select
                [ngModel]="ordine()"
                (ngModelChange)="ordina($event)"
                data-testid="site-sort"
              >
                @for (o of chiaviOrdine; track o.chiave) {
                  <mat-option [value]="o.chiave">{{ o.etichetta }}</mat-option>
                }
              </mat-select>
            </mat-form-field>
            <button
              mat-icon-button
              type="button"
              (click)="invertiOrdine()"
              [attr.aria-label]="direzione() === 'asc' ? 'Ordine crescente' : 'Ordine decrescente'"
              data-testid="site-sort-direction"
            >
              <mat-icon>{{ direzione() === 'asc' ? 'arrow_upward' : 'arrow_downward' }}</mat-icon>
            </button>
          </div>
        </div>
      }

      @if (caricamento()) {
        <div class="elenco" aria-busy="true" aria-label="Caricamento dei cantieri">
          @for (n of [1, 2, 3, 4]; track n) {
            <div class="riga scheletro" aria-hidden="true">
              <span></span><span></span><span></span>
            </div>
          }
        </div>
      } @else if (righe().length === 0) {
        <section class="vuoto">
          <mat-icon aria-hidden="true">construction</mat-icon>
          <h2>Nessun cantiere visibile</h2>
          @if (puoCreare()) {
            <p>
              Crea il primo cantiere con il solo nome: importi, scadenze, nomine e contatti si
              aggiungono dopo, dalla sua scheda.
            </p>
            <button mat-flat-button (click)="nuovo()" [disabled]="creando()">
              <mat-icon>add</mat-icon>Crea il primo cantiere
            </button>
          } @else {
            <p>I cantieri assegnati a te compariranno qui.</p>
          }
        </section>
      } @else if (visibili().length === 0) {
        <section class="vuoto">
          <mat-icon aria-hidden="true">filter_alt_off</mat-icon>
          <h2>Nessun cantiere corrisponde ai filtri</h2>
          <button mat-button (click)="azzera()">Azzera i filtri</button>
        </section>
      } @else {
        <div class="elenco" role="list">
          <div class="intestazione">
            <button
              type="button"
              class="ordina"
              [attr.aria-sort]="ariaSort('gravita')"
              (click)="ordina('gravita')"
            >
              Semaforo<mat-icon aria-hidden="true">{{ freccia('gravita') }}</mat-icon>
            </button>
            <button
              type="button"
              class="ordina"
              [attr.aria-sort]="ariaSort('nome')"
              (click)="ordina('nome')"
            >
              Cantiere<mat-icon aria-hidden="true">{{ freccia('nome') }}</mat-icon>
            </button>
            <button
              type="button"
              class="ordina"
              [attr.aria-sort]="ariaSort('avanzamento')"
              (click)="ordina('avanzamento')"
            >
              Avanzamento<mat-icon aria-hidden="true">{{ freccia('avanzamento') }}</mat-icon>
            </button>
            <span>Costi</span>
            <button
              type="button"
              class="ordina dx"
              [attr.aria-sort]="ariaSort('importo')"
              (click)="ordina('importo')"
            >
              Importo<mat-icon aria-hidden="true">{{ freccia('importo') }}</mat-icon>
            </button>
          </div>
          @for (r of pagina(); track r.c.id) {
            <a class="riga" role="listitem" [routerLink]="['/cantieri', r.c.id]">
              <span class="col-semaforo"
                ><app-semaforo-badge [livello]="r.esito.complessivo"
              /></span>
              <span class="col-nome">
                <span class="titolo">
                  @if (r.c.code) {
                    <span class="codice">{{ r.c.code }}</span>
                  }
                  {{ r.c.name }}</span
                >
                <span class="sotto riga-sotto">
                  <span class="cliente">{{ r.c.client || 'Committente non indicato' }}</span>
                  @if (daCompletare(r.c)) {
                    <span class="tag"
                      ><mat-icon aria-hidden="true">edit_note</mat-icon>Da completare</span
                    >
                  }
                  @if (r.c.status === 'suspended') {
                    <span class="tag"
                      ><mat-icon aria-hidden="true">pause_circle</mat-icon>Sospeso</span
                    >
                  }
                </span>
              </span>
              <span class="col-avanz">
                <span class="percentuale">
                  <mat-progress-bar
                    mode="determinate"
                    [value]="r.c.progress"
                    [attr.aria-label]="'Avanzamento ' + r.c.progress + '%'"
                  />
                  <span class="num">{{ r.c.progress }}%</span>
                </span>
                <span class="sotto" [class.alert]="r.esito.tempi !== 'ok'">{{ tempi(r) }}</span>
              </span>
              <span class="col-costi">
                @if (scostamento(r); as s) {
                  <span class="num" [class.alert]="r.esito.costi !== 'ok'">{{ s }}</span>
                  <span class="sotto">sul previsto</span>
                } @else {
                  <span class="sotto">Non ancora valutabile</span>
                }
              </span>
              <span class="col-importo num">{{ euro(r.c.amount) }}</span>
            </a>
          }
        </div>
        <mat-paginator
          [length]="visibili().length"
          [pageIndex]="indicePagina()"
          [pageSize]="dimensione()"
          [pageSizeOptions]="[10, 25, 50, 100]"
          (page)="cambiaPagina($event)"
          showFirstLastButtons
          aria-label="Pagina dei cantieri"
        />
      }
    </div>
  `,
  styles: `
    .filtri {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 12px;
      margin-bottom: 12px;
    }
    .cerca {
      flex: 1 1 260px;
    }
    .stato {
      width: 160px;
    }
    .semafori {
      flex: none;
      max-width: 100%;
      overflow-x: auto;
    }
    .semafori .n {
      margin-left: 6px;
      font-variant-numeric: tabular-nums;
      color: var(--mat-sys-on-surface-variant);
    }
    .ordinamento {
      display: none;
      align-items: center;
      gap: 4px;
    }

    .elenco {
      display: flex;
      flex-direction: column;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface);
      overflow: hidden;
    }
    .intestazione,
    .riga {
      display: grid;
      grid-template-columns:
        112px minmax(0, 2.4fr) minmax(180px, 1.6fr) minmax(110px, 0.9fr)
        minmax(120px, 0.9fr);
      align-items: center;
      column-gap: 16px;
      padding: 0 16px;
      box-sizing: border-box;
    }
    .intestazione {
      min-height: 36px;
      background: var(--mat-sys-surface-container-low);
      border-bottom: 1px solid var(--mat-sys-outline-variant);
      font: var(--mat-sys-label-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .dx {
      text-align: right;
      justify-content: flex-end;
    }
    .ordina {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      padding: 0;
      border: 0;
      background: none;
      font: inherit;
      color: inherit;
      cursor: pointer;
    }
    .ordina:hover,
    .ordina[aria-sort='ascending'],
    .ordina[aria-sort='descending'] {
      color: var(--mat-sys-on-surface);
    }
    .ordina mat-icon {
      font-size: 16px;
      width: 16px;
      height: 16px;
    }
    .ordina:not([aria-sort]) mat-icon {
      opacity: 0;
    }
    .ordina:hover mat-icon {
      opacity: 0.6;
    }
    .riga {
      position: relative;
      min-height: 56px;
      padding-block: 8px;
      color: inherit;
      text-decoration: none;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
      transition: background-color 150ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    .riga:last-child {
      border-bottom: 0;
    }
    a.riga:hover {
      background: var(--mat-sys-surface-container-low);
    }
    a.riga:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: -2px;
    }
    .col-nome,
    .col-avanz,
    .col-costi {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }
    .titolo {
      font: var(--mat-sys-title-small);
      font-weight: 650;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .codice {
      font-variant-numeric: tabular-nums;
      color: var(--mat-sys-on-surface-variant);
      margin-right: 10px;
    }
    .sotto {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .alert {
      color: var(--mat-sys-error);
      font-weight: 500;
    }
    .percentuale {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .percentuale mat-progress-bar {
      flex: 1;
      --mat-progress-bar-track-height: 4px;
      --mat-progress-bar-active-indicator-height: 4px;
      border-radius: var(--mat-sys-corner-full);
    }
    .riga-sotto {
      display: flex;
      align-items: center;
      gap: 4px 10px;
    }
    .cliente {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .num {
      font-variant-numeric: tabular-nums;
    }
    .col-importo {
      text-align: right;
      font: var(--mat-sys-title-small);
      font-variant-numeric: tabular-nums;
    }
    .tag {
      flex: none;
      display: inline-flex;
      align-items: center;
      gap: 2px;
      padding: 0 8px 0 4px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-surface-container-high);
      font: var(--mat-sys-label-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .tag mat-icon {
      font-size: 14px;
      width: 14px;
      height: 14px;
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
    .scheletro span:nth-child(2) {
      grid-column: 2;
      width: 70%;
    }
    .scheletro span:nth-child(3) {
      grid-column: 3;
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
      .ordinamento {
        display: flex;
      }
      .intestazione {
        display: none;
      }
      .titolo {
        white-space: normal;
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
      }
      .riga {
        grid-template-columns: 1fr auto;
        grid-template-areas:
          'nome semaforo'
          'avanz avanz'
          'costi importo';
        row-gap: 10px;
        padding: 14px 16px;
      }
      .col-semaforo {
        grid-area: semaforo;
        justify-self: end;
      }
      .col-nome {
        grid-area: nome;
      }
      .col-avanz {
        grid-area: avanz;
      }
      .col-costi {
        grid-area: costi;
        flex-direction: row;
        gap: 6px;
        align-items: baseline;
      }
      .col-importo {
        grid-area: importo;
      }
    }
  `,
})
export class CantieriPage implements OnInit {
  private readonly service = inject(CantieriService);
  private readonly profile = inject(ProfiloService);
  private readonly router = inject(Router);
  private readonly dialog = inject(MatDialog);

  readonly euro = euro;
  readonly stati = (Object.keys(ETICHETTE_STATO) as StatoCantiere[]).map((chiave) => ({
    chiave,
    etichetta: ETICHETTE_STATO[chiave],
  }));

  readonly ricerca = signal('');
  readonly stato = signal('');
  readonly semaforo = signal('');
  readonly ordine = signal<ChiaveOrdine>('gravita');
  readonly direzione = signal<Direzione>('asc');
  readonly indicePagina = signal(0);
  readonly dimensione = signal(25);
  readonly livelli = [
    { chiave: 'critico', etichetta: 'Critico' },
    { chiave: 'attenzione', etichetta: 'Attenzione' },
    { chiave: 'ok', etichetta: 'In regola' },
    { chiave: 'chiuso', etichetta: 'Chiuso' },
  ];
  readonly chiaviOrdine = (Object.keys(ETICHETTE_ORDINE) as ChiaveOrdine[]).map((chiave) => ({
    chiave,
    etichetta: ETICHETTE_ORDINE[chiave],
  }));
  readonly caricamento = signal(true);
  readonly creando = signal(false);
  private readonly cantieri = signal<Cantiere[]>([]);

  /** Ogni cantiere con il suo semaforo. */
  readonly righe = computed(() => this.cantieri().map((c) => ({ c, esito: calcolaSemaforo(c) })));

  /** Quanti cantieri ci sono per ogni semaforo, sui soli filtri di ricerca e stato (chiave '' = tutti). */
  readonly conteggi = computed(() => {
    const q = this.ricerca().trim().toLowerCase();
    const s = this.stato();
    const n: Record<string, number> = { '': 0, critico: 0, attenzione: 0, ok: 0, chiuso: 0 };
    for (const { c, esito } of this.righe()) {
      if (s && c.status !== s) continue;
      if (q && ![c.code, c.name, c.client ?? ''].some((v) => v.toLowerCase().includes(q))) continue;
      n[''] += 1;
      n[esito.complessivo] += 1;
    }
    return n;
  });

  readonly visibili = computed(() => {
    const q = this.ricerca().trim().toLowerCase();
    const s = this.stato();
    const g = this.semaforo();
    const filtrate = this.righe().filter(
      ({ c, esito }) =>
        (!s || c.status === s) &&
        (!g || esito.complessivo === g) &&
        (!q || [c.code, c.name, c.client ?? ''].some((v) => v.toLowerCase().includes(q))),
    );
    return ordina(filtrate, this.ordine(), this.direzione());
  });

  /** La pagina corrente dei cantieri filtrati e ordinati. */
  readonly pagina = computed(() => {
    const da = this.indicePagina() * this.dimensione();
    return this.visibili().slice(da, da + this.dimensione());
  });

  puoCreare(): boolean {
    return this.profile.hasPermission('cantieri-elenco:edit');
  }

  tempi(r: { c: Cantiere; esito: ReturnType<typeof calcolaSemaforo> }): string {
    return testoTempi(r.c.status, r.c.endDate, r.esito);
  }

  scostamento(r: { esito: ReturnType<typeof calcolaSemaforo> }): string | null {
    return testoScostamento(r.esito);
  }

  /** Cambia un filtro e torna alla prima pagina. */
  filtra(filtro: { set(v: string): void }, valore: string): void {
    filtro.set(valore);
    this.indicePagina.set(0);
  }

  /** Stessa colonna: inverte la direzione; altra colonna: la sceglie in ordine crescente. */
  ordina(chiave: ChiaveOrdine): void {
    if (this.ordine() === chiave) {
      this.invertiOrdine();
      return;
    }
    this.ordine.set(chiave);
    this.direzione.set('asc');
    this.indicePagina.set(0);
  }

  invertiOrdine(): void {
    this.direzione.set(this.direzione() === 'asc' ? 'desc' : 'asc');
    this.indicePagina.set(0);
  }

  ariaSort(chiave: ChiaveOrdine): 'ascending' | 'descending' | null {
    if (this.ordine() !== chiave) return null;
    return this.direzione() === 'asc' ? 'ascending' : 'descending';
  }

  freccia(chiave: ChiaveOrdine): string {
    return this.ordine() === chiave && this.direzione() === 'desc'
      ? 'arrow_downward'
      : 'arrow_upward';
  }

  cambiaPagina(e: PageEvent): void {
    this.indicePagina.set(e.pageIndex);
    this.dimensione.set(e.pageSize);
  }

  azzera(): void {
    this.ricerca.set('');
    this.stato.set('');
    this.semaforo.set('');
    this.indicePagina.set(0);
  }

  constructor() {
    // Un collega ha cambiato, creato o cancellato un cantiere: la sincronizzazione ha già aggiornato la copia locale,
    // basta rileggerla (senza chiamare il server e senza toccare ricerca, filtri e pagina scelti).
    effect(() => {
      if (this.service.aggiornamentiRemoti() === 0) return;
      untracked(() => {
        if (!this.caricamento()) void this.service.locale().then((c) => this.cantieri.set(c));
      });
    });
  }

  async ngOnInit(): Promise<void> {
    try {
      this.cantieri.set(await this.service.load());
    } finally {
      this.caricamento.set(false);
    }
  }

  /** Chiede il solo nome; il cantiere si crea quando l'utente conferma, poi si apre la scheda per completarlo. */
  async nuovo(): Promise<void> {
    const nome = await firstValueFrom(
      this.dialog.open(NuovoCantiereDialog, { autoFocus: 'first-tabbable' }).afterClosed(),
    );
    if (!nome) return;
    this.creando.set(true);
    try {
      const creato = await this.service.create(datiNuovoCantiere(nome));
      await this.router.navigate(['/cantieri', creato.id]);
    } finally {
      this.creando.set(false);
    }
  }

  daCompletare(c: Cantiere): boolean {
    return datiMancanti(c).length > 0;
  }
}
