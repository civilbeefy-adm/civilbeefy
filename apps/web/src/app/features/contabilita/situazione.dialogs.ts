import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { CampoDataComponent } from '../../shared/campo-data.component';
import { euro } from '../../shared/euro';
import { uuidv7 } from '../../shared/uuid';
import { AllegatiComponent } from '../allegati/allegati.component';
import { importoDaTesto, oggiIso, testoImporto } from './contabilita.model';
import { ENTITA_ALLEGATI_SITUAZIONE } from './contabilita.service';
import {
  DefinizioneSezione,
  ETICHETTE_STIMA,
  PeriodoSg,
  RigaSituazione,
  SEZIONI,
  SezioneRiga,
  StatoStima,
  importoStima,
} from './situazione.model';

const STILI_COMUNI = `
  .griglia {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    column-gap: 16px;
    row-gap: 12px;
    align-items: start;
  }
  .largo {
    grid-column: 1 / -1;
  }
  .aiuto {
    margin: 0 0 16px;
    color: var(--mat-sys-on-surface-variant);
    font: var(--mat-sys-body-medium);
  }
  .blocco {
    margin-top: 16px;
    padding-top: 16px;
    border-top: 1px solid var(--mat-sys-outline-variant);
  }
  .blocco h3 {
    margin: 0 0 8px;
    font: var(--mat-sys-title-small);
  }
  .codice {
    font: var(--mat-sys-label-medium);
    font-variant-numeric: tabular-nums;
    color: var(--mat-sys-on-surface-variant);
  }
  .spacer {
    flex: 1;
  }
  .elimina {
    color: var(--mat-sys-error);
  }
  @media (max-width: 700px) {
    .griglia {
      grid-template-columns: minmax(0, 1fr);
    }
  }
`;

// ---- Dati della situazione ----------------------------------------------------------------------------------------

export interface DatiDialogoParametri {
  nuova: boolean;
  asOf: string;
  companySharePct: number;
  variations: number;
  advance: number;
  bidProfit: number | null;
  overheadPeriods: PeriodoSg[];
  /** SG % del cantiere, usata quando non si divide per periodo. */
  sgCantiere: number | null;
}

export type EsitoParametri = Omit<DatiDialogoParametri, 'nuova' | 'sgCantiere'>;

interface PeriodoTesto {
  label: string;
  toYear: number | null;
  pct: number | null;
}

