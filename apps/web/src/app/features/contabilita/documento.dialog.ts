import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { CampoDataComponent } from '../../shared/campo-data.component';
import { euro } from '../../shared/euro';
import { AllegatiComponent } from '../allegati/allegati.component';
import {
  DatiDocumento,
  DocumentoAttivo,
  ETICHETTE_TIPO,
  ICONE_TIPO,
  TIPI_CAPOCANTIERE,
  TipoDocumento,
  accordoDi,
  giorniTra,
  incassabile,
  ivato,
  piuGiorni,
  prossimoNumeroDocumento,
} from './attiva.model';
import { dataIt, importoDaTesto, oggiIso, testoImporto } from './contabilita.model';
import { ENTITA_ALLEGATI_ATTIVA } from './contabilita.service';

export interface DatiDialogoDocumento {
  /** Assente per un documento nuovo. */
  documento?: DocumentoAttivo;
  /** Tipo proposto per un documento nuovo. */
  tipo: TipoDocumento;
  /** Id del documento nuovo, generato prima così gli allegati si accodano con lo stesso id. */
  id: string;
  siteId: string;
  cantiere: string;
  committente: string | null;
  tutti: DocumentoAttivo[];
  puoModificare: boolean;
  puoApprovare: boolean;
}

export type EsitoDialogoDocumento =
  { azione: 'salva'; dati: DatiDocumento } | { azione: 'elimina' };

/**
 * Scheda di un documento della contabilità attiva (voce 1.17c): SAL, fattura, lista in economia (collegata a un SAL),
 * riserva (importo richiesto) o accordo bonario (riserve che chiude e importo riconosciuto), con scadenza anche in
 * giorni, incasso e allegati. Il capocantiere vede e prepara solo SAL e liste in economia, senza incassi.
 */
