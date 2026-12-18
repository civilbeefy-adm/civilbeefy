import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { CampoDataComponent } from '../../shared/campo-data.component';
import { euro } from '../../shared/euro';
import { uuidv7 } from '../../shared/uuid';
import { AllegatiComponent } from '../allegati/allegati.component';
import {
  DatiFattura,
  FatturaManutenzione,
  RigaModulo,
  SegnalazioneAperta,
  TIPI_INTERVENTO,
  applicaLettura,
  problemaModulo,
  totale,
} from './fatture.model';
import { FattureManutenzioneService } from './fatture.service';
import { MASSIMO_BYTE_DOCUMENTO } from './fornitori.service';

export interface MezzoScelta {
  id: string;
  name: string;
  serial: string | null;
  /** Di proprietà o a noleggio (decisione 11): si sceglie qualunque mezzo del parco. */
  origin: string;
}

export interface DatiDialogoFattura {
  fattura: FatturaManutenzione | null;
  mezzi: readonly MezzoScelta[];
  segnalazioni: readonly SegnalazioneAperta[];
  modifica: boolean;
}

export type EsitoDialogoFattura =
  { azione: 'salva'; id: string; dati: DatiFattura; file: File | null } | { azione: 'elimina' };

/**
 * Fattura di manutenzione (voce 1.16e): «Leggi con IA» compila fornitore, numero, data e una riga per mezzo; la
 * persona controlla, sceglie i mezzi che l'IA non ha trovato e salva. Una riga può chiudere la segnalazione aperta
 * del mezzo (decisione 12) e aggiornare la sua prossima manutenzione. La fattura letta resta allegata.
 */