/** «Nuova situazione» e «Dati della situazione»: data, quota in ATI, perizie, anticipazione, utile di gara, SG. */
@Component({
  selector: 'app-situazione-parametri-dialog',
  imports: [
    FormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSlideToggleModule,
    CampoDataComponent,
  ],
  template: `
    <h2 mat-dialog-title>{{ data.nuova ? 'Nuova situazione' : 'Dati della situazione' }}</h2>
    <mat-dialog-content>
      <p class="aiuto">
        I numeri automatici (SAL, accordi bonari, costi industriali) si calcolano fino alla data.
      </p>
      <div class="griglia">
        <app-campo-data
          etichetta="Situazione a tutto il"
          [(valore)]="asOf"
          [obbligatorio]="true"
          testid="statement-date"
        />
        <mat-form-field subscriptSizing="dynamic">
          <mat-label>Quota impresa in ATI (%)</mat-label>
          <input matInput type="number" min="0.01" max="100" step="0.01" [(ngModel)]="quota" />
          <mat-hint>100 se l'impresa è sola</mat-hint>
        </mat-form-field>
        <mat-form-field subscriptSizing="dynamic">
          <mat-label>Perizie e varianti (€)</mat-label>
          <input matInput inputmode="decimal" [(ngModel)]="perizie" />
        </mat-form-field>
        <mat-form-field subscriptSizing="dynamic">
          <mat-label>Anticipazione (€)</mat-label>
          <input matInput inputmode="decimal" [(ngModel)]="anticipazione" />
        </mat-form-field>
        <mat-form-field subscriptSizing="dynamic">
          <mat-label>Utile di gara (€)</mat-label>
          <input matInput inputmode="decimal" [(ngModel)]="utileGara" />
          <mat-hint>A mano finché non c'è la sezione gara</mat-hint>
        </mat-form-field>
      </div>

      <section class="blocco" aria-labelledby="sg-titolo">
        <h3 id="sg-titolo">Spese generali</h3>
        <mat-slide-toggle [checked]="perPeriodo()" (change)="cambiaPerPeriodo($event.checked)">
          Dividi per periodo (es. anni precedenti 13 %, anno in corso 6,5 %)
        </mat-slide-toggle>
        @if (!perPeriodo()) {
          <p class="aiuto nota">
            Si usa la percentuale del cantiere:
            {{ data.sgCantiere == null ? 'non impostata (0 %)' : data.sgCantiere + ' %' }}. La cambi
            da «Dati del contratto» nei Costi industriali.
          </p>
        } @else {
          @for (p of periodi(); track $index; let ultimo = $last) {
            <div class="periodo">
              <mat-form-field subscriptSizing="dynamic">
                <mat-label>Periodo</mat-label>
                <input matInput [(ngModel)]="p.label" maxlength="100" />
              </mat-form-field>
              @if (ultimo) {
                <span class="fino">e seguenti</span>
              } @else {
                <mat-form-field subscriptSizing="dynamic">
                  <mat-label>Fino all'anno</mat-label>
                  <input matInput type="number" min="1990" max="2200" [(ngModel)]="p.toYear" />
                </mat-form-field>
              }
              <mat-form-field subscriptSizing="dynamic">
                <mat-label>SG %</mat-label>
                <input matInput type="number" min="0" max="100" step="0.1" [(ngModel)]="p.pct" />
              </mat-form-field>
              <button
                mat-icon-button
                type="button"
                (click)="togliPeriodo($index)"
                [disabled]="periodi().length <= 2"
                aria-label="Togli il periodo"
              >
                <mat-icon>close</mat-icon>
              </button>
            </div>
          }
          <button mat-button type="button" (click)="aggiungiPeriodo()">
            <mat-icon>add</mat-icon>Aggiungi un periodo
          </button>
        }
      </section>
    </mat-dialog-content>
    <mat-dialog-actions>
      <span class="spacer"></span>
      <button mat-button mat-dialog-close>Annulla</button>
      <button mat-flat-button [disabled]="!valido()" (click)="salva()" data-testid="statement-save">
        {{ data.nuova ? 'Crea la situazione' : 'Salva' }}
      </button>
    </mat-dialog-actions>
  `,
  styles:
    STILI_COMUNI +
    `
    .nota { margin: 8px 0 0; }
    .periodo {
      display: grid;
      grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr) 110px 40px;
      gap: 8px;
      align-items: center;
      margin-top: 12px;
    }
    .fino {
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-medium);
    }
    @media (max-width: 700px) {
      .periodo { grid-template-columns: minmax(0, 1fr) 90px 80px 40px; }
    }
  `,
})
export class SituazioneParametriDialog {
  protected readonly data = inject<DatiDialogoParametri>(MAT_DIALOG_DATA);
  private readonly ref =
    inject<MatDialogRef<SituazioneParametriDialog, EsitoParametri>>(MatDialogRef);

  protected asOf = this.data.asOf;
  protected quota: number | null = this.data.companySharePct;
  protected perizie = testoImporto(this.data.variations || null);
  protected anticipazione = testoImporto(this.data.advance || null);
  protected utileGara = testoImporto(this.data.bidProfit);
  protected readonly periodi = signal<PeriodoTesto[]>(
    this.data.overheadPeriods.map((p) => ({ label: p.label ?? '', toYear: p.toYear, pct: p.pct })),
  );
  protected readonly perPeriodo = signal(this.data.overheadPeriods.length > 0);

  protected cambiaPerPeriodo(si: boolean): void {
    this.perPeriodo.set(si);
    if (si && this.periodi().length === 0) {
      const anno = Number((this.asOf || oggiIso()).slice(0, 4));
      this.periodi.set([
        { label: 'Anni precedenti', toYear: anno - 1, pct: 13 },
        { label: 'Anno in corso', toYear: null, pct: 6.5 },
      ]);
    }
  }

  protected aggiungiPeriodo(): void {
    this.periodi.update((p) => {
      const prima = p.slice(0, -1);
      const ultimo = p[p.length - 1];
      const anno = (prima.at(-1)?.toYear ?? Number(this.asOf.slice(0, 4)) - 2) + 1;
      return [...prima, { label: '', toYear: anno, pct: ultimo?.pct ?? 0 }, ultimo];
    });
  }

