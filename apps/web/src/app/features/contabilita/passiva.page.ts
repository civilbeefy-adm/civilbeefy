import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { firstValueFrom } from 'rxjs';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { openConfirm } from '../../shared/dialogo-conferma';
import { euro } from '../../shared/euro';
import { uuidv7 } from '../../shared/uuid';
import { PersonaleService } from '../maestranze/personale.service';
import { Ddt, DdtService, VoceWbs } from '../materiali/materiali.service';
import {
  DatiContratto,
  SalSubappalto,
  chiaveDitta,
  dataIt,
  oggiIso,
  scaduto,
  statoSal,
} from './contabilita.model';
import { ContabilitaService } from './contabilita.service';
import { CHIAVE_CANTIERE_CONTABILITA } from './costi-industriali.page';
import { stampaSal } from './stampa-sal';
import { DatiDialogoSal, EsitoDialogoSal, SalDialog } from './sal.dialog';

type Filtro = '' | 'da-confermare' | 'confermati' | 'da-pagare' | 'pagati';

const FILTRI: { chiave: Filtro; etichetta: string; prova: (s: SalSubappalto) => boolean }[] = [
  { chiave: '', etichetta: 'Tutti', prova: () => true },
  {
    chiave: 'da-confermare',
    etichetta: 'Da confermare',
    prova: (s) => statoSal(s) === 'da-confermare',
  },
  { chiave: 'confermati', etichetta: 'Confermati', prova: (s) => s.status === 'confirmed' },
  { chiave: 'da-pagare', etichetta: 'Da pagare', prova: (s) => statoSal(s) === 'da-pagare' },
  { chiave: 'pagati', etichetta: 'Pagati', prova: (s) => statoSal(s) === 'pagato' },
];

interface GruppoDitta {
  ditta: string;
  sal: SalSubappalto[];
  confermato: number;
  daPagare: number;
}

/**
 * Contabilità passiva (voce 1.17b): i SAL dei subappaltatori del cantiere, per ditta, con i filtri da confermare,
 * confermati, da pagare e pagati. Il capocantiere li prepara; Manager, Proprietà e Amministrazione li confermano
 * (lucchetto) e segnano i pagamenti.
 */