@Component({
  selector: 'app-fattura-dialog',
  imports: [
    AllegatiComponent,
    CampoDataComponent,
    FormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressBarModule,
    MatSelectModule,
  ],
  template: `
    <h2 mat-dialog-title>{{ titolo }}</h2>
    <mat-dialog-content>
      @if (data.modifica) {
        <section class="auto" aria-labelledby="ia-titolo">
          <mat-icon aria-hidden="true">auto_awesome</mat-icon>
          <div class="auto-testo">
            <h3 id="ia-titolo">Leggi la fattura con l'IA</h3>
            <p>
              PDF, foto o fattura elettronica XML: compila fornitore, data e una riga per mezzo. Poi
              controlli e salvi tu; il file resta allegato alla fattura.
            </p>
            @if (lettura()) {
              <div class="stato" role="status">
                <mat-progress-bar mode="indeterminate" />
                <span>L'IA sta leggendo «{{ file()?.name }}»…</span>
              </div>
            }
            @if (esitoLettura(); as e) {
              <p class="esito" role="status">
                <mat-icon aria-hidden="true">check_circle</mat-icon>{{ e }}
              </p>
            }
            @if (erroreLettura(); as e) {
              <p class="errore" role="alert">
                <mat-icon aria-hidden="true">error_outline</mat-icon>{{ e }}
              </p>
            }
          </div>
          <input
            #documento
            hidden
            type="file"
            accept="image/*,application/pdf,.xml,text/xml,application/xml"
            (change)="scegli($event)"
          />
          <button
            mat-flat-button
            type="button"
            class="auto-azione"
            (click)="documento.click()"
            [disabled]="lettura()"
            data-testid="fattura-leggi"
          >
            <mat-icon>upload_file</mat-icon>{{ file() ? "Leggi un'altra" : 'Scegli la fattura' }}
          </button>
        </section>
      }

      <form id="fattura" (ngSubmit)="salva()">
        <fieldset [disabled]="!data.modifica">
          <div class="testa">
            <mat-form-field class="fornitore">
              <mat-label>Fornitore o officina</mat-label>
              <input
                matInput
                name="supplierName"
                required
                maxlength="200"
                [(ngModel)]="supplierName"
                cdkFocusInitial
              />
            </mat-form-field>
            <mat-form-field>
              <mat-label>Numero</mat-label>
              <input matInput name="invoiceNumber" maxlength="60" [(ngModel)]="invoiceNumber" />
            </mat-form-field>
            <app-campo-data
              etichetta="Data della fattura"
              [obbligatorio]="true"
              [disabilitato]="!data.modifica"
              [(valore)]="invoiceDate"
            />
          </div>

          <div class="righe-testa">
            <h3>Mezzi e interventi</h3>
            <span class="totale"
              >Totale imponibile <strong class="num">{{ euro(totaleRighe()) }}</strong></span
            >
          </div>
          <ol class="righe">
            @for (r of righe(); track r.id; let i = $index) {
              <li>
                <span class="n" aria-hidden="true">{{ i + 1 }}</span>
                <div class="campi-riga">
                  @if (!r.equipmentId && r.mezzoLetto) {
                    <p class="da-abbinare">
                      <mat-icon aria-hidden="true">link_off</mat-icon>
                      <span
                        >In fattura c'è «{{ r.mezzoLetto }}»: non l'abbiamo trovato nel parco,
                        scegli tu il mezzo.</span
                      >
                    </p>
                  }
                  <mat-form-field class="mezzo">
                    <mat-label>Mezzo</mat-label>
                    <mat-select
                      [name]="'mezzo-' + r.id"
                      [(ngModel)]="r.equipmentId"
                      (selectionChange)="r.reportId = null; aggiorna()"
                      [disabled]="!data.modifica"
                    >
                      @for (m of data.mezzi; track m.id) {
                        <mat-option [value]="m.id"
                          >{{ m.name }}{{ m.serial ? ' · ' + m.serial : ''
                          }}{{ m.origin === 'rented' ? ' (noleggio)' : '' }}</mat-option
                        >
                      }
                    </mat-select>
                  </mat-form-field>
                  <mat-form-field>
                    <mat-label>Tipo</mat-label>
                    <mat-select
                      [name]="'tipo-' + r.id"
                      [(ngModel)]="r.kind"
                      [disabled]="!data.modifica"
                    >
                      @for (t of tipi; track t.valore) {
                        <mat-option [value]="t.valore">{{ t.etichetta }}</mat-option>
                      }
                    </mat-select>
                  </mat-form-field>
                  <mat-form-field class="importo">
                    <mat-label>Imponibile</mat-label>
                    <input
                      matInput
                      type="number"
                      min="0"
                      step="0.01"
                      [name]="'importo-' + r.id"
                      [(ngModel)]="r.taxableAmount"
                      (ngModelChange)="aggiorna()"
                    />
                    <span matTextSuffix>€</span>
                  </mat-form-field>
                  <mat-form-field class="descrizione">
                    <mat-label>Cosa è stato fatto</mat-label>
                    <input
                      matInput
                      maxlength="1000"
                      [name]="'descrizione-' + r.id"
                      [(ngModel)]="r.description"
                    />
                  </mat-form-field>
                  <app-campo-data
                    etichetta="Prossima manutenzione"
                    [disabilitato]="!data.modifica"
                    [valore]="r.nextMaintenanceDue ?? ''"
                    (valoreChange)="r.nextMaintenanceDue = $event || null"
                  />
                  @if (apertePer(r.equipmentId).length > 0 || r.reportId) {
                    <mat-form-field class="segnalazione">
                      <mat-label>Chiude la segnalazione</mat-label>
                      <mat-select
                        [name]="'segnalazione-' + r.id"
                        [(ngModel)]="r.reportId"
                        [disabled]="!data.modifica"
                      >
                        <mat-option [value]="null">Nessuna</mat-option>
                        @for (s of apertePer(r.equipmentId); track s.id) {
                          <mat-option [value]="s.id">{{ s.description }}</mat-option>
                        }
                      </mat-select>
                      <mat-hint>Al salvataggio si chiude con questo costo</mat-hint>
                    </mat-form-field>
                  }
                </div>
                @if (data.modifica && righe().length > 1) {
                  <button
                    mat-icon-button
                    type="button"
                    class="togli"
                    [attr.aria-label]="'Togli la riga ' + (i + 1)"
                    (click)="togli(r)"
                  >
                    <mat-icon>delete_outline</mat-icon>
                  </button>
                }
              </li>
            }
          </ol>
          @if (data.modifica) {
            <button mat-stroked-button type="button" (click)="aggiungi()">
              <mat-icon>add</mat-icon>Aggiungi un mezzo
            </button>
          }

          <mat-form-field class="note">
            <mat-label>Note</mat-label>
            <textarea
              matInput
              name="notes"
              rows="2"
              maxlength="2000"
              [(ngModel)]="notes"
            ></textarea>
          </mat-form-field>
        </fieldset>
      </form>

      <section class="documenti" aria-label="File della fattura">
        @if (data.fattura) {
          <app-attachments
            entityType="equipment_maintenance_invoices"
            titolo="File della fattura"
            [entityId]="id"
            [soloLettura]="!data.modifica"
          />
        } @else if (file(); as f) {
          <p class="sotto">
            <mat-icon aria-hidden="true">attach_file</mat-icon>
            @if (allegabile(f)) {
              «{{ f.name }}» sarà allegata alla fattura.
            } @else {
              La fattura elettronica XML non si allega: i suoi dati restano qui.
            }
          </p>
        }
      </section>

      @if (errore(); as e) {
        <p class="errore" role="alert">
          <mat-icon aria-hidden="true">error_outline</mat-icon>{{ e }}
        </p>
      }
    </mat-dialog-content>
    <mat-dialog-actions>
      @if (data.modifica && data.fattura) {
        <button mat-button type="button" class="elimina" (click)="elimina()">
          <mat-icon>delete_outline</mat-icon>Elimina
        </button>
      }
      <span class="spazio"></span>
      @if (data.modifica) {
        <button mat-button type="button" mat-dialog-close>Annulla</button>
        <button mat-flat-button type="submit" form="fattura" [disabled]="lettura()">Salva</button>
      } @else {
        <button mat-flat-button type="button" mat-dialog-close>Chiudi</button>
      }
    </mat-dialog-actions>
  `,
  styles: `
    fieldset {
      border: 0;
      margin: 0;
      padding: 0;
      min-width: 0;
    }
    .auto {
      display: grid;
      grid-template-columns: auto 1fr auto;
      gap: 12px;
      align-items: start;
      margin-bottom: 16px;
      padding: 16px;
      border-radius: var(--mat-sys-corner-large);
      border: 1px solid var(--mat-sys-outline-variant);
      background: var(--mat-sys-surface-container);
    }
    .auto > mat-icon {
      color: var(--mat-sys-primary);
    }
    .auto h3 {
      margin: 0 0 2px;
      font: var(--mat-sys-title-small);
    }
    .auto p {
      margin: 0;
      font: var(--mat-sys-body-medium);
      color: var(--mat-sys-on-surface-variant);
      max-width: 62ch;
    }
    .stato {
      display: flex;
      flex-direction: column;
      gap: 6px;
      margin-top: 10px;
      font: var(--mat-sys-body-medium);
    }
    .esito,
    .errore {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 10px 0 0;
      font: var(--mat-sys-body-medium);
    }
    .auto .esito {
      color: var(--mat-sys-on-surface);
    }
    .esito mat-icon {
      color: var(--mat-sys-primary);
    }
    .errore,
    .auto .errore {
      color: var(--mat-sys-error);
    }
    .testa {
      display: grid;
      grid-template-columns: 2fr 1fr 1fr;
      gap: 4px 12px;
    }
    .righe-testa {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 12px;
      margin: 8px 0 4px;
    }
    .righe-testa h3 {
      margin: 0;
      font: var(--mat-sys-title-small);
    }
    .totale {
      font: var(--mat-sys-body-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .totale strong {
      color: var(--mat-sys-on-surface);
      font: var(--mat-sys-title-medium);
    }
    .num {
      font-variant-numeric: tabular-nums;
    }
    .righe {
      list-style: none;
      margin: 0 0 12px;
      padding: 0;
    }
    .righe li {
      display: grid;
      grid-template-columns: 28px 1fr auto;
      gap: 8px;
      align-items: start;
      padding: 12px 0 4px;
      border-top: 1px solid var(--mat-sys-outline-variant);
    }
    .n {
      display: grid;
      place-items: center;
      width: 24px;
      height: 24px;
      margin-top: 16px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
      font: var(--mat-sys-label-medium);
    }
    .campi-riga {
      display: grid;
      grid-template-columns: 1.6fr 1fr 1.25fr;
      gap: 4px 12px;
      min-width: 0;
    }
    .descrizione {
      grid-column: span 2;
    }
    .segnalazione {
      grid-column: span 2;
    }
    .da-abbinare {
      grid-column: 1 / -1;
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 0 0 12px;
      padding: 8px 12px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
      font: var(--mat-sys-body-medium);
    }
    .togli {
      margin-top: 8px;
    }
    .note {
      width: 100%;
      margin-top: 8px;
    }
    .documenti .sotto {
      display: flex;
      align-items: center;
      gap: 8px;
      font: var(--mat-sys-body-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    mat-dialog-actions {
      display: flex;
    }
    .spazio {
      flex: 1;
    }
    .elimina {
      color: var(--mat-sys-error);
    }
    @media (max-width: 720px) {
      .auto {
        grid-template-columns: auto 1fr;
      }
      .auto-azione {
        grid-column: 1 / -1;
      }
      .testa,
      .campi-riga {
        grid-template-columns: 1fr;
      }
      .descrizione,
      .segnalazione {
        grid-column: auto;
      }
    }
  `,
})
export class FatturaDialog {
  protected readonly data = inject<DatiDialogoFattura>(MAT_DIALOG_DATA);
  private readonly ref = inject(MatDialogRef<FatturaDialog, EsitoDialogoFattura>);
  private readonly service = inject(FattureManutenzioneService);
  protected readonly euro = euro;
  protected readonly tipi = TIPI_INTERVENTO;
  protected readonly titolo = this.data.fattura
    ? `Fattura ${this.data.fattura.invoiceNumber ?? ''} · ${this.data.fattura.supplierName}`
    : 'Nuova fattura di manutenzione';

