import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import {
  Azienda,
  CATEGORIE,
  DatiAzienda,
  MODULI,
  controlloPartitaIva,
  doppione,
} from './fornitori.regole';

export interface DatiDialogoAzienda {
  azienda: Azienda | null;
  /** Si può modificare (`fornitori-indagine:edit`); altrimenti la scheda è in sola lettura. */
  modifica: boolean;
  /** L'elenco, per fermare un nome o una partita IVA già usati senza perdere quanto scritto. */
  aziende: readonly Azienda[];
}

/**
 * Scheda di un'azienda dell'Indagine di mercato (voce 1.18a): nuova, da completare (trovata negli altri moduli) o
 * da modificare. La lettura automatica di visura, fattura e biglietto arriva con la voce 1.18a2.
 */
@Component({
  selector: 'app-azienda-dialog',
  imports: [
    FormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
    MatSlideToggleModule,
  ],
  template: `
    <h2 mat-dialog-title>{{ titolo }}</h2>
    <mat-dialog-content>
      @if (data.azienda?.toComplete) {
        <p class="origine">
          <mat-icon aria-hidden="true">travel_explore</mat-icon>
          <span
            >Trovata in {{ moduli(data.azienda!.foundIn) }}. Completa i dati per tenerla nell'elenco
            con contatti e note.</span
          >
        </p>
      }
      <form class="campi" id="azienda" (ngSubmit)="salva()">
        <fieldset [disabled]="!data.modifica">
          <mat-form-field class="largo">
            <mat-label>Ragione sociale</mat-label>
            <input
              matInput
              name="name"
              [(ngModel)]="dati.name"
              required
              maxlength="200"
              cdkFocusInitial
            />
          </mat-form-field>
          <mat-form-field>
            <mat-label>Categoria</mat-label>
            <mat-select name="category" [(ngModel)]="dati.category" [disabled]="!data.modifica">
              @for (c of categorie; track c.valore) {
                <mat-option [value]="c.valore">{{ c.etichetta }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field>
            <mat-label>Partita IVA</mat-label>
            <input
              matInput
              name="vatNumber"
              inputmode="numeric"
              maxlength="20"
              [ngModel]="piva()"
              (ngModelChange)="piva.set($event)"
            />
            @if (esitoPiva().testo; as testo) {
              <mat-hint [class.avviso-piva]="esitoPiva().tipo !== 'ok'">{{ testo }}</mat-hint>
            }
          </mat-form-field>
          <mat-form-field class="largo">
            <mat-label>Cosa fa o vende</mat-label>
            <textarea
              matInput
              name="keywords"
              rows="2"
              maxlength="1000"
              [(ngModel)]="dati.keywords"
            ></textarea>
            <mat-hint>Parole per ritrovarla: tubi, calcestruzzo, noleggio gru…</mat-hint>
          </mat-form-field>
          <mat-form-field class="largo">
            <mat-label>Indirizzo</mat-label>
            <input matInput name="address" maxlength="300" [(ngModel)]="dati.address" />
          </mat-form-field>
          <mat-form-field>
            <mat-label>Città</mat-label>
            <input matInput name="city" maxlength="100" [(ngModel)]="dati.city" />
          </mat-form-field>
          <mat-form-field>
            <mat-label>Referente</mat-label>
            <input matInput name="contactName" maxlength="200" [(ngModel)]="dati.contactName" />
          </mat-form-field>
          <mat-form-field>
            <mat-label>Telefono</mat-label>
            <input matInput name="phone" type="tel" maxlength="50" [(ngModel)]="dati.phone" />
          </mat-form-field>
          <mat-form-field>
            <mat-label>Email</mat-label>
            <input matInput name="email" type="email" maxlength="200" [(ngModel)]="dati.email" />
          </mat-form-field>
          <mat-form-field>
            <mat-label>PEC</mat-label>
            <input matInput name="pec" type="email" maxlength="200" [(ngModel)]="dati.pec" />
          </mat-form-field>
          <mat-form-field>
            <mat-label>Sito internet</mat-label>
            <input matInput name="website" maxlength="300" [(ngModel)]="dati.website" />
          </mat-form-field>
          <div class="largo valutazione">
            <span id="stelle-etichetta">Come ci siamo trovati</span>
            <div class="stelle" role="radiogroup" aria-labelledby="stelle-etichetta">
              @for (n of [1, 2, 3, 4, 5]; track n) {
                <button
                  mat-icon-button
                  type="button"
                  role="radio"
                  [attr.aria-checked]="dati.rating === n"
                  [attr.aria-label]="n + (n === 1 ? ' stella' : ' stelle')"
                  [disabled]="!data.modifica"
                  (click)="dati.rating = dati.rating === n ? null : n"
                >
                  <mat-icon [class.piena]="(dati.rating ?? 0) >= n">{{
                    (dati.rating ?? 0) >= n ? 'star' : 'star_outline'
                  }}</mat-icon>
                </button>
              }
            </div>
            @if (dati.rating == null) {
              <span class="sotto">Non ancora valutata</span>
            }
          </div>
          <mat-form-field class="largo">
            <mat-label>Note</mat-label>
            <textarea
              matInput
              name="notes"
              rows="3"
              maxlength="4000"
              [(ngModel)]="dati.notes"
            ></textarea>
          </mat-form-field>
          <mat-slide-toggle class="largo" name="active" [(ngModel)]="dati.active"
            >Ci lavoriamo ancora</mat-slide-toggle
          >
        </fieldset>
      </form>
      @if (errore(); as e) {
        <p class="errore" role="alert">
          <mat-icon aria-hidden="true">error_outline</mat-icon>{{ e }}
        </p>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      @if (data.modifica) {
        <button mat-button type="button" mat-dialog-close>Annulla</button>
        <button
          mat-flat-button
          type="submit"
          form="azienda"
          [disabled]="!dati.name.trim() || esitoPiva().tipo === 'errore'"
        >
          {{ data.azienda?.toComplete ? 'Salva la scheda' : 'Salva' }}
        </button>
      } @else {
        <button mat-flat-button type="button" mat-dialog-close>Chiudi</button>
      }
    </mat-dialog-actions>
  `,
  styles: `
    fieldset {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 4px 12px;
      border: 0;
      margin: 0;
      padding: 8px 0 0;
      min-width: 0;
    }
    .largo {
      grid-column: 1 / -1;
    }
    .origine {
      display: flex;
      gap: 12px;
      align-items: flex-start;
      margin: 0 0 8px;
      padding: 12px 16px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
      font: var(--mat-sys-body-medium);
    }
    .errore {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 8px 0 0;
      color: var(--mat-sys-error);
      font: var(--mat-sys-body-medium);
    }
    .avviso-piva {
      color: var(--mat-sys-error);
    }
    .valutazione {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 12px;
      margin-bottom: 12px;
      font: var(--mat-sys-body-medium);
    }
    .stelle {
      display: flex;
    }
    .piena {
      color: var(--mat-sys-primary);
    }
    .sotto {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    @media (max-width: 560px) {
      fieldset {
        grid-template-columns: 1fr;
      }
    }
  `,
})
export class AziendaDialog {
  protected readonly data = inject<DatiDialogoAzienda>(MAT_DIALOG_DATA);
  private readonly ref = inject(MatDialogRef<AziendaDialog, DatiAzienda>);
  protected readonly categorie = CATEGORIE;
  protected readonly titolo = !this.data.azienda
    ? 'Nuova azienda'
    : this.data.azienda.toComplete
      ? 'Completa la scheda'
      : this.data.azienda.name;