  protected togliPeriodo(i: number): void {
    this.periodi.update((p) => {
      const nuovi = p.filter((_, k) => k !== i);
      nuovi[nuovi.length - 1] = { ...nuovi[nuovi.length - 1], toYear: null };
      return nuovi;
    });
  }

  private numero(t: string): number | null {
    return t.trim() ? importoDaTesto(t) : 0;
  }

  protected valido(): boolean {
    if (!this.asOf || this.quota == null || this.quota <= 0 || this.quota > 100) return false;
    if ([this.perizie, this.anticipazione].some((t) => this.numero(t) === null)) return false;
    if (this.utileGara.trim() && importoDaTesto(this.utileGara) === null) return false;
    if (!this.perPeriodo()) return true;
    let prima = -Infinity;
    return this.periodi().every((p, i, tutti) => {
      if (p.pct == null || p.pct < 0 || p.pct > 100) return false;
      if (i === tutti.length - 1) return true;
      const ok = p.toYear != null && p.toYear > prima;
      prima = p.toYear ?? prima;
      return ok;
    });
  }

  protected salva(): void {
    if (!this.valido()) return;
    this.ref.close({
      asOf: this.asOf,
      companySharePct: Number(this.quota),
      variations: this.numero(this.perizie) ?? 0,
      advance: this.numero(this.anticipazione) ?? 0,
      bidProfit: this.utileGara.trim() ? importoDaTesto(this.utileGara) : null,
      overheadPeriods: this.perPeriodo()
        ? this.periodi().map((p, i, tutti) => ({
            label: p.label.trim() || null,
            toYear: i === tutti.length - 1 ? null : Number(p.toYear),
            pct: Number(p.pct),
          }))
        : [],
    });
  }
}

// ---- Riga scritta a mano ------------------------------------------------------------------------------------------

export interface DatiDialogoRiga {
  sezione: SezioneRiga;
  riga?: RigaSituazione;
  codice: string;
  sola: boolean;
}

export type EsitoRiga = { azione: 'salva'; riga: RigaSituazione } | { azione: 'elimina' };

