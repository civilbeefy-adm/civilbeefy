import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { CampoDataComponent } from '../../shared/campo-data.component';
import { uuidv7 } from '../../shared/uuid';
import { CATEGORIE } from './fornitori.regole';
import {
  DatiRichiesta,
  RichiestaOfferta,
  RigaRichiesta,
  datiDi,
  nuovoCodice,
} from './offerte.model';

/** Un materiale dell'Elenco materiali tra cui scegliere una riga. */
export interface MaterialeScelta {
  id: string;
  name: string;
  unit: string;
}

export interface DatiDialogoRichiesta {
  /** Null per una richiesta nuova. */
  richiesta: RichiestaOfferta | null;
  siteId: string;
  nomeCantiere: string;
  materiali: readonly MaterialeScelta[];
  /** Nomi dell'Indagine di mercato, per il fornitore suggerito. */
  aziende: readonly string[];
  /** Fornitore suggerito già scelto (da «Chiedi un'offerta» dell'Indagine di mercato). */
  fornitore?: string | null;
}

export type EsitoDialogoRichiesta = { id: string; dati: DatiRichiesta };

interface RigaModulo {
  id: string;
  materialId: string | null;
  description: string;
  quantity: number | null;
  unit: string;
}

/**
 * Nuova richiesta di offerta del capocantiere, o correzione finché l'ufficio non l'ha presa in carico (voce 1.18b).
 * Una richiesta ha una o più righe: un materiale dell'Elenco materiali (il suo prezzo ordinato andrà nei DDT) o una
 * descrizione libera per noleggi, servizi e subappalti.
 */