@Component({
  selector: 'app-contabilita-passiva',
  imports: [
    FormsModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatFormFieldModule,
    MatIconModule,
    MatSelectModule,
  ],
  template: `
    <div class="page">
      <div class="page-header">
        <h1>Contabilità passiva</h1>
        <span class="subtitle">SAL dei subappaltatori</span>
        <span class="spacer"></span>
        @if (cantiere() && puo('contabilita-passiva:edit')) {
          <button mat-flat-button (click)="apri()" data-testid="new-sal">
            <mat-icon>add</mat-icon>Nuovo SAL
          </button>
        }
      </div>

      @if (offline()) {
        <p class="avviso-rete" role="status">
          <mat-icon aria-hidden="true">cloud_off</mat-icon>Sei offline: vedi i SAL dell'ultimo
          aggiornamento. Le modifiche partono quando torna la rete.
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
            <mat-option [value]="c.id">{{ c.code ? c.code + ' · ' : '' }}{{ c.name }}</mat-option>
          }
        </mat-select>
      </mat-form-field>

      @if (caricamento()) {
        <div class="gruppo scheletro" aria-busy="true" aria-label="Caricamento dei SAL">
          @for (n of [1, 2, 3]; track n) {
            <div aria-hidden="true"><span></span><span></span></div>
          }
        </div>
      } @else if (!cantiere()) {
        <section class="vuoto">
          <mat-icon aria-hidden="true">location_on</mat-icon>
          <h2>Nessun cantiere da mostrare</h2>
          <p>I SAL dei subappaltatori si vedono per cantiere: non ne hai ancora uno assegnato.</p>
        </section>
      } @else if (delCantiere().length === 0) {
        <section class="vuoto">
          <mat-icon aria-hidden="true">request_quote</mat-icon>
          <h2>Nessun SAL su questo cantiere</h2>
          @if (puo('contabilita-passiva:edit')) {
            <p>
              Registra lo stato di avanzamento di una ditta in subappalto o a cottimo: scrivi il
              progressivo e l'importo del SAL si calcola da solo.
            </p>
            <button mat-flat-button (click)="apri()">
              <mat-icon>add</mat-icon>Registra il primo SAL
            </button>
          }
        </section>
      } @else {
        <div class="sintesi-totali" aria-label="Totali del cantiere">
          <div>
            <span class="etichetta">Confermati</span>
            <span class="valore">{{ euro(totali().confermato) }}</span>
          </div>
          <div>
            <span class="etichetta">Da pagare</span>
            <span class="valore">{{ euro(totali().daPagare) }}</span>
          </div>
          @if (totali().scaduti > 0) {
            <div class="scaduti">
              <span class="etichetta"><mat-icon aria-hidden="true">schedule</mat-icon>Scaduti</span>
              <span class="valore"
                >{{ totali().scaduti }} {{ totali().scaduti === 1 ? 'SAL' : 'SAL' }}</span
              >
            </div>
          }
        </div>

        <mat-button-toggle-group
          class="filtri"
          aria-label="Filtra i SAL"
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

        @for (g of gruppi(); track g.ditta) {
          <section class="gruppo" [attr.aria-label]="g.ditta">
            <header>
              <span class="icona" aria-hidden="true"><mat-icon>handshake</mat-icon></span>
              <span class="testi">
                <h2>{{ g.ditta }}</h2>
                <span class="sotto"
                  >{{ g.sal.length === 1 ? '1 SAL' : g.sal.length + ' SAL' }} · confermati
                  {{ euro(g.confermato) }}</span
                >
              </span>
              @if (g.daPagare > 0) {
                <span class="da-pagare"
                  >Da pagare <strong>{{ euro(g.daPagare) }}</strong></span
                >
              }
            </header>
            <div role="list">
              @for (s of g.sal; track s.id) {
                <button
                  type="button"
                  class="riga"
                  role="listitem"
                  (click)="apri(s)"
                  [attr.data-testid]="'sal-' + s.number"
                >
                  <span class="numero">n. {{ s.number }}</span>
                  <span class="voce">
                    <span class="titolo">SAL del {{ dataIt(s.salDate) }}</span>
                    <span class="sotto">{{
                      s.description ||
                        (s.supplyAndInstall ? 'Fornitura e posa' : 'Senza descrizione')
                    }}</span>
                  </span>
                  <span class="stato-col">
                    @switch (statoSal(s)) {
                      @case ('da-confermare') {
                        <span class="chip bozza"
                          ><mat-icon aria-hidden="true">edit_note</mat-icon>Da confermare</span
                        >
                      }
                      @case ('da-pagare') {
                        <span class="chip" [class.errore]="scaduto(s, oggi)">
                          <mat-icon aria-hidden="true">{{
                            scaduto(s, oggi) ? 'warning' : 'lock'
                          }}</mat-icon>
                          {{
                            scaduto(s, oggi)
                              ? 'Scaduto il ' + dataIt(s.dueDate)
                              : s.dueDate
                                ? 'Da pagare entro il ' + dataIt(s.dueDate)
                                : 'Confermato, da pagare'
                          }}
                        </span>
                      }
                      @default {
                        <span class="chip pagato"
                          ><mat-icon aria-hidden="true">paid</mat-icon>Pagato il
                          {{ dataIt(s.paidOn) }}</span
                        >
                      }
                    }
                    @if (s.supplyAndInstall) {
                      <span class="sotto">Fornitura e posa</span>
                    }
                  </span>
                  <span class="importi">
                    <span class="importo">{{ euro(s.amount) }}</span>
                    @if (s.retention) {
                      <span class="sotto">ritenute {{ euro(s.retention) }}</span>
                    }
                  </span>
                </button>
              }
            </div>
          </section>
        } @empty {
          <section class="vuoto">
            <mat-icon aria-hidden="true">filter_alt_off</mat-icon>
            <h2>Nessun SAL corrisponde al filtro</h2>
            <button mat-button (click)="filtro.set('')">Mostra tutti</button>
          </section>
        }
      }
    </div>
  `,
  styles: `
    .spacer {
      flex: 1;
    }
    .avviso-rete {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 10px 16px;
      margin: 0 0 16px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface-container-high);
      color: var(--mat-sys-on-surface-variant);
    }
    .cantiere {
      display: block;
      width: 340px;
      max-width: 100%;
      margin-bottom: 20px;
    }
    .sintesi-totali {
      display: flex;
      flex-wrap: wrap;
      gap: 12px 32px;
      margin-bottom: 16px;
    }
    .sintesi-totali > div {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .etichetta {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font: var(--mat-sys-label-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .etichetta mat-icon {
      font-size: 16px;
      width: 16px;
      height: 16px;
    }
    .valore {
      font: var(--mat-sys-title-large);
      font-variant-numeric: tabular-nums;
    }
    .scaduti .etichetta,
    .scaduti .valore {
      color: var(--mat-sys-error);
    }
    .filtri {
      display: flex;
      flex-wrap: wrap;
      width: fit-content;
      max-width: 100%;
      margin-bottom: 20px;
    }
    .filtri mat-button-toggle {
      flex: 0 0 auto;
    }
    .conta {
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      margin-right: 4px;
    }
    .gruppo {
      margin-bottom: 16px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface);
      overflow: hidden;
    }
    .gruppo header {
      display: flex;
      align-items: center;
      gap: 14px;
      padding: 14px 20px;
      background: var(--mat-sys-surface-container-low);
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .gruppo h2 {
      margin: 0;
      font: var(--mat-sys-title-medium);
    }
    .icona {
      display: grid;
      place-items: center;
      flex: 0 0 40px;
      height: 40px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .testi {
      display: flex;
      flex-direction: column;
      gap: 2px;
      flex: 1;
      min-width: 0;
    }
    .da-pagare {
      font: var(--mat-sys-body-medium);
      color: var(--mat-sys-on-surface-variant);
      white-space: nowrap;
    }
    .da-pagare strong {
      color: var(--mat-sys-on-surface);
      font-variant-numeric: tabular-nums;
    }
    .riga {
      display: grid;
      grid-template-columns: 56px minmax(0, 1.6fr) minmax(180px, 1.2fr) minmax(120px, auto);
      align-items: center;
      column-gap: 20px;
      width: 100%;
      min-height: 56px;
      padding: 10px 20px;
      border: 0;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
      background: none;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
      transition: background-color 150ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    .riga:last-child {
      border-bottom: 0;
    }
    .riga:hover {
      background: var(--mat-sys-surface-container-low);
    }
    .riga:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: -2px;
    }
    .numero {
      font: var(--mat-sys-title-small);
      font-variant-numeric: tabular-nums;
      color: var(--mat-sys-on-surface-variant);
    }
    .voce,
    .stato-col,
    .importi {
      display: flex;
      flex-direction: column;
      gap: 4px;
      min-width: 0;
    }
    .stato-col {
      align-items: flex-start;
    }
    .importi {
      align-items: flex-end;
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
    .importo {
      font: var(--mat-sys-title-medium);
      font-variant-numeric: tabular-nums;
    }
    .chip {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 10px 2px 6px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
      font: var(--mat-sys-label-small);
      white-space: nowrap;
    }
    .chip.bozza {
      background: var(--mat-sys-tertiary);
      color: var(--mat-sys-on-tertiary);
    }
    .chip.pagato {
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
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
      max-width: 52ch;
    }
    @media (max-width: 900px) {
      .filtri {
        flex-wrap: nowrap;
        overflow-x: auto;
        scrollbar-width: none;
      }
      .riga {
        grid-template-columns: 44px minmax(0, 1fr) auto;
        grid-template-areas:
          'numero voce importi'
          'numero stato stato';
        row-gap: 8px;
        padding: 12px 16px;
      }
      .numero {
        grid-area: numero;
        align-self: start;
      }
      .voce {
        grid-area: voce;
      }
      .stato-col {
        grid-area: stato;
        flex-direction: row;
        flex-wrap: wrap;
        align-items: center;
      }
      .importi {
        grid-area: importi;
      }
      .gruppo header {
        flex-wrap: wrap;
        padding: 12px 16px;
      }
      .da-pagare {
        flex-basis: 100%;
      }
    }
  `,
})
export class PassivaPage implements OnInit {
  private readonly service = inject(ContabilitaService);
  private readonly materiali = inject(DdtService);
  private readonly personale = inject(PersonaleService);
  private readonly profile = inject(ProfiloService);
  private readonly dialog = inject(MatDialog);
  private readonly snack = inject(MatSnackBar);