  protected readonly id = this.data.fattura?.id ?? uuidv7();
  protected supplierName = this.data.fattura?.supplierName ?? '';
  protected invoiceNumber = this.data.fattura?.invoiceNumber ?? '';
  protected invoiceDate = this.data.fattura?.invoiceDate ?? '';
  protected notes = this.data.fattura?.notes ?? '';
  protected readonly righe = signal<RigaModulo[]>(
    this.data.fattura
      ? this.data.fattura.lines.map((r) => ({ ...r, mezzoLetto: null }))
      : [this.rigaVuota()],
  );
  private readonly versione = signal(0);
  protected readonly totaleRighe = computed(() => {
    this.versione();
    return totale(this.righe());
  });

  protected readonly file = signal<File | null>(null);
  protected readonly lettura = signal(false);
  protected readonly esitoLettura = signal<string | null>(null);
  protected readonly erroreLettura = signal<string | null>(null);
  protected readonly errore = signal<string | null>(null);

  private rigaVuota(): RigaModulo {
    return {
      id: uuidv7(),
      equipmentId: null,
      mezzoLetto: null,
      kind: 'ordinary',
      description: '',
      taxableAmount: null,
      reportId: null,
      nextMaintenanceDue: null,
    };
  }

  /** Segnalazioni aperte del mezzo della riga (più quella già collegata, se è stata chiusa nel frattempo). */
  protected apertePer(equipmentId: string | null): readonly SegnalazioneAperta[] {
    return equipmentId ? this.data.segnalazioni.filter((s) => s.equipmentId === equipmentId) : [];
  }