@Component({
  selector: 'app-documento-attivo-dialog',
  imports: [
    FormsModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatCheckboxModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
    CampoDataComponent,
    AllegatiComponent,
  ],
  template: `
    <h2 mat-dialog-title>{{ titolo() }}</h2>
    <mat-dialog-content>
      <div class="stato-riga">
        <span class="dove"
          ><mat-icon aria-hidden="true">location_on</mat-icon>{{ data.cantiere }}</span
        >
        @if (d?.collectedOn) {
          <span class="stato incassato"
            ><mat-icon aria-hidden="true">savings</mat-icon>Incassato il
            {{ dataIt(d!.collectedOn) }}</span
          >
        }
        @if (chiusaDa(); as a) {
          <span class="stato"
            ><mat-icon aria-hidden="true">handshake</mat-icon>Chiusa dall'accordo bonario n.
            {{ a.number }}</span
          >
        }
      </div>

      @if (!d) {
        <mat-button-toggle-group
          class="tipi"
          aria-label="Tipo di documento"
          hideSingleSelectionIndicator
          [value]="tipo()"
          (change)="cambiaTipo($event.value)"
        >
          @for (t of tipi; track t) {
            <mat-button-toggle [value]="t" [attr.data-testid]="'kind-' + t">
              <mat-icon aria-hidden="true">{{ icone[t] }}</mat-icon>{{ etichette[t] }}
            </mat-button-toggle>
          }
        </mat-button-toggle-group>
      }

      <fieldset [disabled]="!data.puoModificare">
        <div class="griglia">
          @if (tipo() === 'economy_list') {
            <mat-form-field class="largo" subscriptSizing="dynamic">
              <mat-label>SAL a cui si somma</mat-label>
              <mat-select
                [(ngModel)]="salId"
                required
                [disabled]="!data.puoModificare"
                data-testid="doc-sal"
              >
                @for (s of salDelCantiere; track s.id) {
                  <mat-option [value]="s.id"
                    >SAL n. {{ s.number }} del {{ dataIt(s.docDate) }} ·
                    {{ euro(s.amount) }}</mat-option
                  >
                }
              </mat-select>
              @if (salDelCantiere.length === 0) {
                <mat-hint>Registra prima un SAL: la lista in economia si somma a quello.</mat-hint>
              } @else {
                <mat-hint>L'importo della lista si somma a quello del SAL</mat-hint>
              }
            </mat-form-field>
          }
          <mat-form-field>
            <mat-label>Numero</mat-label>
            <input
              matInput
              [(ngModel)]="numero"
              required
              maxlength="50"
              [disabled]="!data.puoModificare"
              data-testid="doc-number"
            />
          </mat-form-field>
          <app-campo-data
            etichetta="Data"
            [(valore)]="dataDoc"
            [obbligatorio]="true"
            [disabilitato]="!data.puoModificare"
            testid="doc-date"
          />
          @if (tipo() === 'reserve') {
            <mat-form-field subscriptSizing="dynamic">
              <mat-label>Importo richiesto (€)</mat-label>
              <input
                matInput
                inputmode="decimal"
                [ngModel]="richiesto()"
                (ngModelChange)="richiesto.set($event)"
                required
                [disabled]="!data.puoModificare"
                data-testid="doc-requested"
              />
              @if (richiesto().trim() && valoreRichiesto() === null) {
                <mat-error>Numero o operazione non validi</mat-error>
              }
            </mat-form-field>
          } @else {
            <mat-form-field subscriptSizing="dynamic">
              <mat-label>{{
                tipo() === 'settlement' ? 'Importo riconosciuto (€)' : 'Importo senza IVA (€)'
              }}</mat-label>
              <input
                matInput
                inputmode="decimal"
                [ngModel]="importo()"
                (ngModelChange)="importo.set($event)"
                required
                [disabled]="!data.puoModificare"
                data-testid="doc-amount"
              />
              @if (importo().trim() && valoreImporto() === null) {
                <mat-error>Numero o operazione non validi</mat-error>
              } @else {
                <mat-hint>Anche un'operazione, es. 12500+3200</mat-hint>
              }
            </mat-form-field>
          }
          @if (conIva()) {
            <mat-form-field subscriptSizing="dynamic">
              <mat-label>IVA (%)</mat-label>
              <input
                matInput
                type="number"
                min="0"
                max="100"
                step="0.5"
                [ngModel]="iva()"
                (ngModelChange)="iva.set($event)"
                [disabled]="!data.puoModificare"
              />
              @if (valoreImporto() !== null && iva() != null) {
                <mat-hint
                  >IVA compresa
                  {{ euro(ivato({ amount: valoreImporto()!, vatRate: iva() })) }}</mat-hint
                >
              }
            </mat-form-field>
            <app-campo-data
              etichetta="Scadenza"
              [valore]="scadenza()"
              (valoreChange)="scadenza.set($event)"
              [disabilitato]="!data.puoModificare"
              testid="doc-due"
            />
            <mat-form-field subscriptSizing="dynamic">
              <mat-label>Oppure a giorni dalla data</mat-label>
              <input
                matInput
                type="number"
                min="0"
                step="1"
                [ngModel]="giorni()"
                (ngModelChange)="cambiaGiorni($event)"
                [disabled]="!data.puoModificare"
                data-testid="doc-days"
              />
              <mat-hint>Es. 60: la scadenza si calcola da sola</mat-hint>
            </mat-form-field>
          }
          @if (tipo() !== 'economy_list') {
            <mat-form-field class="largo">
              <mat-label>Committente</mat-label>
              <input
                matInput
                [(ngModel)]="committente"
                maxlength="200"
                [disabled]="!data.puoModificare"
              />
              <mat-hint>Dalla scheda cantiere, modificabile</mat-hint>
            </mat-form-field>
          }
          <mat-form-field class="largo">
            <mat-label>Descrizione</mat-label>
            <textarea
              matInput
              rows="2"
              [(ngModel)]="descrizione"
              maxlength="2000"
              [disabled]="!data.puoModificare"
            ></textarea>
          </mat-form-field>
        </div>

        @if (tipo() === 'settlement') {
          <section class="blocco" aria-labelledby="riserve-titolo">
            <div class="blocco-testa">
              <h3 id="riserve-titolo">Riserve chiuse da questo accordo</h3>
              @if (richiestoChiuso() > 0) {
                <span class="residuo"
                  >Richiesti {{ euro(richiestoChiuso()) }}
                  @if (valoreImporto() !== null) {
                    · riconosciuto {{ riconosciutoPct() }}
                  }
                </span>
              }
            </div>
            @if (riserveDisponibili.length === 0) {
              <p class="vuoto-blocco">
                Nessuna riserva aperta su questo cantiere. Registra prima le riserve con «Nuova
                riserva».
              </p>
            }
            <div class="riserve" role="group" aria-labelledby="riserve-titolo">
              @for (r of riserveDisponibili; track r.id) {
                <mat-checkbox
                  [checked]="riserve().includes(r.id)"
                  (change)="segnaRiserva(r.id, $event.checked)"
                  [disabled]="!data.puoModificare"
                >
                  Riserva n. {{ r.number }} · richiesti {{ euro(r.requestedAmount ?? 0) }}
                  @if (r.description) {
                    <span class="sotto">{{ r.description }}</span>
                  }
                </mat-checkbox>
              }
            </div>
          </section>
        }
      </fieldset>

      <section class="blocco" aria-labelledby="allegati-titolo">
        <h3 id="allegati-titolo">Documenti allegati</h3>
        <app-attachments [entityType]="entita" [entityId]="data.id" />
      </section>
    </mat-dialog-content>
    <mat-dialog-actions>
      @if (d && data.puoModificare) {
        <button mat-button class="elimina" (click)="ref.close({ azione: 'elimina' })">
          <mat-icon>delete</mat-icon>Elimina
        </button>
      }
      <span class="spacer"></span>
      @if (data.puoModificare) {
        <button mat-button mat-dialog-close>Annulla</button>
        @if (d && data.puoApprovare && incassabile(tipo())) {
          @if (d.collectedOn) {
            <button mat-stroked-button [disabled]="!valido()" (click)="salva(null)">
              Annulla l'incasso
            </button>
          } @else {
            <button
              mat-stroked-button
              [disabled]="!valido()"
              (click)="salva(oggi)"
              data-testid="doc-collect"
            >
              <mat-icon>savings</mat-icon>Segna incassata oggi
            </button>
          }
        }
        <button
          mat-flat-button
          [disabled]="!valido()"
          (click)="salva(d?.collectedOn ?? null)"
          data-testid="doc-save"
        >
          Salva
        </button>
      } @else {
        <button mat-button mat-dialog-close>Chiudi</button>
      }
    </mat-dialog-actions>
  `,
  styles: `
    fieldset {
      margin: 0;
      padding: 0;
      border: 0;
      min-width: 0;
    }
    .stato-riga {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 12px;
      margin-bottom: 16px;
    }
    .dove {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      color: var(--mat-sys-on-surface-variant);
    }
    .stato {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 10px 2px 8px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-surface-container-high);
      font: var(--mat-sys-label-medium);
    }
    .stato.incassato {
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .stato mat-icon {
      font-size: 16px;
      width: 16px;
      height: 16px;
    }
    .tipi {
      display: flex;
      flex-wrap: wrap;
      width: fit-content;
      max-width: 100%;
      margin-bottom: 20px;
    }
    .tipi mat-icon {
      margin-right: 6px;
      font-size: 18px;
      width: 18px;
      height: 18px;
      vertical-align: -4px;
    }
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
    .blocco {
      margin-top: 16px;
      padding-top: 16px;
      border-top: 1px solid var(--mat-sys-outline-variant);
    }
    .blocco h3 {
      margin: 0 0 8px;
      font: var(--mat-sys-title-small);
    }
    .blocco-testa {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      justify-content: space-between;
      gap: 4px 12px;
      margin-bottom: 8px;
    }
    .blocco-testa h3 {
      margin: 0;
    }
    .residuo {
      font: var(--mat-sys-label-medium);
      font-variant-numeric: tabular-nums;
      color: var(--mat-sys-on-surface-variant);
    }
    .vuoto-blocco {
      margin: 0 0 8px;
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .riserve {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .sotto {
      display: block;
      font: var(--mat-sys-body-small);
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
      .tipi {
        flex-wrap: nowrap;
        overflow-x: auto;
        scrollbar-width: none;
      }
    }
  `,
})
export class DocumentoDialog {
  protected readonly data = inject<DatiDialogoDocumento>(MAT_DIALOG_DATA);
  protected readonly ref =
    inject<MatDialogRef<DocumentoDialog, EsitoDialogoDocumento>>(MatDialogRef);
  protected readonly euro = euro;
  protected readonly dataIt = dataIt;
  protected readonly ivato = ivato;
  protected readonly incassabile = incassabile;
  protected readonly etichette = ETICHETTE_TIPO;
  protected readonly icone = ICONE_TIPO;
  protected readonly entita = ENTITA_ALLEGATI_ATTIVA;
  protected readonly oggi = oggiIso();

