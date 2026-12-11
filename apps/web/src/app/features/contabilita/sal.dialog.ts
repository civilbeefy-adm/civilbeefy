import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { CampoDataComponent } from '../../shared/campo-data.component';
import { euro } from '../../shared/euro';
import { AllegatiComponent } from '../allegati/allegati.component';
import { Ddt, VoceWbs } from '../materiali/materiali.service';
import {
  DatiSal,
  ETICHETTE_EVENTO,
  SalSubappalto,
  chiaveDitta,
  daRipartire,
  dataIt,
  importoDaTesto,
  importoProposto,
  oggiIso,
  prossimoNumero,
  testoImporto,
} from './contabilita.model';
import { ENTITA_ALLEGATI_SAL } from './contabilita.service';

export interface DatiDialogoSal {
  /** Assente per un SAL nuovo. */
  sal?: SalSubappalto;
  /** Id del SAL nuovo, generato prima così gli allegati si accodano con lo stesso id. */
  id: string;
  siteId: string;
  cantiere: string;
  tutti: SalSubappalto[];
  ditte: string[];
  wbs: VoceWbs[];
  ddt: Ddt[];
  /** DDT già compresi in altri SAL: non si propongono. */
  ddtAltrove: Set<string>;
  puoModificare: boolean;
  puoApprovare: boolean;
  giorniPagamento: number | null;
}

export type EsitoDialogoSal =
  { azione: 'salva'; dati: DatiSal } | { azione: 'elimina' } | { azione: 'stampa' };

interface RigaTesto {
  wbsTaskId: string | null;
  testo: string;
}

interface PosaTesto {
  description: string;
  testo: string;
}

/**
 * Scheda del SAL di un subappaltatore (voce 1.17b): ditta, numero, data, progressivo e importo proposto, ritenute,
 * ripartizione WBS con «Duplica», fornitura e posa con i DDT compresi, allegati e registro. Il lucchetto: «Confermo
 * l'importo e blocco il SAL» (chi ha `accounting:approve`); da confermato i campi sono in sola lettura finché non lo si
 * sblocca. Pagamento: «Segna pagato» / «Annulla il pagamento».
 */