  /** Gli allegati ammettono foto e PDF: la fattura elettronica XML no. */
  protected allegabile(f: File | null): f is File {
    return !!f && !/xml$/i.test(f.type) && !/\.xml$/i.test(f.name);
  }

  protected aggiorna(): void {
    this.versione.update((v) => v + 1);
  }

  protected aggiungi(): void {
    this.righe.update((r) => [...r, this.rigaVuota()]);
  }

  protected togli(riga: RigaModulo): void {
    this.righe.update((r) => r.filter((x) => x !== riga));
  }

  protected scegli(evento: Event): void {
    const input = evento.target as HTMLInputElement;
    const f = input.files?.[0];
    input.value = '';
    if (!f) return;
    if (f.size > MASSIMO_BYTE_DOCUMENTO) {
      this.erroreLettura.set(
        'Il file supera i 10 MB: scegli un file più piccolo o scatta una foto.',
      );
      return;
    }
    this.file.set(f);
    void this.leggi(f);
  }

  private async leggi(f: File): Promise<void> {
    this.lettura.set(true);
    this.erroreLettura.set(null);
    this.esitoLettura.set(null);
    try {
      const letto = await this.service.leggi(f);
      const esito = applicaLettura(
        {
          supplierName: this.supplierName,
          invoiceNumber: this.invoiceNumber,
          invoiceDate: this.invoiceDate,
          righe: this.righe(),
        },
        letto,
        uuidv7,
      );
      this.supplierName = esito.supplierName;
      this.invoiceNumber = esito.invoiceNumber;
      this.invoiceDate = esito.invoiceDate;
      this.righe.set(esito.righe);
      const daScegliere = esito.righe.filter((r) => !r.equipmentId).length;
      const n = letto.lines.length;
      this.esitoLettura.set(
        (n === 1 ? 'Letta 1 riga' : `Lette ${n} righe`) +
          (daScegliere ? ` · ${daScegliere} da abbinare a un mezzo` : '') +
          '. Controlla e salva.',
      );
    } catch (e) {
      this.erroreLettura.set(motivo(e));
    } finally {
      this.lettura.set(false);
    }
  }