  protected readonly d = this.data.documento;
  /** Tipi tra cui scegliere un documento nuovo: le riserve hanno il loro pulsante. */
  protected readonly tipi: TipoDocumento[] = this.data.puoApprovare
    ? this.data.tipo === 'reserve'
      ? ['reserve']
      : ['sal', 'invoice', 'economy_list', 'settlement']
    : [...TIPI_CAPOCANTIERE];

  protected readonly tipo = signal<TipoDocumento>(this.d?.kind ?? this.data.tipo);
  protected numero =
    this.d?.number ?? prossimoNumeroDocumento(this.data.tutti, this.data.siteId, this.data.tipo);
  protected dataDoc = this.d?.docDate ?? oggiIso();
  protected readonly importo = signal(this.d ? testoImporto(this.d.amount) : '');
  protected readonly richiesto = signal(testoImporto(this.d?.requestedAmount));
  protected readonly iva = signal<number | null>(this.d ? this.d.vatRate : 10);
  protected readonly scadenza = signal(this.d?.dueDate ?? '');
  protected readonly giorni = signal<number | null>(
    this.d?.dueDate ? giorniTra(this.d.docDate, this.d.dueDate) : null,
  );
  protected committente = this.d ? (this.d.client ?? '') : (this.data.committente ?? '');
  protected descrizione = this.d?.description ?? '';
  protected salId: string | null = this.d?.salId ?? null;
  protected readonly riserve = signal<string[]>([...(this.d?.settledReserves ?? [])]);