  protected readonly euro = euro;
  protected readonly dataIt = dataIt;
  protected readonly statoSal = statoSal;
  protected readonly scaduto = scaduto;
  protected readonly filtri = FILTRI;
  protected readonly oggi = oggiIso();

  protected readonly caricamento = signal(true);
  protected readonly offline = signal(false);
  protected readonly cantieri = signal<DatiContratto[]>([]);
  protected readonly cantiere = signal('');
  protected readonly tutti = signal<SalSubappalto[]>([]);
  protected readonly filtro = signal<Filtro>('');
  private ditteMaestranze: string[] | null = null;

  protected readonly delCantiere = computed(() =>
    this.tutti().filter((s) => s.siteId === this.cantiere()),
  );

  protected readonly conta = computed(() => {
    const r: Record<string, number> = {};
    for (const f of FILTRI) r[f.chiave] = this.delCantiere().filter(f.prova).length;
    return r;
  });

  protected readonly totali = computed(() => {
    const confermati = this.delCantiere().filter((s) => s.status === 'confirmed');
    return {
      confermato: somma(confermati),
      daPagare: somma(
        confermati.filter((s) => !s.paidOn).map((s) => ({ amount: s.amount - s.retention })),
      ),
      scaduti: confermati.filter((s) => scaduto(s, this.oggi)).length,
    };
  });