@Component({
  selector: 'app-richiesta-dialog',
  imports: [
    CampoDataComponent,
    FormsModule,
    MatAutocompleteModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
  ],
  template: `
    <h2 mat-dialog-title>
      {{ data.richiesta ? 'Modifica richiesta' : 'Nuova richiesta di offerta' }}
    </h2>
    <mat-dialog-content>
      <p class="cantiere">
        <mat-icon aria-hidden="true">location_on</mat-icon>{{ data.nomeCantiere }}
      </p>
      <form id="form-richiesta" (ngSubmit)="salva()">
        <mat-form-field class="pieno">
          <mat-label>Cosa serve</mat-label>
          <textarea
            matInput
            name="description"
            required
            maxlength="2000"
            rows="2"
            [(ngModel)]="description"
            data-testid="richiesta-descrizione"
            placeholder="Es. calcestruzzo e ferro per il getto della soletta"
          ></textarea>
        </mat-form-field>

        <div class="griglia">
          <mat-form-field>
            <mat-label>Tipo</mat-label>
            <mat-select name="category" [(ngModel)]="category">
              @for (c of categorie; track c.valore) {
                <mat-option [value]="c.valore">{{ c.etichetta }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <app-campo-data etichetta="Serve in cantiere entro" [(valore)]="neededBy" />
          <div class="urgenza">
            <span class="etichetta" id="urgenza">Urgenza</span>
            <mat-button-toggle-group
              name="urgency"
              aria-labelledby="urgenza"
              [(ngModel)]="urgency"
              hideSingleSelectionIndicator
            >
              <mat-button-toggle value="normal">Normale</mat-button-toggle>
              <mat-button-toggle value="urgent"
                ><mat-icon aria-hidden="true">priority_high</mat-icon>Urgente</mat-button-toggle
              >
            </mat-button-toggle-group>
          </div>
        </div>

        <h3>Righe</h3>
        <p class="aiuto">
          Scegli un materiale dell'Elenco materiali, così il prezzo dell'ordine finisce nei DDT; per
          noleggi, servizi o lavorazioni scrivi cosa serve.
        </p>
        <ol class="righe">
          @for (r of righe(); track r.id; let i = $index) {
            <li class="riga">
              <mat-form-field class="cosa">
                <mat-label>Materiale o descrizione</mat-label>
                <input
                  matInput
                  [name]="'d' + r.id"
                  required
                  maxlength="500"
                  [(ngModel)]="r.description"
                  (ngModelChange)="scrive(r)"
                  [matAutocomplete]="auto"
                  [attr.data-testid]="'riga-' + i"
                />
                @if (r.materialId) {
                  <mat-icon matIconSuffix aria-label="Dall'Elenco materiali">inventory_2</mat-icon>
                }
                <mat-autocomplete #auto (optionSelected)="scegli(r, $event.option.value)">
                  @for (m of suggerimenti(r.description); track m.id) {
                    <mat-option [value]="m"
                      >{{ m.name }} <span class="um">{{ m.unit }}</span></mat-option
                    >
                  }
                </mat-autocomplete>
              </mat-form-field>
              <mat-form-field class="q">
                <mat-label>Quantità</mat-label>
                <input
                  matInput
                  type="number"
                  min="0"
                  step="any"
                  [name]="'q' + r.id"
                  [(ngModel)]="r.quantity"
                />
              </mat-form-field>
              <mat-form-field class="u">
                <mat-label>Unità</mat-label>
                <input matInput [name]="'u' + r.id" maxlength="20" [(ngModel)]="r.unit" />
              </mat-form-field>
              <button
                mat-icon-button
                type="button"
                [disabled]="righe().length === 1"
                (click)="togli(r)"
                [attr.aria-label]="'Togli la riga ' + (i + 1)"
              >
                <mat-icon>close</mat-icon>
              </button>
            </li>
          }
        </ol>
        <button mat-button type="button" (click)="aggiungi()">
          <mat-icon>add</mat-icon>Aggiungi una riga
        </button>

        <div class="griglia due">
          <mat-form-field>
            <mat-label>Fornitore suggerito (facoltativo)</mat-label>
            <input
              matInput
              name="suggestedSupplier"
              maxlength="300"
              [(ngModel)]="suggestedSupplier"
              [matAutocomplete]="autoAziende"
            />
            <mat-autocomplete #autoAziende>
              @for (a of aziendeSuggerite(); track a) {
                <mat-option [value]="a">{{ a }}</mat-option>
              }
            </mat-autocomplete>
          </mat-form-field>
          <mat-form-field>
            <mat-label>Note per l'ufficio</mat-label>
            <textarea
              matInput
              name="notes"
              maxlength="4000"
              rows="1"
              [(ngModel)]="notes"
            ></textarea>
          </mat-form-field>
        </div>
      </form>
      @if (errore()) {
        <p class="errore" role="alert">{{ errore() }}</p>
      }
    </mat-dialog-content>
    <mat-dialog-actions>
      <button mat-button type="button" mat-dialog-close>Annulla</button>
      <button mat-flat-button type="submit" form="form-richiesta" data-testid="richiesta-invia">
        <mat-icon>send</mat-icon>{{ data.richiesta ? 'Salva le modifiche' : "Invia all'ufficio" }}
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .cantiere {
      display: flex;
      align-items: center;
      gap: 6px;
      margin: 0 0 12px;
      font: var(--mat-sys-title-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .pieno {
      width: 100%;
    }
    .griglia {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
      gap: 0 16px;
      align-items: start;
    }
    .urgenza {
      display: flex;
      flex-direction: column;
      gap: 4px;
      margin-bottom: 16px;
    }
    .etichetta,
    .aiuto {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    h3 {
      font: var(--mat-sys-title-medium);
      margin: 8px 0 0;
    }
    .aiuto {
      margin: 0 0 8px;
      max-width: 70ch;
    }
    .righe {
      list-style: none;
      padding: 0;
      margin: 0;
    }
    .riga {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 110px 90px 40px;
      gap: 8px;
      align-items: start;
    }
    .um {
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-small);
    }
    .errore {
      color: var(--mat-sys-error);
    }
    @media (max-width: 599px) {
      .riga {
        grid-template-columns: 1fr 1fr 40px;
      }
      .riga .cosa {
        grid-column: 1 / -1;
      }
    }
  `,
})
export class RichiestaDialog {
  protected readonly data = inject<DatiDialogoRichiesta>(MAT_DIALOG_DATA);
  private readonly ref = inject(MatDialogRef<RichiestaDialog, EsitoDialogoRichiesta>);