@Component({
  selector: 'app-sal-dialog',
  imports: [
    AllegatiComponent,
    CampoDataComponent,
    FormsModule,
    MatAutocompleteModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
    MatSlideToggleModule,
  ],
  template: `
    <h2 mat-dialog-title>
      {{
        data.sal
          ? data.sal.companyName + ' · SAL n. ' + data.sal.number
          : 'Nuovo SAL di un subappaltatore'
      }}
    </h2>
    <mat-dialog-content>
      <div class="stato-riga">
        <span class="dove"
          ><mat-icon aria-hidden="true">location_on</mat-icon>{{ data.cantiere }}</span
        >
        @if (bloccato()) {
          <span class="stato confermato"
            ><mat-icon aria-hidden="true">lock</mat-icon>Confermato e bloccato</span
          >
          @if (data.sal?.paidOn) {
            <span class="stato pagato"
              ><mat-icon aria-hidden="true">paid</mat-icon>Pagato il
              {{ dataIt(data.sal!.paidOn) }}</span
            >
          } @else if (data.sal?.dueDate) {
            <span class="stato">Da pagare entro il {{ dataIt(data.sal!.dueDate) }}</span>
          }
        } @else if (data.sal) {
          <span class="stato bozza"
            ><mat-icon aria-hidden="true">edit_note</mat-icon>Da confermare</span
          >
        }
      </div>
      @if (bloccato() && data.puoModificare) {
        <p class="nota-lucchetto">
          <mat-icon aria-hidden="true">info</mat-icon>
          {{
            data.puoApprovare
              ? 'Per modificarlo, prima sbloccalo.'
              : 'Per modificarlo serve che Manager o Amministrazione lo sblocchino.'
          }}
        </p>
      }

      <fieldset [disabled]="sola()">
        <div class="griglia">
          <mat-form-field class="largo" subscriptSizing="dynamic">
            <mat-label>Ditta</mat-label>
            <input
              matInput
              [disabled]="sola()"
              [ngModel]="ditta()"
              (ngModelChange)="cambiaDitta($event)"
              [matAutocomplete]="ditteAuto"
              required
              maxlength="200"
              data-testid="sal-company"
            />
            <mat-autocomplete
              #ditteAuto="matAutocomplete"
              (optionSelected)="cambiaDitta($event.option.value)"
            >
              @for (d of ditteFiltrate(); track d) {
                <mat-option [value]="d">{{ d }}</mat-option>
              }
            </mat-autocomplete>
            <mat-hint>Dall'elenco Subappalto e cottimo, oppure scritta a mano</mat-hint>
          </mat-form-field>
          <mat-form-field>
            <mat-label>Numero del SAL</mat-label>
            <input
              matInput
              [disabled]="sola()"
              type="number"
              min="1"
              step="1"
              [ngModel]="numero()"
              (ngModelChange)="cambiaNumero($event)"
              required
              data-testid="sal-number"
            />
          </mat-form-field>
          <app-campo-data
            etichetta="Data del SAL"
            [(valore)]="dataSal"
            [obbligatorio]="true"
            [disabilitato]="sola()"
            testid="sal-date"
          />

          <mat-form-field subscriptSizing="dynamic">
            <mat-label>Progressivo a tutto il SAL (€)</mat-label>
            <input
              matInput
              [disabled]="sola()"
              inputmode="decimal"
              [ngModel]="progressivo()"
              (ngModelChange)="cambiaProgressivo($event)"
              data-testid="sal-progressive"
            />
            @if (progressivo().trim() && importoDaTesto(progressivo()) === null) {
              <mat-error>Numero o operazione non validi</mat-error>
            } @else {
              <mat-hint>{{ suggerimentoProgressivo() }}</mat-hint>
            }
          </mat-form-field>
          <mat-form-field subscriptSizing="dynamic">
            <mat-label>Importo di questo SAL (€)</mat-label>
            <input
              matInput
              [disabled]="sola()"
              inputmode="decimal"
              [ngModel]="importo()"
              (ngModelChange)="cambiaImporto($event)"
              required
              data-testid="sal-amount"
            />
            @if (importo().trim() && valoreImporto() === null) {
              <mat-error>Numero o operazione non validi</mat-error>
            } @else if (proposto() !== null && proposto() !== valoreImporto()) {
              <mat-hint
                >Proposto {{ euro(proposto()!) }}: progressivo meno il SAL precedente</mat-hint
              >
            } @else {
              <mat-hint>Anche un'operazione, es. 12500+3200</mat-hint>
            }
          </mat-form-field>
          <mat-form-field subscriptSizing="dynamic">
            <mat-label>Ritenute (€)</mat-label>
            <input
              matInput
              [disabled]="sola()"
              inputmode="decimal"
              [ngModel]="ritenute()"
              (ngModelChange)="ritenute.set($event)"
              data-testid="sal-retention"
            />
            @if (valoreImporto() !== null && valoreRitenute() !== null) {
              <mat-hint
                >Netto da pagare {{ euro(valoreImporto()! - (valoreRitenute() ?? 0)) }}</mat-hint
              >
            }
          </mat-form-field>
          <mat-form-field class="pieno">
            <mat-label>Descrizione dei lavori</mat-label>
            <textarea
              matInput
              [disabled]="sola()"
              rows="2"
              [(ngModel)]="descrizione"
              maxlength="2000"
            ></textarea>
          </mat-form-field>
        </div>

        <section class="blocco" aria-labelledby="wbs-titolo">
          <div class="blocco-testa">
            <h3 id="wbs-titolo">Ripartizione sulle attività (WBS)</h3>
            @if (valoreImporto() !== null && righe().length) {
              <span class="residuo" [class.storto]="residuo() !== 0">
                {{
                  residuo() === 0
                    ? 'Tutto ripartito'
                    : residuo() > 0
                      ? 'Da ripartire ' + euro(residuo())
                      : 'Ripartito in più ' + euro(-residuo())
                }}
              </span>
            }
          </div>
          @if (!data.wbs.length) {
            <p class="vuoto-blocco">
              Il cantiere non ha ancora attività nel Gantt: la ripartizione è facoltativa.
            </p>
          } @else {
            @for (r of righe(); track $index; let i = $index) {
              <div class="riga-wbs">
                <mat-form-field subscriptSizing="dynamic">
                  <mat-label>Attività</mat-label>
                  <mat-select
                    [ngModel]="r.wbsTaskId"
                    (ngModelChange)="aggiornaRiga(i, { wbsTaskId: $event })"
                    [disabled]="sola()"
                  >
                    @for (v of data.wbs; track v.id) {
                      <mat-option [value]="v.id">{{ v.code }} {{ v.name }}</mat-option>
                    }
                  </mat-select>
                </mat-form-field>
                <mat-form-field subscriptSizing="dynamic" class="corto">
                  <mat-label>Importo (€)</mat-label>
                  <input
                    matInput
                    [disabled]="sola()"
                    inputmode="decimal"
                    [ngModel]="r.testo"
                    (ngModelChange)="aggiornaRiga(i, { testo: $event })"
                  />
                </mat-form-field>
                <button
                  mat-icon-button
                  type="button"
                  (click)="togliRiga(i)"
                  [attr.aria-label]="'Togli la riga ' + (i + 1)"
                >
                  <mat-icon>close</mat-icon>
                </button>
              </div>
            }
            @if (!sola()) {
              <div class="azioni-blocco">
                <button mat-button type="button" (click)="aggiungiRiga()">
                  <mat-icon>add</mat-icon>Aggiungi un'attività
                </button>
                @if (righe().length && residuo() > 0) {
                  <button mat-button type="button" (click)="duplica()" data-testid="sal-duplicate">
                    <mat-icon>content_copy</mat-icon>Duplica con {{ euro(residuo()) }}
                  </button>
                }
              </div>
            }
          }
        </section>

        <section class="blocco" aria-labelledby="posa-titolo">
          <div class="blocco-testa">
            <h3 id="posa-titolo">Fornitura e posa</h3>
            <mat-slide-toggle [(ngModel)]="fornitura" [disabled]="sola()" data-testid="sal-supply">
              {{ fornitura ? 'Sì' : 'No' }}
            </mat-slide-toggle>
          </div>
          @if (fornitura) {
            <p class="vuoto-blocco">
              I DDT compresi qui non contano più nei materiali del cantiere: il loro costo è nel
              SAL.
            </p>
            <mat-form-field class="pieno" subscriptSizing="dynamic">
              <mat-label>DDT compresi nel SAL</mat-label>
              <mat-select
                multiple
                [(ngModel)]="ddtScelti"
                [disabled]="sola()"
                data-testid="sal-notes"
              >
                @for (d of ddtDisponibili; track d.id) {
                  <mat-option [value]="d.id">{{ etichettaDdt(d) }}</mat-option>
                } @empty {
                  <mat-option disabled>Nessun DDT confermato libero su questo cantiere</mat-option>
                }
              </mat-select>
            </mat-form-field>
            @for (p of posa(); track $index; let i = $index) {
              <div class="riga-wbs">
                <mat-form-field subscriptSizing="dynamic">
                  <mat-label>Voce di posa</mat-label>
                  <input
                    matInput
                    [disabled]="sola()"
                    [ngModel]="p.description"
                    (ngModelChange)="aggiornaPosa(i, { description: $event })"
                  />
                </mat-form-field>
                <mat-form-field subscriptSizing="dynamic" class="corto">
                  <mat-label>Importo (€)</mat-label>
                  <input
                    matInput
                    [disabled]="sola()"
                    inputmode="decimal"
                    [ngModel]="p.testo"
                    (ngModelChange)="aggiornaPosa(i, { testo: $event })"
                  />
                </mat-form-field>
                <button
                  mat-icon-button
                  type="button"
                  (click)="togliPosa(i)"
                  [attr.aria-label]="'Togli la voce di posa ' + (i + 1)"
                >
                  <mat-icon>close</mat-icon>
                </button>
              </div>
            }
            @if (!sola()) {
              <div class="azioni-blocco">
                <button mat-button type="button" (click)="aggiungiPosa()">
                  <mat-icon>add</mat-icon>Aggiungi una voce di posa
                </button>
                <button
                  mat-button
                  type="button"
                  (click)="ricalcola()"
                  data-testid="sal-recalculate"
                >
                  <mat-icon>calculate</mat-icon>Ricalcola: {{ euro(totaleFornitura()) }}
                </button>
              </div>
            }
          }
        </section>
      </fieldset>

      <section class="blocco" aria-labelledby="allegati-titolo">
        <h3 id="allegati-titolo">Registro di contabilità, stato di avanzamento, fatture</h3>
        <app-attachments [entityType]="entita" [entityId]="data.id" />
      </section>

      @if (data.sal?.log?.length) {
        <section class="blocco" aria-labelledby="registro-titolo">
          <h3 id="registro-titolo">Registro</h3>
          <ol class="registro">
            @for (e of data.sal!.log; track $index) {
              <li>
                <span>{{ eventi[e.action] }}</span>
                <span class="chi">{{ e.byName ?? 'utente' }} · {{ quando(e.at) }}</span>
              </li>
            }
          </ol>
        </section>
      }
    </mat-dialog-content>
    <mat-dialog-actions>
      @if (data.sal && !bloccato() && data.puoModificare) {
        <button mat-button class="elimina" (click)="ref.close({ azione: 'elimina' })">
          <mat-icon>delete</mat-icon>Elimina
        </button>
      }
      @if (data.sal) {
        <button mat-button (click)="ref.close({ azione: 'stampa' })">
          <mat-icon>print</mat-icon>Scarica la stampa
        </button>
      }
      <span class="spacer"></span>
      @if (bloccato()) {
        @if (data.puoApprovare) {
          <button mat-button (click)="sblocca()" data-testid="sal-unlock">
            <mat-icon>lock_open</mat-icon>Sblocca
          </button>
          @if (data.sal?.paidOn) {
            <button mat-stroked-button (click)="pagato(null)">Annulla il pagamento</button>
          } @else {
            <button mat-flat-button (click)="pagato(oggi)" data-testid="sal-paid">
              <mat-icon>paid</mat-icon>Segna pagato oggi
            </button>
          }
        } @else {
          <button mat-button mat-dialog-close>Chiudi</button>
        }
      } @else if (data.puoModificare) {
        <button mat-button mat-dialog-close>Annulla</button>
        @if (data.puoApprovare) {
          <button
            mat-stroked-button
            [disabled]="!valido()"
            (click)="salva('draft')"
            data-testid="sal-save"
          >
            Salva da confermare
          </button>
          <button
            mat-flat-button
            [disabled]="!valido()"
            (click)="salva('confirmed')"
            data-testid="sal-confirm"
          >
            <mat-icon>lock</mat-icon>Confermo l'importo e blocco il SAL
          </button>
        } @else {
          <button
            mat-flat-button
            [disabled]="!valido()"
            (click)="salva('draft')"
            data-testid="sal-save"
          >
            Salva da confermare
          </button>
        }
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
    .stato mat-icon {
      font-size: 16px;
      width: 16px;
      height: 16px;
    }
    .stato.confermato {
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
    }
    .stato.pagato {
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .stato.bozza {
      background: var(--mat-sys-tertiary);
      color: var(--mat-sys-on-tertiary);
    }
    .nota-lucchetto {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 0 0 16px;
      padding: 10px 14px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface-container);
      color: var(--mat-sys-on-surface-variant);
    }
    .griglia {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      column-gap: 16px;
      row-gap: 12px;
      align-items: start;
    }
    .largo {
      grid-column: span 3;
    }
    .pieno {
      grid-column: 1 / -1;
      width: 100%;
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
      align-items: center;
      justify-content: space-between;
      gap: 12px;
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
    .residuo.storto {
      color: var(--mat-sys-error);
    }
    .vuoto-blocco {
      margin: 0 0 8px;
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .riga-wbs {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 170px 40px;
      gap: 8px;
      align-items: center;
      margin-bottom: 8px;
    }
    .azioni-blocco {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .registro {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .registro li {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      padding: 6px 0;
      font: var(--mat-sys-body-medium);
    }
    .chi {
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-small);
    }
    .spacer {
      flex: 1;
    }
    .elimina {
      color: var(--mat-sys-error);
    }
    @media (max-width: 699px) {
      .griglia {
        grid-template-columns: 1fr;
      }
      .largo {
        grid-column: auto;
      }
      .riga-wbs {
        grid-template-columns: minmax(0, 1fr) 120px 40px;
      }
    }
  `,
})
export class SalDialog {
  protected readonly data = inject<DatiDialogoSal>(MAT_DIALOG_DATA);
  protected readonly ref = inject<MatDialogRef<SalDialog, EsitoDialogoSal>>(MatDialogRef);
  protected readonly euro = euro;
  protected readonly dataIt = dataIt;
  protected readonly importoDaTesto = importoDaTesto;
  protected readonly eventi = ETICHETTE_EVENTO;
  protected readonly entita = ENTITA_ALLEGATI_SAL;
  protected readonly oggi = oggiIso();

