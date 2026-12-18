import { Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { Tabella, leggiFile } from '../features/utenti/importa-utenti.logica';
import { EsitoImport, RigaAnteprima } from './import-excel';

const ETICHETTE: Record<EsitoImport, string> = {
  nuova: 'Nuova',
  aggiornata: 'Da aggiornare',
  invariata: 'Invariata',
  errore: 'Scartata',
};

const ICONE: Record<EsitoImport, string> = {
  nuova: 'add_circle',
  aggiornata: 'edit',
  invariata: 'check',
  errore: 'error',
};

/** Cosa riceve la finestra d'import: i testi e la regola che decide l'esito di ogni riga del foglio. */
export interface DatiImportExcel<R extends RigaAnteprima = RigaAnteprima> {
  titolo: string;
  /** Paragrafi di spiegazione mostrati prima di scegliere il file. */
  istruzioni: readonly string[];
  /** Legge il foglio (prima riga = intestazione); lancia un errore se mancano le colonne obbligatorie. */
  leggi: (tabella: Tabella) => R[];
  /** Ciò che si salva, al singolare e al plurale (es. «persona», «persone»). */
  cosa: readonly [string, string];
  /** Scarica il modello del file da compilare, se c'è. */
  modello?: () => Promise<void>;
  /** Prefisso dei `data-testid` del campo file e del pulsante di conferma. */
  testId: string;
}

/**
 * «Importa da Excel» delle anagrafiche (personale 1.12i, attrezzature 1.16h): legge il file (.xlsx o .csv), mostra
 * riga per riga cosa succederà (nuova, da aggiornare, invariata, scartata con il motivo) e restituisce le righe da
 * salvare solo dopo la conferma.
 */
@Component({
  selector: 'app-importa-excel-dialog',
  imports: [MatButtonModule, MatDialogModule, MatIconModule],
  template: `
    <h2 mat-dialog-title>{{ dati.titolo }}</h2>
    <mat-dialog-content>
      <input
        #file
        hidden
        type="file"
        accept=".xlsx,.csv"
        (change)="scegli($event)"
        [attr.data-testid]="dati.testId + '-file'"
      />
      @if (!righe()) {
        <section class="scegli">
          <mat-icon aria-hidden="true">upload_file</mat-icon>
          @for (p of dati.istruzioni; track $index) {
            <p>{{ p }}</p>
          }
          <button mat-flat-button (click)="file.click()">
            <mat-icon>folder_open</mat-icon>Scegli il file
          </button>
          @if (dati.modello) {
            <button mat-button (click)="dati.modello()">
              <mat-icon>download</mat-icon>Scarica il modello
            </button>
          }
          @if (errore()) {
            <p class="errore" role="alert">{{ errore() }}</p>
          }
        </section>
      } @else {
        <p class="sintesi" role="status">
          @for (e of ordine; track e) {
            @if (conta()[e]) {
              <span class="pill" [class]="e"
                ><mat-icon aria-hidden="true">{{ icone[e] }}</mat-icon
                ><strong>{{ conta()[e] }}</strong> {{ etichette[e] }}</span
              >
            }
          }
        </p>
        <div class="anteprima" role="table" aria-label="Anteprima dell'import">
          @for (r of righe(); track r.riga) {
            <div class="riga" role="row" [class]="r.esito">
              <span class="n" role="cell">{{ r.riga }}</span>
              <span role="cell" class="nome"
                >{{ r.nome }}
                @if (r.errore) {
                  <small>{{ r.errore }}</small>
                } @else if (r.avviso) {
                  <small class="avviso">{{ r.avviso }}</small>
                }
              </span>
              <span role="cell" class="esito"
                ><mat-icon aria-hidden="true">{{ icone[r.esito] }}</mat-icon
                >{{ etichette[r.esito] }}</span
              >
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
        [disabled]="daApplicare().length === 0"
        (click)="conferma()"
        [attr.data-testid]="dati.testId + '-confirm'"
      >
        Salva {{ daApplicare().length || '' }}
        {{ daApplicare().length === 1 ? dati.cosa[0] : dati.cosa[1] }}
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .scegli {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
      padding: 28px 16px;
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
      margin: 0 0 4px;
      max-width: 54ch;
      color: var(--mat-sys-on-surface-variant);
    }
    .errore {
      color: var(--mat-sys-error);
    }
    .sintesi {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin: 0 0 12px;
    }
    .pill {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 4px 10px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-surface-container-high);
      font: var(--mat-sys-label-large);
    }
    .pill.nuova,
    .pill.aggiornata {
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .pill.errore {
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
    .pill mat-icon,
    .esito mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
    .anteprima {
      max-height: 360px;
      overflow: auto;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-medium);
    }
    .riga {
      display: grid;
      grid-template-columns: 36px 1fr auto;
      gap: 12px;
      align-items: center;
      padding: 8px 12px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .riga:last-child {
      border-bottom: 0;
    }
    .riga.errore {
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
    .riga.invariata {
      color: var(--mat-sys-on-surface-variant);
    }
    .n {
      font: var(--mat-sys-label-small);
      opacity: 0.8;
    }
    .nome {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .nome small {
      font: var(--mat-sys-body-small);
    }
    .avviso {
      color: var(--mat-sys-on-surface-variant);
    }
    .esito {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font: var(--mat-sys-label-medium);
    }
    .spacer {
      flex: 1;
    }
  `,
})
export class ImportaExcelDialog<R extends RigaAnteprima = RigaAnteprima> {
  protected readonly dati = inject<DatiImportExcel<R>>(MAT_DIALOG_DATA);
  private readonly ref = inject<MatDialogRef<ImportaExcelDialog<R>, R[]>>(MatDialogRef);
  protected readonly etichette = ETICHETTE;
  protected readonly icone = ICONE;
  protected readonly ordine: readonly EsitoImport[] = [
    'nuova',
    'aggiornata',
    'invariata',
    'errore',
  ];

  protected readonly righe = signal<R[] | null>(null);
  protected readonly errore = signal('');
  protected readonly conta = computed(() => {
    const n: Record<EsitoImport, number> = { nuova: 0, aggiornata: 0, invariata: 0, errore: 0 };
    for (const r of this.righe() ?? []) n[r.esito]++;
    return n;
  });
  protected readonly daApplicare = computed(() =>
    (this.righe() ?? []).filter((r) => r.esito === 'nuova' || r.esito === 'aggiornata'),
  );

  protected async scegli(evento: Event): Promise<void> {
    const input = evento.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.errore.set('');
    let tabella;
    try {
      tabella = (await leggiFile(file))[0]?.dati ?? [];
    } catch {
      this.errore.set('Non riesco a leggere il file: salvalo come .xlsx o .csv e riprova.');
      return;
    }
    try {
      const righe = this.dati.leggi(tabella);
      if (righe.length === 0) {
        this.errore.set("Il file non contiene righe sotto l'intestazione.");
        return;
      }
      this.righe.set(righe);
    } catch (e) {
      this.errore.set(
        `${(e as Error).message}: ${this.dati.modello ? 'scarica il modello' : 'usa il file di «Esporta in Excel»'} e riprova.`,
      );
    }
  }

  protected conferma(): void {
    this.ref.close(this.daApplicare());
  }
}