  protected readonly gruppi = computed<GruppoDitta[]>(() => {
    const prova = FILTRI.find((f) => f.chiave === this.filtro())?.prova ?? (() => true);
    const mappa = new Map<string, GruppoDitta>();
    for (const s of this.delCantiere()) {
      const k = chiaveDitta(s.companyName);
      const g = mappa.get(k) ?? { ditta: s.companyName, sal: [], confermato: 0, daPagare: 0 };
      if (s.status === 'confirmed') {
        g.confermato += s.amount;
        if (!s.paidOn) g.daPagare += s.amount - s.retention;
      }
      if (prova(s)) g.sal.push(s);
      mappa.set(k, g);
    }
    return [...mappa.values()]
      .filter((g) => g.sal.length > 0)
      .map((g) => ({ ...g, sal: [...g.sal].sort((a, b) => b.number - a.number) }))
      .sort((a, b) => a.ditta.localeCompare(b.ditta, 'it'));
  });

  protected puo(permesso: string): boolean {
    return this.profile.hasPermission(permesso);
  }

  async ngOnInit(): Promise<void> {
    try {
      const [cantieri] = await Promise.all([this.service.datiContratto(), this.ricarica()]);
      const aperti = cantieri.filter((c) => c.status !== 'closed');
      this.cantieri.set(aperti);
      const ricordato = localStorage.getItem(CHIAVE_CANTIERE_CONTABILITA);
      this.cantiere.set((aperti.find((c) => c.id === ricordato) ?? aperti[0])?.id ?? '');
    } finally {
      this.caricamento.set(false);
    }
  }

  protected scegliCantiere(id: string): void {
    this.cantiere.set(id);
    this.filtro.set('');
    localStorage.setItem(CHIAVE_CANTIERE_CONTABILITA, id);
  }

  private async ricarica(): Promise<void> {
    const r = await this.service.sal();
    this.tutti.set(r.sal);
    this.offline.set(r.offline);
  }

  private nomeCantiere(): string {
    const c = this.cantieri().find((x) => x.id === this.cantiere());
    return c ? `${c.code ? c.code + ' · ' : ''}${c.name}` : '';
  }