/** Una riga di A2–A5, delle rettifiche p1e1/p1e2 o di P2–P4, con i campi che servono alla sua sezione. */
@Component({
  selector: 'app-riga-situazione-dialog',
  imports: [
    FormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
    CampoDataComponent,
    AllegatiComponent,
  ],
  template: `
    <h2 mat-dialog-title>{{ def.titolo }}</h2>
    <mat-dialog-content>
      <p class="aiuto">{{ def.aiuto }}</p>
      <fieldset [disabled]="data.sola">
        <div class="griglia">
          <mat-form-field class="largo">
            <mat-label>Descrizione</mat-label>
            <input
              matInput
              [(ngModel)]="descrizione"
              required
              maxlength="500"
              [disabled]="data.sola"
              data-testid="row-description"
            />
          </mat-form-field>
          @if (def.campi.includes('calcolo')) {
            <mat-form-field subscriptSizing="dynamic">
              <mat-label>N°</mat-label>
              <input
                matInput
                type="number"
                min="0"
                [ngModel]="qa()"
                (ngModelChange)="qa.set($event)"
                [disabled]="data.sola"
              />
            </mat-form-field>
            <mat-form-field subscriptSizing="dynamic">
              <mat-label>n°</mat-label>
              <input
                matInput
                type="number"
                min="0"
                [ngModel]="qb()"
                (ngModelChange)="qb.set($event)"
                [disabled]="data.sola"
              />
            </mat-form-field>
            <mat-form-field subscriptSizing="dynamic">
              <mat-label>Giorni</mat-label>
              <input
                matInput
                type="number"
                min="0"
                [ngModel]="giorni()"
                (ngModelChange)="giorni.set($event)"
                [disabled]="data.sola"
                data-testid="row-days"
              />
            </mat-form-field>
            <mat-form-field subscriptSizing="dynamic">
              <mat-label>€ al giorno</mat-label>
              <input
                matInput
                inputmode="decimal"
                [ngModel]="tariffa()"
                (ngModelChange)="tariffa.set($event)"
                [disabled]="data.sola"
                data-testid="row-rate"
              />
            </mat-form-field>
          }
          <mat-form-field subscriptSizing="dynamic">
            <mat-label>Importo (€)</mat-label>
            <input
              matInput
              inputmode="decimal"
              [ngModel]="calcolato() ?? importo()"
              (ngModelChange)="importo.set($event)"
              [disabled]="data.sola || calcolato() !== null"
              data-testid="row-amount"
            />
            @if (calcolato() !== null) {
              <mat-hint>N° × n° × giorni × €/giorno</mat-hint>
            } @else if (importo().trim() && importoDaTesto(importo()) === null) {
              <mat-error>Numero o operazione non validi</mat-error>
            } @else {
              <mat-hint>Anche un'operazione, es. 12500+3200</mat-hint>
            }
          </mat-form-field>
          @if (def.campi.includes('stato')) {
            <mat-form-field subscriptSizing="dynamic">
              <mat-label>Stato</mat-label>
              <mat-select [(ngModel)]="stato" [disabled]="data.sola">
                <mat-option [value]="null">—</mat-option>
                @for (s of stati; track s) {
                  <mat-option [value]="s">{{ etichetteStima[s] }}</mat-option>
                }
              </mat-select>
            </mat-form-field>
          }
          @if (def.campi.includes('fornitore')) {
            <mat-form-field subscriptSizing="dynamic">
              <mat-label>Fornitore</mat-label>
              <input matInput [(ngModel)]="fornitore" maxlength="200" [disabled]="data.sola" />
            </mat-form-field>
          }
          @if (def.campi.includes('fattura')) {
            <mat-form-field subscriptSizing="dynamic">
              <mat-label>N. fattura</mat-label>
              <input matInput [(ngModel)]="fattura" maxlength="50" [disabled]="data.sola" />
            </mat-form-field>
            <app-campo-data
              etichetta="Data fattura"
              [(valore)]="dataFattura"
              [disabilitato]="data.sola"
            />
          }
          @if (def.campi.includes('tipo')) {
            <mat-form-field subscriptSizing="dynamic">
              <mat-label>Tipo di costo</mat-label>
              <input matInput [(ngModel)]="tipoCosto" maxlength="100" [disabled]="data.sola" />
            </mat-form-field>
            <mat-form-field subscriptSizing="dynamic">
              <mat-label>Competenza</mat-label>
              <input matInput [(ngModel)]="competenza" maxlength="100" [disabled]="data.sola" />
            </mat-form-field>
          }
          <mat-form-field class="largo">
            <mat-label>Note</mat-label>
            <input matInput [(ngModel)]="note" maxlength="1000" [disabled]="data.sola" />
          </mat-form-field>
        </div>
      </fieldset>
      <section class="blocco" aria-labelledby="allegati-riga">
        <h3 id="allegati-riga">
          Allegati <span class="codice">· codice {{ data.codice }}</span>
        </h3>
        <app-attachments [entityType]="entita" [entityId]="id" />
      </section>
    </mat-dialog-content>
    <mat-dialog-actions>
      @if (data.riga && !data.sola) {
        <button mat-button class="elimina" (click)="ref.close({ azione: 'elimina' })">
          <mat-icon>delete</mat-icon>Togli la riga
        </button>
      }
      <span class="spacer"></span>
      @if (data.sola) {
        <button mat-button mat-dialog-close>Chiudi</button>
      } @else {
        <button mat-button mat-dialog-close>Annulla</button>
        <button mat-flat-button [disabled]="!valido()" (click)="salva()" data-testid="row-save">
          Salva la riga
        </button>
      }
    </mat-dialog-actions>
  `,
  styles: STILI_COMUNI + `fieldset { margin: 0; padding: 0; border: 0; min-width: 0; }`,
})
export class RigaSituazioneDialog {
  protected readonly data = inject<DatiDialogoRiga>(MAT_DIALOG_DATA);
  protected readonly ref = inject<MatDialogRef<RigaSituazioneDialog, EsitoRiga>>(MatDialogRef);
  protected readonly def: DefinizioneSezione = SEZIONI[this.data.sezione];
  protected readonly entita = ENTITA_ALLEGATI_SITUAZIONE;
  protected readonly importoDaTesto = importoDaTesto;
  protected readonly etichetteStima = ETICHETTE_STIMA;
  protected readonly stati: StatoStima[] = ['estimate', 'provisional', 'final'];