  protected readonly categorie = CATEGORIE;
  private readonly r = this.data.richiesta;
  protected description = this.r?.description ?? '';
  protected category = this.r?.category ?? 'materials';
  protected neededBy = this.r?.neededBy ?? '';
  protected urgency: 'normal' | 'urgent' = this.r?.urgency ?? 'normal';
  protected suggestedSupplier = this.r?.suggestedSupplier ?? this.data.fornitore ?? '';
  protected notes = this.r?.notes ?? '';
  protected readonly righe = signal<RigaModulo[]>(
    this.r?.lines.length ? this.r.lines.map((l) => ({ ...l, unit: l.unit ?? '' })) : [nuovaRiga()],
  );
  protected readonly errore = signal<string | null>(null);

  protected readonly aziendeSuggerite = computed(() => this.data.aziende.slice(0, 50));

  protected suggerimenti(testo: string): MaterialeScelta[] {
    const t = (testo ?? '').toLocaleLowerCase('it').trim();
    if (t.length < 2) return [];
    return this.data.materiali
      .filter((m) => m.name.toLocaleLowerCase('it').includes(t))
      .slice(0, 8);
  }

  /** Scrivere a mano scollega il materiale scelto prima (se il testo non è più il suo nome). */
  protected scrive(r: RigaModulo): void {
    if (typeof r.description !== 'string') {
      // Valore arrivato dall'autocompletamento: lo sistema `scegli`.
      return;
    }
    const m = this.data.materiali.find((x) => x.id === r.materialId);
    if (m && m.name !== r.description) {
      r.materialId = null;
    }
  }

  protected scegli(r: RigaModulo, m: MaterialeScelta): void {
    r.materialId = m.id;
    r.description = m.name;
    r.unit = m.unit;
    this.righe.update((x) => [...x]);
  }

  protected aggiungi(): void {
    this.righe.update((x) => [...x, nuovaRiga()]);
  }

  protected togli(r: RigaModulo): void {
    this.righe.update((x) => x.filter((y) => y !== r));
  }

  protected salva(): void {
    const righe: RigaRichiesta[] = this.righe()
      .filter((r) => typeof r.description === 'string' && r.description.trim())
      .map((r) => ({
        id: r.id,
        materialId: r.materialId,
        description: r.description.trim(),
        quantity: r.quantity == null || (r.quantity as unknown) === '' ? null : Number(r.quantity),
        unit: r.unit.trim() || null,
      }));
    if (!this.description.trim()) {
      this.errore.set('Scrivi cosa serve.');
      return;
    }
    if (righe.length === 0) {
      this.errore.set('Aggiungi almeno una riga con il materiale o la descrizione.');
      return;
    }
    const base = this.r
      ? datiDi(this.r)
      : {
          siteId: this.data.siteId,
          code: nuovoCodice(new Date()),
          suppliers: [],
          offers: [],
          status: 'sent' as const,
          rejectionReason: null,
          chosenOfferId: null,
          expectedDelivery: null,
          arrivedOn: null,
        };
    this.ref.close({
      id: this.r?.id ?? uuidv7(),
      dati: {
        ...base,
        description: this.description.trim(),
        category: this.category,
        neededBy: this.neededBy || null,
        urgency: this.urgency,
        notes: this.notes.trim() || null,
        suggestedSupplier: this.suggestedSupplier.trim() || null,
        lines: righe,
      },
    });
  }
}

function nuovaRiga(): RigaModulo {
  return { id: uuidv7(), materialId: null, description: '', quantity: null, unit: '' };
}