  private readonly s = this.data.sal;
  protected readonly bloccato = signal(this.s?.status === 'confirmed');
  protected readonly sola = computed(() => this.bloccato() || !this.data.puoModificare);

  protected readonly ditta = signal(this.s?.companyName ?? '');
  protected readonly numero = signal(this.s?.number ?? 1);
  protected dataSal = this.s?.salDate ?? oggiIso();
  protected readonly progressivo = signal(testoImporto(this.s?.progressiveAmount));
  protected readonly importo = signal(this.s ? testoImporto(this.s.amount) : '');
  protected readonly ritenute = signal(this.s ? testoImporto(this.s.retention) : '');
  protected descrizione = this.s?.description ?? '';
  protected fornitura = this.s?.supplyAndInstall ?? false;
  protected ddtScelti: string[] = (this.s?.deliveryNotes ?? [])
    .filter((d) => d.deliveryNoteId)
    .map((d) => d.deliveryNoteId!);
  protected readonly righe = signal<RigaTesto[]>(
    (this.s?.splits ?? []).map((r) => ({ wbsTaskId: r.wbsTaskId, testo: testoImporto(r.amount) })),
  );
  protected readonly posa = signal<PosaTesto[]>(
    (this.s?.deliveryNotes ?? [])
      .filter((d) => !d.deliveryNoteId)
      .map((d) => ({ description: d.description ?? '', testo: testoImporto(d.amount) })),
  );
  /** L'importo segue il progressivo finché non lo si scrive a mano. */
  private importoAMano = !!this.s;