  /** Ditte dell'elenco «Subappalto e cottimo» più quelle già usate nei SAL, senza doppioni. */
  private async ditte(): Promise<string[]> {
    if (this.ditteMaestranze === null) {
      try {
        this.ditteMaestranze = (await this.personale.load())
          .filter((p) => p.kind !== 'company' && p.companyName?.trim())
          .map((p) => p.companyName!.trim());
      } catch {
        this.ditteMaestranze = [];
      }
    }
    const viste = new Map<string, string>();
    for (const d of [...this.ditteMaestranze, ...this.tutti().map((s) => s.companyName)]) {
      if (!viste.has(chiaveDitta(d))) viste.set(chiaveDitta(d), d);
    }
    return [...viste.values()].sort((a, b) => a.localeCompare(b, 'it'));
  }

  private async wbs(): Promise<VoceWbs[]> {
    try {
      return await this.materiali.wbs(this.cantiere());
    } catch {
      return [];
    }
  }

  private async ddtConfermati(): Promise<Ddt[]> {
    if (!this.puo('materiali-ddt:view')) return [];
    try {
      return (await this.materiali.elenco({ siteId: this.cantiere(), status: 'confirmed' })).ddt;
    } catch {
      return [];
    }
  }

  protected async apri(sal?: SalSubappalto): Promise<void> {
    const id = sal?.id ?? uuidv7();
    const [ditte, wbs, ddt] = await Promise.all([this.ditte(), this.wbs(), this.ddtConfermati()]);
    const altrove = new Set(
      this.tutti()
        .filter((s) => s.id !== id)
        .flatMap((s) =>
          s.deliveryNotes.map((d) => d.deliveryNoteId).filter((x): x is string => !!x),
        ),
    );
    const contratto = this.cantieri().find((c) => c.id === this.cantiere());
    const data: DatiDialogoSal = {
      sal,
      id,
      siteId: this.cantiere(),
      cantiere: this.nomeCantiere(),
      tutti: this.tutti(),
      ditte,
      wbs,
      ddt,
      ddtAltrove: altrove,
      puoModificare: this.puo('contabilita-passiva:edit'),
      puoApprovare: this.puo('accounting:approve'),
      giorniPagamento: contratto?.paymentDays ?? null,
    };
    const ref = this.dialog.open<SalDialog, DatiDialogoSal, EsitoDialogoSal>(SalDialog, {
      data,
      width: '860px',
      maxWidth: '96vw',
      autoFocus: sal ? 'dialog' : 'first-tabbable',
    });
    const esito = await firstValueFrom(ref.afterClosed());
    if (!esito) return;
    if (esito.azione === 'stampa' && sal) {
      stampaSal(sal, this.nomeCantiere(), wbs, ddt);
      return;
    }
    if (esito.azione === 'elimina' && sal) {
      const ok = await openConfirm(this.dialog, {
        title: 'Eliminare il SAL?',
        message: `Il SAL n. ${sal.number} di «${sal.companyName}» verrà eliminato.`,
        confirm: 'Elimina',
      });
      if (!ok) return;
      await this.service.eliminaSal(sal);
      this.snack.open('SAL eliminato', undefined, { duration: 3000 });
    } else if (esito.azione === 'salva') {
      await this.service.salvaSal(sal ?? null, esito.dati, id);
      this.snack.open(messaggio(sal, esito.dati.status, esito.dati.paidOn), undefined, {
        duration: 3000,
      });
    }
    await new Promise((r) => setTimeout(r, 300));
    await this.ricarica();
  }
}

function somma(righe: readonly { amount: number }[]): number {
  return Math.round(righe.reduce((t, r) => t + r.amount, 0) * 100) / 100;
}

function messaggio(prima: SalSubappalto | undefined, stato: string, pagato: string | null): string {
  if (prima?.status === 'confirmed' && stato === 'draft') return 'SAL sbloccato';
  if (prima?.status !== 'confirmed' && stato === 'confirmed') return 'SAL confermato e bloccato';
  if (prima?.status === 'confirmed' && !!prima.paidOn !== !!pagato) {
    return pagato ? 'SAL segnato pagato' : 'Pagamento annullato';
  }
  return 'SAL salvato';
}
