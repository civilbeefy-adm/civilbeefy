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
import {
  DocumentoAttivo,
  ETICHETTE_TIPO,
  FILTRI_ATTIVA,
  FiltroAttiva,
  ICONE_TIPO,
  TipoDocumento,
  accordoDi,
  ivato,
  nelFiltro,
  statoIncasso,
  totaliAttiva,
} from './attiva.model';
import { DatiContratto, dataIt, oggiIso } from './contabilita.model';
import { ContabilitaService } from './contabilita.service';
import { CHIAVE_CANTIERE_CONTABILITA } from './costi-industriali.page';
import { DatiDialogoDocumento, DocumentoDialog, EsitoDialogoDocumento } from './documento.dialog';

/**
 * Contabilità attiva (voce 1.17c): SAL, fatture, liste in economia, riserve e accordi bonari verso il committente, per
 * cantiere, con i filtri Da incassare, Scadute, Incassate e Tutte. Le liste in economia stanno sotto il loro SAL
 * (regola 9). Il capocantiere vede e prepara solo SAL e liste; incassi, riserve e accordi sono della direzione.
 */
@Component({
  selector: 'app-contabilita-attiva',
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
        <h1>Contabilità attiva</h1>
        <span class="subtitle">{{
          approva ? 'SAL, fatture e riserve verso il committente' : 'SAL e liste in economia'
        }}</span>
        <span class="spacer"></span>
        @if (cantiere() && modifica) {
          @if (approva) {
            <button mat-stroked-button (click)="esportaRiserve()" [disabled]="riserve() === 0">
              <mat-icon>download</mat-icon>Esporta le riserve in Excel
            </button>
            <button
              mat-stroked-button
              (click)="apri(undefined, 'reserve')"
              data-testid="new-reserve"
            >
              <mat-icon>gavel</mat-icon>Nuova riserva
            </button>
          }
          <button mat-flat-button (click)="apri()" data-testid="new-document">
            <mat-icon>add</mat-icon>{{ approva ? 'Nuovo SAL o fattura' : 'Nuovo SAL' }}
          </button>
        }
      </div>

      @if (offline()) {
        <p class="avviso-rete" role="status">
          <mat-icon aria-hidden="true">cloud_off</mat-icon>Sei offline: vedi i documenti dell'ultimo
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
        <div class="elenco scheletro" aria-busy="true" aria-label="Caricamento dei documenti">
          @for (n of [1, 2, 3]; track n) {
            <div aria-hidden="true"><span></span><span></span></div>
          }
        </div>
      } @else if (!cantiere()) {
        <section class="vuoto">
          <mat-icon aria-hidden="true">location_on</mat-icon>
          <h2>Nessun cantiere da mostrare</h2>
          <p>La contabilità attiva si vede per cantiere: non ne hai ancora uno assegnato.</p>
        </section>
      } @else if (delCantiere().length === 0) {
        <section class="vuoto">
          <mat-icon aria-hidden="true">request_quote</mat-icon>
          <h2>Nessun documento su questo cantiere</h2>
          @if (modifica) {
            <p>
              Registra il primo SAL emesso al committente: le liste in economia si collegano al SAL
              e il suo importo entra nella situazione del cantiere.
            </p>
            <button mat-flat-button (click)="apri()">
              <mat-icon>add</mat-icon>Registra il primo SAL
            </button>
          }
        </section>
      } @else {
        <div class="sintesi-totali" aria-label="Totali del cantiere">
          <div>
            <span class="etichetta">Contabilizzato</span>
            <span class="valore">{{ euro(totali().contabilizzato) }}</span>
            <span class="nota">SAL e liste in economia</span>
          </div>
          @if (approva) {
            <div>
              <span class="etichetta">Da incassare</span>
              <span class="valore">{{ euro(totali().daIncassare) }}</span>
              <span class="nota">IVA compresa</span>
            </div>
            @if (totali().scaduto > 0) {
              <div class="scaduti">
                <span class="etichetta"
                  ><mat-icon aria-hidden="true">schedule</mat-icon>Scaduto</span
                >
                <span class="valore">{{ euro(totali().scaduto) }}</span>
                <span class="nota">oltre la scadenza</span>
              </div>
            }
            <div>
              <span class="etichetta">Incassato</span>
              <span class="valore">{{ euro(totali().incassato) }}</span>
              <span class="nota">IVA compresa</span>
            </div>
            @if (totali().riserveAperte > 0) {
              <div>
                <span class="etichetta">Riserve aperte</span>
                <span class="valore">{{ euro(totali().riserveAperte) }}</span>
                <span class="nota">importo richiesto</span>
              </div>
            }
          }
        </div>

        <mat-button-toggle-group
          class="filtri"
          aria-label="Filtra i documenti"
          hideSingleSelectionIndicator
          [value]="filtro()"
          (change)="filtro.set($event.value ?? 'tutte')"
        >
          @for (f of filtri; track f.chiave) {
            <mat-button-toggle
              [value]="f.chiave"
              [disabled]="f.chiave !== 'tutte' && conta()[f.chiave] === 0"
            >
              <span class="conta">{{ conta()[f.chiave] }}</span> {{ f.etichetta }}
            </mat-button-toggle>
          }
        </mat-button-toggle-group>

        @if (righe().length) {
          <div class="elenco" role="list" aria-label="Documenti">
            @for (d of righe(); track d.id) {
              <div role="listitem" class="voce-elenco">
                <button
                  type="button"
                  class="riga"
                  (click)="apri(d)"
                  [attr.data-testid]="'doc-' + d.kind + '-' + d.number"
                >
                  <span class="icona" [class]="'icona ' + d.kind" aria-hidden="true"
                    ><mat-icon>{{ icone[d.kind] }}</mat-icon></span
                  >
                  <span class="testo">
                    <span class="titolo">{{ etichette[d.kind] }} n. {{ d.number }}</span>
                    <span class="sotto"
                      >del {{ dataIt(d.docDate)
                      }}{{ d.description ? ' · ' + d.description : '' }}</span
                    >
                  </span>
                  <span class="stato-col">
                    @switch (statoIncasso(d, oggi)) {
                      @case ('incassato') {
                        <span class="chip incassato"
                          ><mat-icon aria-hidden="true">savings</mat-icon>Incassato il
                          {{ dataIt(d.collectedOn) }}</span
                        >
                      }
                      @case ('scaduto') {
                        <span class="chip errore"
                          ><mat-icon aria-hidden="true">warning</mat-icon>Scaduto il
                          {{ dataIt(d.dueDate) }}</span
                        >
                      }
                      @case ('da-incassare') {
                        <span class="chip"
                          ><mat-icon aria-hidden="true">schedule</mat-icon
                          >{{
                            d.dueDate
                              ? 'Da incassare entro il ' + dataIt(d.dueDate)
                              : 'Da incassare'
                          }}</span
                        >
                      }
                    }
                    @if (d.kind === 'reserve') {
                      @if (accordo(d); as a) {
                        <span class="chip incassato"
                          ><mat-icon aria-hidden="true">handshake</mat-icon>Chiusa dall'accordo n.
                          {{ a.number }}</span
                        >
                      } @else {
                        <span class="chip aperta"
                          ><mat-icon aria-hidden="true">pending</mat-icon>Aperta</span
                        >
                      }
                    }
                    @if (d.kind === 'settlement' && d.settledReserves.length) {
                      <span class="sotto"
                        >Chiude
                        {{
                          d.settledReserves.length === 1
                            ? '1 riserva'
                            : d.settledReserves.length + ' riserve'
                        }}{{ d.settledAmount ? ' · richiesti ' + euro(d.settledAmount) : '' }}</span
                      >
                    }
                  </span>
                  <span class="importi">
                    @if (d.kind === 'reserve') {
                      <span class="importo">{{ euro(d.requestedAmount ?? 0) }}</span>
                      <span class="sotto">richiesti</span>
                    } @else {
                      <span class="importo">{{ euro(d.amount) }}</span>
                      @if (d.kind === 'sal' && (liste().get(d.id) ?? []).length) {
                        <span class="sotto">con liste {{ euro(d.amount + sommaListe(d.id)) }}</span>
                      } @else if (d.vatRate) {
                        <span class="sotto">IVA compresa {{ euro(ivato(d)) }}</span>
                      }
                    }
                  </span>
                </button>
                @for (l of liste().get(d.id) ?? []; track l.id) {
                  <button
                    type="button"
                    class="riga lista"
                    (click)="apri(l)"
                    [attr.data-testid]="'doc-economy_list-' + l.number"
                  >
                    <span class="icona economy_list" aria-hidden="true"
                      ><mat-icon>subdirectory_arrow_right</mat-icon></span
                    >
                    <span class="testo">
                      <span class="titolo">Lista in economia n. {{ l.number }}</span>
                      <span class="sotto"
                        >del {{ dataIt(l.docDate) }} · si somma al SAL n. {{ d.number }}</span
                      >
                    </span>
                    <span class="stato-col"></span>
                    <span class="importi"
                      ><span class="importo">{{ euro(l.amount) }}</span></span
                    >
                  </button>
                }
              </div>
            }
          </div>
        } @else {
          <section class="vuoto">
            <mat-icon aria-hidden="true">filter_alt_off</mat-icon>
            <h2>Nessun documento corrisponde al filtro</h2>
            <button mat-button (click)="filtro.set('tutte')">Mostra tutti</button>
          </section>
        }
      }
    </div>
  `,
  styles: `
    .spacer {
      flex: 1;
    }
    .page-header {
      flex-wrap: wrap;
      row-gap: 8px;
    }
    .page-header button {
      margin-left: 8px;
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
      gap: 12px 40px;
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
    .nota {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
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
    .elenco {
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface);
      overflow: hidden;
    }
    .voce-elenco {
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .voce-elenco:last-child {
      border-bottom: 0;
    }
    .riga {
      display: grid;
      grid-template-columns: 40px minmax(0, 1.6fr) minmax(200px, 1.2fr) minmax(130px, auto);
      align-items: center;
      column-gap: 16px;
      width: 100%;
      min-height: 56px;
      padding: 10px 20px;
      border: 0;
      background: none;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
      transition: background-color 150ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    .riga:hover {
      background: var(--mat-sys-surface-container-low);
    }
    .riga:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: -2px;
    }
    .riga.lista {
      min-height: 52px;
      padding-left: 56px;
      background: var(--mat-sys-surface-container-lowest);
    }
    .riga.lista:hover {
      background: var(--mat-sys-surface-container-low);
    }
    .icona {
      display: grid;
      place-items: center;
      width: 40px;
      height: 40px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
    }
    .icona.invoice {
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .icona.reserve,
    .icona.settlement {
      background: var(--mat-sys-surface-container-highest);
      color: var(--mat-sys-on-surface);
    }
    .icona.economy_list {
      width: 32px;
      height: 32px;
      background: none;
      color: var(--mat-sys-on-surface-variant);
    }
    .testo,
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
      max-width: 100%;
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
    .chip.incassato {
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .chip.aperta {
      background: var(--mat-sys-tertiary);
      color: var(--mat-sys-on-tertiary);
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
      .page-header button {
        margin-left: 0;
      }
      .sintesi-totali {
        gap: 12px 24px;
      }
      .filtri {
        flex-wrap: nowrap;
        overflow-x: auto;
        scrollbar-width: none;
      }
      .riga {
        grid-template-columns: 40px minmax(0, 1fr) auto;
        grid-template-areas:
          'icona testo importi'
          'icona stato stato';
        row-gap: 8px;
        padding: 12px 16px;
      }
      .riga.lista {
        padding-left: 32px;
        grid-template-areas: 'icona testo importi';
      }
      .icona {
        grid-area: icona;
        align-self: start;
      }
      .testo {
        grid-area: testo;
      }
      .stato-col {
        grid-area: stato;
        flex-direction: row;
        flex-wrap: wrap;
        align-items: center;
      }
      .stato-col:empty {
        display: none;
      }
      .importi {
        grid-area: importi;
      }
    }
  `,
})
export class AttivaPage implements OnInit {
  private readonly service = inject(ContabilitaService);
  private readonly profile = inject(ProfiloService);
  private readonly dialog = inject(MatDialog);
  private readonly snack = inject(MatSnackBar);

  protected readonly euro = euro;
  protected readonly dataIt = dataIt;
  protected readonly ivato = ivato;
  protected readonly statoIncasso = statoIncasso;
  protected readonly etichette = ETICHETTE_TIPO;
  protected readonly icone = ICONE_TIPO;
  protected readonly filtri = FILTRI_ATTIVA;
  protected readonly oggi = oggiIso();
  protected readonly modifica = this.profile.hasPermission('contabilita-attiva:edit');
  protected readonly approva = this.profile.hasPermission('accounting:approve');

  protected readonly caricamento = signal(true);
  protected readonly offline = signal(false);
  protected readonly cantieri = signal<DatiContratto[]>([]);
  protected readonly cantiere = signal('');
  protected readonly tutti = signal<DocumentoAttivo[]>([]);
  protected readonly filtro = signal<FiltroAttiva>('tutte');

  protected readonly delCantiere = computed(() =>
    this.tutti().filter((d) => d.siteId === this.cantiere()),
  );

  protected readonly totali = computed(() => totaliAttiva(this.delCantiere(), this.oggi));

  protected readonly riserve = computed(
    () => this.delCantiere().filter((d) => d.kind === 'reserve').length,
  );

  protected readonly conta = computed(() => {
    const r: Record<string, number> = {};
    for (const f of FILTRI_ATTIVA) {
      r[f.chiave] = this.delCantiere().filter(
        (d) => d.kind !== 'economy_list' && nelFiltro(d, f.chiave, this.oggi),
      ).length;
    }
    return r;
  });

  /** Liste in economia per SAL: si mostrano sotto il loro SAL. */
  protected readonly liste = computed(() => {
    const m = new Map<string, DocumentoAttivo[]>();
    for (const d of this.delCantiere()) {
      if (d.kind === 'economy_list' && d.salId) m.set(d.salId, [...(m.get(d.salId) ?? []), d]);
    }
    return m;
  });

  protected readonly righe = computed(() =>
    this.delCantiere().filter(
      (d) => d.kind !== 'economy_list' && nelFiltro(d, this.filtro(), this.oggi),
    ),
  );

  protected sommaListe(salId: string): number {
    return (this.liste().get(salId) ?? []).reduce((t, l) => t + l.amount, 0);
  }

  protected accordo(d: DocumentoAttivo): DocumentoAttivo | undefined {
    return accordoDi(d, this.delCantiere());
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
    this.filtro.set('tutte');
    localStorage.setItem(CHIAVE_CANTIERE_CONTABILITA, id);
  }

  private async ricarica(): Promise<void> {
    const r = await this.service.documenti();
    this.tutti.set(r.documenti);
    this.offline.set(r.offline);
  }

  private contratto(): DatiContratto | undefined {
    return this.cantieri().find((x) => x.id === this.cantiere());
  }

  private nomeCantiere(): string {
    const c = this.contratto();
    return c ? `${c.code ? c.code + ' · ' : ''}${c.name}` : '';
  }

  protected async esportaRiserve(): Promise<void> {
    const { esportaRiserve } = await import('./excel-contabilita');
    await esportaRiserve(
      this.delCantiere(),
      this.nomeCantiere(),
      `riserve-${this.contratto()?.code ?? 'cantiere'}.xlsx`,
    );
  }

  protected async apri(documento?: DocumentoAttivo, tipo: TipoDocumento = 'sal'): Promise<void> {
    const id = documento?.id ?? uuidv7();
    const data: DatiDialogoDocumento = {
      documento,
      tipo,
      id,
      siteId: this.cantiere(),
      cantiere: this.nomeCantiere(),
      committente: this.contratto()?.client ?? null,
      tutti: this.tutti(),
      puoModificare: this.modifica,
      puoApprovare: this.approva,
    };
    const ref = this.dialog.open<DocumentoDialog, DatiDialogoDocumento, EsitoDialogoDocumento>(
      DocumentoDialog,
      {
        data,
        width: '820px',
        maxWidth: '96vw',
        autoFocus: documento ? 'dialog' : 'first-tabbable',
      },
    );
    const esito = await firstValueFrom(ref.afterClosed());
    if (!esito) return;
    if (esito.azione === 'elimina' && documento) {
      const ok = await openConfirm(this.dialog, {
        title: `Eliminare ${ETICHETTE_TIPO[documento.kind].toLowerCase()} n. ${documento.number}?`,
        message:
          documento.kind === 'sal' && this.liste().get(documento.id)?.length
            ? 'Il SAL ha liste in economia collegate: elimina prima quelle, altrimenti il server lo rifiuta.'
            : 'Il documento verrà eliminato con i suoi allegati.',
        confirm: 'Elimina',
      });
      if (!ok) return;
      await this.service.eliminaDocumento(documento);
      this.snack.open('Documento eliminato', undefined, { duration: 3000 });
    } else if (esito.azione === 'salva') {
      await this.service.salvaDocumento(documento ?? null, esito.dati, id);
      const incasso = !!documento && !!documento.collectedOn !== !!esito.dati.collectedOn;
      this.snack.open(
        incasso
          ? esito.dati.collectedOn
            ? 'Segnato incassato'
            : 'Incasso annullato'
          : `${ETICHETTE_TIPO[esito.dati.kind]} salvato`,
        undefined,
        { duration: 3000 },
      );
    }
    await new Promise((r) => setTimeout(r, 300));
    await this.ricarica();
  }
}