  protected readonly valoreImporto = computed(() => importoDaTesto(this.importo()));
  protected readonly valoreRitenute = computed(() =>
    this.ritenute().trim() ? importoDaTesto(this.ritenute()) : 0,
  );
  protected readonly proposto = computed(() => {
    const p = importoDaTesto(this.progressivo());
    if (p === null) return null;
    return importoProposto(
      this.data.tutti,
      {
        id: this.data.id,
        siteId: this.data.siteId,
        companyName: this.ditta(),
        number: this.numero(),
      },
      p,
    );
  });
  protected readonly residuo = computed(() =>
    daRipartire(
      this.valoreImporto() ?? 0,
      this.righe().map((r) => ({ amount: importoDaTesto(r.testo) })),
    ),
  );
  protected readonly ditteFiltrate = computed(() => {
    const q = chiaveDitta(this.ditta());
    return this.data.ditte.filter((d) => !q || chiaveDitta(d).includes(q)).slice(0, 20);
  });
  /** DDT confermati del cantiere non compresi in altri SAL (più quelli già scelti qui). */
  protected readonly ddtDisponibili = this.data.ddt.filter(
    (d) => !this.data.ddtAltrove.has(d.id) || this.ddtScelti.includes(d.id),
  );

  protected suggerimentoProgressivo(): string {
    const prima = this.data.tutti
      .filter(
        (x) =>
          x.id !== this.data.id &&
          x.siteId === this.data.siteId &&
          chiaveDitta(x.companyName) === chiaveDitta(this.ditta()) &&
          x.number < this.numero(),
      )
      .sort((a, b) => b.number - a.number)[0];
    return prima
      ? `SAL n. ${prima.number}: progressivo ${euro(prima.progressiveAmount ?? 0)}`
      : 'Primo SAL di questa ditta sul cantiere';
  }

