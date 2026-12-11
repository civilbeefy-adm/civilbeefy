import { Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { euro } from '../../shared/euro';
import { leggiFile } from '../utenti/importa-utenti.logica';
import {
  DatiCosto,
  ETICHETTE_CATEGORIA,
  RigaImportata,
  dataIt,
  righeDaModello,
} from './contabilita.model';

export interface DatiDialogoImporta {
  siteId: string;
  cantiere: string;
}

/**
 * «Carica da Excel»: legge il modello dei costi a mano (.xlsx o .csv), mostra l'anteprima con le righe scartate e il
 * loro motivo, e aggiunge le righe valide solo dopo la conferma (come l'importazione utenti).
 */
@Component({
  selector: 'app-importa-costi-dialog',
  imports: [MatButtonModule, MatDialogModule, MatIconModule],
  template: `
    <h2 mat-dialog-title>Carica i costi da Excel</h2>
    <mat-dialog-content>
      <p class="dove"><mat-icon aria-hidden="true">location_on</mat-icon>{{ data.cantiere }}</p>
      <input
        #file
        hidden
        type="file"
        accept=".xlsx,.csv"
        (change)="scegli($event)"
        data-testid="import-file"
      />
      @if (!righe()) {
        <section class="scegli">
          <mat-icon aria-hidden="true">upload_file</mat-icon>
          <p>
            Usa il modello con le colonne <strong>Data, Categoria, Descrizione, Importo</strong>.
            Vedrai l'anteprima prima di aggiungere i costi.
          </p>
          <button mat-flat-button (click)="file.click()">
            <mat-icon>folder_open</mat-icon>Scegli il file
          </button>
          @if (errore()) {
            <p class="errore" role="alert">{{ errore() }}</p>
          }
        </section>
      } @else {
        <p class="sintesi" role="status">
          <strong>{{ valide().length }}</strong>
          {{ valide().length === 1 ? 'costo pronto' : 'costi pronti' }} per {{ euro(totale()) }}
          @if (scartate().length) {
            ·
            <span class="errore"
              >{{ scartate().length }}
              {{ scartate().length === 1 ? 'riga scartata' : 'righe scartate' }}</span
            >
          }
        </p>
        <div class="anteprima" role="table" aria-label="Anteprima dei costi">
          @for (r of righe(); track r.riga) {
            <div class="riga" role="row" [class.scartata]="r.errore">
              <span class="n" role="cell">{{ r.riga }}</span>
              @if (r.dati; as d) {
                <span role="cell">{{ dataIt(d.costDate) }}</span>
                <span role="cell" class="descr"
                  >{{ d.description }}<small>{{ etichette[d.category] }}</small></span
                >
                <span role="cell" class="num">{{ euro(d.amount) }}</span>
              } @else {
                <span role="cell" class="motivo"
                  ><mat-icon aria-hidden="true">error</mat-icon>Scartata: {{ r.errore }}</span
                >
              }
            </div>
          }
        </div>
      }
    </mat-dialog-content>
    <mat-dialog-actions>
      @if (righe()) {
        <button mat-button (click)="righe.set(null)">Scegli un altro file</button>
      }
      <span class="spacer"></span>
      <button mat-button mat-dialog-close>Annulla</button>
      <button
        mat-flat-button
        [disabled]="valide().length === 0"
        (click)="conferma()"
        data-testid="import-confirm"
      >
        Aggiungi {{ valide().length || '' }} {{ valide().length === 1 ? 'costo' : 'costi' }}
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .dove {
      display: flex;
      align-items: center;
      gap: 6px;
      margin: 0 0 16px;
      color: var(--mat-sys-on-surface-variant);
    }
    .scegli {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
      padding: 32px 16px;
      text-align: center;
      border: 1px dashed var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
    }
    .scegli > mat-icon {
      font-size: 36px;
      width: 36px;
      height: 36px;
      color: var(--mat-sys-primary);
    }
    .scegli p {
      margin: 0 0 8px;
      max-width: 46ch;
      color: var(--mat-sys-on-surface-variant);
    }
    .errore {
      color: var(--mat-sys-error);
    }
    .sintesi {
      margin: 0 0 12px;
    }
    .anteprima {
      max-height: 340px;
      overflow: auto;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-medium);
    }
    .riga {
      display: grid;
      grid-template-columns: 36px 96px 1fr auto;
      gap: 12px;
      align-items: center;
      padding: 8px 12px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .riga:last-child {
      border-bottom: 0;
    }
    .riga.scartata {
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
    .n {
      font: var(--mat-sys-label-small);
      color: inherit;
      opacity: 0.8;
    }
    .descr {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .descr small {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .motivo {
      grid-column: 2 / -1;
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .motivo mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
    .num {
      font-variant-numeric: tabular-nums;
      text-align: right;
    }
    .spacer {
      flex: 1;
    }
  `,
})
export class ImportaCostiDialog {
  protected readonly data = inject<DatiDialogoImporta>(MAT_DIALOG_DATA);
  private readonly ref = inject<MatDialogRef<ImportaCostiDialog, DatiCosto[]>>(MatDialogRef);
  protected readonly euro = euro;
  protected readonly dataIt = dataIt;
  protected readonly etichette = ETICHETTE_CATEGORIA;

  protected readonly righe = signal<RigaImportata[] | null>(null);
  protected readonly errore = signal('');
  protected readonly valide = computed(() => (this.righe() ?? []).filter((r) => r.dati));
  protected readonly scartate = computed(() => (this.righe() ?? []).filter((r) => r.errore));
  protected readonly totale = computed(() =>
    this.valide().reduce((t, r) => t + (r.dati?.amount ?? 0), 0),
  );

  protected async scegli(evento: Event): Promise<void> {
    const input = evento.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.errore.set('');
    try {
      const fogli = await leggiFile(file);
      const righe = righeDaModello(fogli[0]?.dati ?? []);
      if (righe.length === 0) {
        this.errore.set("Il file non contiene righe sotto l'intestazione.");
        return;
      }
      this.righe.set(righe);
    } catch {
      this.errore.set('Non riesco a leggere il file: salvalo come .xlsx o .csv e riprova.');
    }
  }

  protected conferma(): void {
    this.ref.close(
      this.valide().map((r) => ({ ...r.dati!, siteId: this.data.siteId, wbsTaskId: null })),
    );
  }
}
