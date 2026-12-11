import { firstValueFrom } from 'rxjs';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { euro } from '../../shared/euro';
import { datiMancanti, datiNuovoCantiere, prossimoCodice } from './cantieri.completezza';
import { testoScostamento, testoTempi } from './cantieri.format';
import { Cantiere, CantieriService, ETICHETTE_STATO, StatoCantiere } from './cantieri.service';
import { NuovoCantiereDialog } from './nuovo-cantiere.dialog';
import { SemaforoBadge } from './semaforo-badge.component';
import { Livello, calcolaSemaforo } from './semaforo';

type Gravita = Livello | 'chiuso';

const ORDINE_GRAVITA: Record<Gravita, number> = { critico: 0, attenzione: 1, ok: 2, chiuso: 3 };

/** Elenco dei cantieri: ricerca, filtro per stato e righe che aprono la scheda (voce 1.9). */
@Component({
  selector: 'app-cantieri',
  imports: [
    FormsModule,
    RouterLink,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressBarModule,
    MatSelectModule,
    SemaforoBadge,
  ],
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
              (ngModelChange)="ricerca.set($event)"
              data-testid="site-search"
            />
            <mat-icon matSuffix aria-hidden="true">search</mat-icon>
          </mat-form-field>
          <mat-form-field subscriptSizing="dynamic" class="stato">
            <mat-label>Stato</mat-label>
            <mat-select [ngModel]="stato()" (ngModelChange)="stato.set($event)">
              <mat-option value="">Tutti</mat-option>
              @for (s of stati; track s.chiave) {
                <mat-option [value]="s.chiave">{{ s.etichetta }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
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
          <div class="intestazione" aria-hidden="true">
            <span>Semaforo</span><span>Cantiere</span><span>Avanzamento</span><span>Costi</span
            ><span class="dx">Importo</span>
          </div>
          @for (r of visibili(); track r.c.id) {
            <a class="riga" role="listitem" [routerLink]="['/cantieri', r.c.id]">
              <span class="col-semaforo"
                ><app-semaforo-badge [livello]="r.esito.complessivo"
              /></span>
              <span class="col-nome">
                <span class="titolo"
                  ><span class="codice">{{ r.c.code }}</span
                  >{{ r.c.name }}</span
                >
                <span class="sotto">{{ r.c.client || 'Committente non indicato' }}</span>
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
              @if (daCompletare(r.c)) {
                <span class="nota da-completare"
                  ><mat-icon aria-hidden="true">edit_note</mat-icon>Da completare</span
                >
              }
              @if (r.c.status === 'suspended') {
                <span class="nota"
                  ><mat-icon aria-hidden="true">pause_circle</mat-icon>Sospeso</span
                >
              }
            </a>
          }
        </div>
      }
    </div>
  `,
  styles: `
    .filtri {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      margin-bottom: 20px;
    }
    .cerca {
      flex: 1 1 280px;
    }
    .stato {
      width: 180px;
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
      grid-template-columns:
        124px minmax(0, 2.4fr) minmax(180px, 1.6fr) minmax(110px, 0.9fr)
        minmax(120px, 0.9fr);
      align-items: center;
      column-gap: 20px;
      padding: 0 20px;
      box-sizing: border-box;
    }
    .intestazione {
      min-height: 40px;
      background: var(--mat-sys-surface-container-low);
      border-bottom: 1px solid var(--mat-sys-outline-variant);
      font: var(--mat-sys-label-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .dx {
      text-align: right;
    }
    .riga {
      position: relative;
      min-height: 72px;
      padding-block: 12px;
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
      border-radius: var(--mat-sys-corner-full);
    }
    .num {
      font-variant-numeric: tabular-nums;
    }
    .col-importo {
      text-align: right;
      font: var(--mat-sys-title-small);
      font-variant-numeric: tabular-nums;
    }
    .nota {
      grid-column: 2 / -1;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      margin-top: 4px;
      font: var(--mat-sys-label-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .nota mat-icon {
      font-size: 16px;
      width: 16px;
      height: 16px;
    }

    .scheletro {
      min-height: 72px;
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
      .nota {
        grid-column: 1 / -1;
        margin-top: 0;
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
  readonly caricamento = signal(true);
  readonly creando = signal(false);
  private readonly cantieri = signal<Cantiere[]>([]);

  /** Ogni cantiere con il suo semaforo, dai più critici ai più sereni, poi per codice. */
  readonly righe = computed(() =>
    this.cantieri()
      .map((c) => ({ c, esito: calcolaSemaforo(c) }))
      .sort(
        (a, b) =>
          ORDINE_GRAVITA[a.esito.complessivo] - ORDINE_GRAVITA[b.esito.complessivo] ||
          a.c.code.localeCompare(b.c.code),
      ),
  );

  readonly visibili = computed(() => {
    const q = this.ricerca().trim().toLowerCase();
    const s = this.stato();
    return this.righe().filter(
      ({ c }) =>
        (!s || c.status === s) &&
        (!q || [c.code, c.name, c.client ?? ''].some((v) => v.toLowerCase().includes(q))),
    );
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

  azzera(): void {
    this.ricerca.set('');
    this.stato.set('');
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
      const codice = prossimoCodice(this.cantieri().map((c) => c.code));
      const creato = await this.service.create(datiNuovoCantiere(nome, codice));
      await this.router.navigate(['/cantieri', creato.id]);
    } finally {
      this.creando.set(false);
    }
  }

  daCompletare(c: Cantiere): boolean {
    return datiMancanti(c).length > 0;
  }
}