  private readonly r = this.data.riga;
  protected readonly id = this.r?.id ?? uuidv7();
  protected descrizione = this.r?.description ?? '';
  protected readonly importo = signal(this.r ? testoImporto(this.r.amount) : '');
  protected readonly qa = signal<number | null>(this.r?.quantityA ?? null);
  protected readonly qb = signal<number | null>(this.r?.quantityB ?? null);
  protected readonly giorni = signal<number | null>(this.r?.days ?? null);
  protected readonly tariffa = signal(testoImporto(this.r?.dailyRate));
  protected stato: StatoStima | null =
    this.r?.estimateState ?? (this.data.sezione === 'p1e2' ? 'estimate' : null);
  protected fornitore = this.r?.supplier ?? '';
  protected fattura = this.r?.invoiceNumber ?? '';
  protected dataFattura = this.r?.invoiceDate ?? '';
  protected tipoCosto = this.r?.costType ?? '';
  protected competenza = this.r?.competence ?? '';
  protected note = this.r?.note ?? '';

  private readonly valoreTariffa = computed(() =>
    this.tariffa().trim() ? importoDaTesto(this.tariffa()) : null,
  );

  /** Importo calcolato dalla stima, se ci sono giorni e tariffa. */
  protected readonly calcolato = computed(() => {
    const g = numeroONull(this.giorni());
    const t = this.valoreTariffa();
    if (g === null || t === null) return null;
    return euroTesto(
      importoStima({
        quantityA: numeroONull(this.qa()),
        quantityB: numeroONull(this.qb()),
        days: g,
        dailyRate: t,
        amount: 0,
      }),
    );
  });

  protected valido(): boolean {
    if (!this.descrizione.trim()) return false;
    return this.calcolato() !== null || importoDaTesto(this.importo()) !== null;
  }

  protected salva(): void {
    if (!this.valido()) return;
    const testo = (v: string) => (v.trim() ? v.trim() : null);
    const calcolo = this.calcolato() !== null;
    const riga: RigaSituazione = {
      id: this.id,
      section: this.data.sezione,
      description: this.descrizione.trim(),
      amount: calcolo ? importoDaTesto(this.calcolato()!)! : importoDaTesto(this.importo())!,
      supplier: testo(this.fornitore),
      invoiceNumber: testo(this.fattura),
      invoiceDate: this.dataFattura || null,
      costType: testo(this.tipoCosto),
      competence: testo(this.competenza),
      estimateState: this.stato,
      quantityA: calcolo ? numeroONull(this.qa()) : null,
      quantityB: calcolo ? numeroONull(this.qb()) : null,
      days: calcolo ? numeroONull(this.giorni()) : null,
      dailyRate: calcolo ? this.valoreTariffa() : null,
      note: testo(this.note),
    };
    this.ref.close({ azione: 'salva', riga });
  }
}

function numeroONull(v: number | string | null): number | null {
  if (v === null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function euroTesto(v: number): string {
  return testoImporto(v);
}

// ---- Allegati di una voce intera ----------------------------------------------------------------------------------

export interface DatiDialogoAllegatiVoce {
  titolo: string;
  codice: string;
  entityId: string;
}

/** Allegati della voce intera (es. A1 con il registro di contabilità, P1 con il riepilogo dei costi). */
@Component({
  selector: 'app-allegati-voce-dialog',
  imports: [MatButtonModule, MatDialogModule, AllegatiComponent],
  template: `
    <h2 mat-dialog-title>{{ data.titolo }}</h2>
    <mat-dialog-content>
      <p class="aiuto">
        Codice degli allegati: <strong>{{ data.codice }}</strong>
      </p>
      <app-attachments [entityType]="entita" [entityId]="data.entityId" />
    </mat-dialog-content>
    <mat-dialog-actions>
      <span class="spacer"></span>
      <button mat-button mat-dialog-close>Chiudi</button>
    </mat-dialog-actions>
  `,
  styles: STILI_COMUNI,
})
export class AllegatiVoceDialog {
  protected readonly data = inject<DatiDialogoAllegatiVoce>(MAT_DIALOG_DATA);
  protected readonly entita = ENTITA_ALLEGATI_SITUAZIONE;
  protected readonly euro = euro;
}