  private readonly a = this.data.azienda;
  protected dati: DatiAzienda = {
    name: this.a?.name ?? '',
    category: this.a?.category ?? 'materials',
    vatNumber: null,
    address: this.a?.address ?? null,
    city: this.a?.city ?? null,
    keywords: this.a?.keywords ?? null,
    contactName: this.a?.contactName ?? null,
    phone: this.a?.phone ?? null,
    email: this.a?.email ?? null,
    pec: this.a?.pec ?? null,
    website: this.a?.website ?? null,
    rating: this.a?.rating ?? null,
    notes: this.a?.notes ?? null,
    active: this.a?.active ?? true,
  };
  protected readonly piva = signal(this.a?.vatNumber ?? '');
  protected readonly esitoPiva = computed(() => controlloPartitaIva(this.piva()));
  protected readonly errore = signal<string | null>(null);

  protected moduli(codici: readonly string[]): string {
    return codici.map((c) => MODULI[c] ?? c).join(', ');
  }

  protected salva(): void {
    const testo = (v: string | null | undefined) => (v?.trim() ? v.trim() : null);
    const esistente = doppione(
      this.data.aziende,
      { name: this.dati.name, vatNumber: this.piva() },
      this.data.azienda,
    );
    this.errore.set(esistente);
    if (esistente) return;
    this.ref.close({
      ...this.dati,
      name: this.dati.name.trim(),
      vatNumber: testo(this.piva()),
      address: testo(this.dati.address),
      city: testo(this.dati.city),
      keywords: testo(this.dati.keywords),
      contactName: testo(this.dati.contactName),
      phone: testo(this.dati.phone),
      email: testo(this.dati.email),
      pec: testo(this.dati.pec),
      website: testo(this.dati.website),
      notes: testo(this.dati.notes),
    });
  }
}