  protected cambiaDitta(v: string): void {
    this.ditta.set(v ?? '');
    if (!this.s) {
      this.numero.set(prossimoNumero(this.data.tutti, this.data.siteId, v ?? ''));
    }
    this.proponi();
  }

  protected cambiaNumero(v: number): void {
    this.numero.set(Number(v) || 1);
    this.proponi();
  }

  protected cambiaProgressivo(v: string): void {
    this.progressivo.set(v);
    this.proponi();
  }

  protected cambiaImporto(v: string): void {
    this.importo.set(v);
    this.importoAMano = true;
  }

  private proponi(): void {
    const p = this.proposto();
    if (!this.importoAMano && p !== null) this.importo.set(testoImporto(p));
  }

  protected aggiornaRiga(i: number, campi: Partial<RigaTesto>): void {
    this.righe.set(this.righe().map((r, j) => (j === i ? { ...r, ...campi } : r)));
  }

  protected aggiungiRiga(): void {
    const resto = this.righe().length ? this.residuo() : (this.valoreImporto() ?? 0);
    this.righe.set([
      ...this.righe(),
      { wbsTaskId: null, testo: resto > 0 ? testoImporto(resto) : '' },
    ]);
  }

  /** «Duplica»: una riga con la stessa attività dell'ultima e la differenza ancora da ripartire. */
  protected duplica(): void {
    const ultima = this.righe().at(-1);
    this.righe.set([
      ...this.righe(),
      { wbsTaskId: ultima?.wbsTaskId ?? null, testo: testoImporto(this.residuo()) },
    ]);
  }