  protected salva(): void {
    const problema = problemaModulo({
      supplierName: this.supplierName,
      invoiceDate: this.invoiceDate,
      righe: this.righe(),
    });
    this.errore.set(problema);
    if (problema) return;
    const testo = (v: string) => (v.trim() ? v.trim() : null);
    this.ref.close({
      azione: 'salva',
      id: this.id,
      file: this.data.fattura || !this.allegabile(this.file()) ? null : this.file(),
      dati: {
        supplierName: this.supplierName.trim(),
        invoiceNumber: testo(this.invoiceNumber),
        invoiceDate: this.invoiceDate,
        notes: testo(this.notes),
        lines: this.righe().map((r) => ({
          id: r.id,
          equipmentId: r.equipmentId!,
          kind: r.kind,
          description: r.description.trim(),
          taxableAmount:
            r.taxableAmount == null || (r.taxableAmount as unknown) === ''
              ? null
              : Number(r.taxableAmount),
          reportId: r.reportId,
          nextMaintenanceDue: r.nextMaintenanceDue,
        })),
      },
    });
  }

  protected elimina(): void {
    this.ref.close({ azione: 'elimina' });
  }
}

function motivo(e: unknown): string {
  if (e instanceof HttpErrorResponse) {
    if (e.status === 0)
      return 'Serve la connessione a internet per leggere la fattura: compila a mano.';
    if (e.status === 403) return 'La lettura con IA non è inclusa nel piano: compila a mano.';
    if (e.status === 429) return 'Quota IA del mese esaurita: compila a mano.';
    const dettaglio = (e.error as { detail?: string } | null)?.detail;
    if (dettaglio) return dettaglio;
  }
  return 'Lettura non riuscita: riprova o compila a mano.';
}