  protected readonly salDelCantiere = this.data.tutti
    .filter((x) => x.siteId === this.data.siteId && x.kind === 'sal')
    .sort((a, b) => b.docDate.localeCompare(a.docDate));
  /** Riserve del cantiere aperte, più quelle già chiuse da questo accordo. */
  protected readonly riserveDisponibili = this.data.tutti.filter((x) => {
    if (x.siteId !== this.data.siteId || x.kind !== 'reserve') return false;
    const a = accordoDi(x, this.data.tutti);
    return !a || a.id === this.data.id;
  });

  protected readonly valoreImporto = computed(() =>
    this.tipo() === 'reserve' ? 0 : importoDaTesto(this.importo()),
  );
  protected readonly valoreRichiesto = computed(() => importoDaTesto(this.richiesto()));
  protected readonly conIva = computed(() => incassabile(this.tipo()));
  protected readonly richiestoChiuso = computed(() =>
    this.riserve().reduce(
      (t, id) => t + (this.data.tutti.find((r) => r.id === id)?.requestedAmount ?? 0),
      0,
    ),
  );

  protected titolo(): string {
    if (!this.d) return this.data.tipo === 'reserve' ? 'Nuova riserva' : 'Nuovo documento';
    return `${ETICHETTE_TIPO[this.d.kind]} n. ${this.d.number}`;
  }

  protected chiusaDa(): DocumentoAttivo | undefined {
    return this.d?.kind === 'reserve' ? accordoDi(this.d, this.data.tutti) : undefined;
  }

  protected riconosciutoPct(): string {
    const r = this.richiestoChiuso();
    const v = this.valoreImporto();
    if (!r || v === null) return '';
    return `${Math.round((v / r) * 100)} %`;
  }

  protected cambiaTipo(t: TipoDocumento): void {
    this.tipo.set(t);
    if (!this.d) this.numero = prossimoNumeroDocumento(this.data.tutti, this.data.siteId, t);
  }

  protected cambiaGiorni(v: number | string | null): void {
    const n = v === '' || v === null ? null : Number(v);
    this.giorni.set(n);
    if (n !== null && Number.isFinite(n) && n >= 0 && this.dataDoc) {
      this.scadenza.set(piuGiorni(this.dataDoc, Math.round(n)));
    }
  }

  protected segnaRiserva(id: string, si: boolean): void {
    this.riserve.update((r) => (si ? [...r, id] : r.filter((x) => x !== id)));
  }

  protected valido(): boolean {
    if (!this.numero.trim() || !this.dataDoc) return false;
    if (this.tipo() === 'reserve') return this.valoreRichiesto() !== null;
    if (this.valoreImporto() === null) return false;
    if (this.tipo() === 'economy_list' && !this.salId) return false;
    const s = this.scadenza();
    return !s || s >= this.dataDoc;
  }

  protected salva(incassatoIl: string | null): void {
    if (!this.valido()) return;
    const t = this.tipo();
    const testo = (v: string) => (v.trim() ? v.trim() : null);
    const dati: DatiDocumento = {
      siteId: this.data.siteId,
      kind: t,
      number: this.numero.trim(),
      docDate: this.dataDoc,
      amount: t === 'reserve' ? 0 : this.valoreImporto()!,
      vatRate:
        incassabile(t) && this.iva() != null && `${this.iva()}` !== '' ? Number(this.iva()) : null,
      description: testo(this.descrizione),
      client: t === 'economy_list' ? null : testo(this.committente),
      salId: t === 'economy_list' ? this.salId : null,
      dueDate: incassabile(t) && this.scadenza() ? this.scadenza() : null,
      collectedOn: incassabile(t) ? incassatoIl : null,
      requestedAmount: t === 'reserve' ? this.valoreRichiesto() : null,
      settledReserves: t === 'settlement' ? this.riserve() : [],
    };
    this.ref.close({ azione: 'salva', dati });
  }
}