  protected togliRiga(i: number): void {
    this.righe.set(this.righe().filter((_, j) => j !== i));
  }

  protected aggiornaPosa(i: number, campi: Partial<PosaTesto>): void {
    this.posa.set(this.posa().map((r, j) => (j === i ? { ...r, ...campi } : r)));
  }

  protected aggiungiPosa(): void {
    this.posa.set([...this.posa(), { description: '', testo: '' }]);
  }

  protected togliPosa(i: number): void {
    this.posa.set(this.posa().filter((_, j) => j !== i));
  }

  protected totaleFornitura(): number {
    const ddt = this.data.ddt
      .filter((d) => this.ddtScelti.includes(d.id))
      .reduce((t, d) => t + valoreDdt(d), 0);
    const posa = this.posa().reduce((t, p) => t + (importoDaTesto(p.testo) ?? 0), 0);
    return Math.round((ddt + posa) * 100) / 100;
  }

  /** «Ricalcola»: l'importo del SAL diventa la somma dei DDT compresi e delle voci di posa. */
  protected ricalcola(): void {
    this.importo.set(testoImporto(this.totaleFornitura()));
    this.importoAMano = true;
  }

  protected etichettaDdt(d: Ddt): string {
    const parti = [
      d.number ? `n. ${d.number}` : 'senza numero',
      d.supplierName,
      dataIt(d.noteDate),
    ];
    const v = valoreDdt(d);
    return parti.filter(Boolean).join(' · ') + (v ? ` · ${euro(v)}` : '');
  }

  protected quando(iso: string): string {
    return new Date(iso).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' });
  }

  protected valido(): boolean {
    const righeOk = this.righe().every((r) => r.wbsTaskId && importoDaTesto(r.testo) !== null);
    const posaOk =
      !this.fornitura ||
      this.posa().every((p) => p.description.trim() && importoDaTesto(p.testo) !== null);
    const progressivoOk =
      !this.progressivo().trim() || (importoDaTesto(this.progressivo()) ?? -1) >= 0;
    return (
      !!this.ditta().trim() &&
      this.numero() >= 1 &&
      !!this.dataSal &&
      this.valoreImporto() !== null &&
      this.valoreRitenute() !== null &&
      (this.valoreRitenute() ?? 0) >= 0 &&
      progressivoOk &&
      righeOk &&
      posaOk
    );
  }

  private dati(status: 'draft' | 'confirmed', paidOn: string | null): DatiSal {
    return {
      siteId: this.data.siteId,
      companyName: this.ditta().trim(),
      number: this.numero(),
      salDate: this.dataSal,
      progressiveAmount: this.progressivo().trim() ? importoDaTesto(this.progressivo()) : null,
      amount: this.valoreImporto() ?? 0,
      retention: this.valoreRitenute() ?? 0,
      description: this.descrizione.trim() || null,
      supplyAndInstall: this.fornitura,
      status,
      paidOn,
      splits: this.righe().map((r) => ({
        wbsTaskId: r.wbsTaskId!,
        amount: importoDaTesto(r.testo)!,
      })),
      deliveryNotes: this.fornitura
        ? [
            ...this.ddtScelti.map((id) => ({
              deliveryNoteId: id,
              description: null,
              amount: null,
            })),
            ...this.posa().map((p) => ({
              deliveryNoteId: null,
              description: p.description.trim(),
              amount: importoDaTesto(p.testo),
            })),
          ]
        : [],
    };
  }

  protected salva(status: 'draft' | 'confirmed'): void {
    if (!this.valido()) return;
    this.ref.close({ azione: 'salva', dati: this.dati(status, null) });
  }

  /** Sblocca: torna «da confermare» (senza pagamento), con gli stessi dati. */
  protected sblocca(): void {
    this.ref.close({ azione: 'salva', dati: this.dati('draft', null) });
  }

  protected pagato(il: string | null): void {
    this.ref.close({ azione: 'salva', dati: this.dati('confirmed', il) });
  }
}

/** Valore di un DDT dalle sue righe (quantità × prezzo della bolla, dove c'è). */
export function valoreDdt(d: Ddt): number {
  return (d.lines ?? []).reduce((t, r) => t + (r.quantity ?? 0) * (r.unitPrice ?? 0), 0);
}
