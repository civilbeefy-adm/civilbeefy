import { Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { formatoOre } from '../maestranze/ore-comandi';

export interface DatiChiusura {
  /** «di oggi», «di ieri» o «del 12 dicembre». */
  quando: string;
  meteo: string | null;
  persone: number;
  presenti: number;
  /** Persone senza ore decise (né presenti né assenti). */
  senzaOre: number;
  ore: number;
  lavorazioni: number;
  unconfirmed: number;
  bozza: boolean;
  /** Persone segnate assenti (0 h) e, tra loro, quelle senza motivo (voce 4.5b). */
  assenti: number;
  assentiSenzaMotivo: number;
  foto: number;
}

/**
 * Chiusura del rapportino con il riepilogo (voce 4.5): è l'unica azione del rapportino che non si annulla con un
 * tocco, quindi l'unica con una conferma. Mostra cosa si fotografa e cosa manca, senza bloccare.
 */
@Component({
  selector: 'app-chiusura-dialog',
  imports: [MatButtonModule, MatDialogModule, MatIconModule],
  template: `
    <h2 mat-dialog-title>Chiudere il rapportino {{ d.quando }}?</h2>
    <mat-dialog-content>
      <p class="desc">
        Dopo la chiusura presenti e ore restano come sono adesso. Per correggerle si riapre il
        rapportino.
      </p>
      <dl class="riepilogo" data-testid="close-summary">
        <div>
          <dt>Meteo</dt>
          <dd [class.manca]="!d.meteo">
            @if (d.meteo) {
              {{ d.meteo }}
            } @else {
              <mat-icon aria-hidden="true">error_outline</mat-icon>Manca
            }
          </dd>
        </div>
        <div>
          <dt>Presenti</dt>
          <dd>
            @if (d.bozza) {
              al ritorno della rete
            } @else {
              {{ d.presenti }} di {{ d.persone }}
            }
          </dd>
        </div>
        <div>
          <dt>Ore totali</dt>
          <dd>{{ d.bozza ? '–' : formato(d.ore) + ' h' }}</dd>
        </div>
        <div>
          <dt>Foto</dt>
          <dd>{{ d.foto === 0 ? 'Nessuna' : d.foto === 1 ? '1 foto' : d.foto + ' foto' }}</dd>
        </div>
        <div>
          <dt>Lavorazioni</dt>
          <dd [class.manca]="!d.lavorazioni">
            @if (d.lavorazioni) {
              {{ d.lavorazioni === 1 ? '1 scritta' : d.lavorazioni + ' scritte' }}
            } @else {
              <mat-icon aria-hidden="true">error_outline</mat-icon>Nessuna
            }
          </dd>
        </div>
      </dl>
      @if (d.assenti && !d.bozza) {
        <p class="nota" data-testid="close-absent">
          <mat-icon aria-hidden="true">event_busy</mat-icon>
          {{ testoAssenti() }}
        </p>
      }
      @if (d.bozza) {
              al ritorno della rete
            } @else {
              {{ d.presenti }} di {{ d.persone }}
            }
          </dd>
        </div>
        <div>
          <dt>Ore totali</dt>
          <dd>{{ d.bozza ? '–' : formato(d.ore) + ' h' }}</dd>
        </div>
        <div>
          <dt>Foto</dt>
          <dd>{{ d.foto === 0 ? 'Nessuna' : d.foto === 1 ? '1 foto' : d.foto + ' foto' }}</dd>
        </div>
        <div>
          <dt>Lavorazioni</dt>
          <dd [class.manca]="!d.lavorazioni">
            @if (d.lavorazioni) {
              {{ d.lavorazioni === 1 ? '1 scritta' : d.lavorazioni + ' scritte' }}
            } @else {
              <mat-icon aria-hidden="true">error_outline</mat-icon>Nessuna
            }
          </dd>
        </div>
      </dl>
      @if (d.assenti && !d.bozza) {
        <p class="nota">
          <mat-icon aria-hidden="true">event_busy</mat-icon>
          {{ d.assenti === 1 ? '1 assente' : d.assenti + ' assenti' }}
          @if (d.assentiSenzaMotivo) {
            ,
            {{
              d.assentiSenzaMotivo === 1
                ? '1 senza motivo'
                : d.assentiSenzaMotivo + ' senza motivo'
            }}.
          } @else {
            , tutti con il motivo.
          }
        </p>
      }
      @if (d.bozza) {
        <p class="nota">
          <mat-icon aria-hidden="true">edit_note</mat-icon>
          Bozza sul telefono: le ore si fotografano quando il rapportino arriva al server. Se le ore
          degli operai non sono ancora arrivate, dovrai riaprirlo e richiuderlo.
        </p>
      } @else if (d.unconfirmed) {
        <p class="nota">
          <mat-icon aria-hidden="true">schedule</mat-icon>
          {{ d.unconfirmed === 1 ? '1 persona ha' : d.unconfirmed + ' persone hanno' }} ore non
          ancora confermate: se poi cambiano, dovrai riaprire e richiudere.
        </p>
      }
      @if (!d.bozza && d.senzaOre) {
        <p class="nota">
          <mat-icon aria-hidden="true">person_off</mat-icon>
          {{ d.senzaOre === 1 ? '1 persona è' : d.senzaOre + ' persone sono' }} senza ore: non
          risulteranno presenti.
        </p>
      }
    </mat-dialog-content>
    <mat-dialog-actions>
      <button mat-stroked-button [mat-dialog-close]="false">Continua a modificare</button>
      <button mat-flat-button [mat-dialog-close]="true" data-testid="close-confirm">
        <mat-icon>lock</mat-icon>Chiudi
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .desc {
      margin: 0 0 16px;
      color: var(--mat-sys-on-surface-variant);
    }
    .riepilogo {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 1px;
      margin: 0 0 12px;
      border-radius: var(--mat-sys-corner-medium);
      overflow: hidden;
      background: var(--mat-sys-outline-variant);
    }
    .riepilogo div:last-child:nth-child(odd) {
      grid-column: 1 / -1;
    }
    .riepilogo div {
      padding: 10px 14px;
      background: var(--mat-sys-surface-container);
    }
    dt {
      font: var(--mat-sys-label-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    dd {
      display: flex;
      align-items: center;
      gap: 4px;
      margin: 2px 0 0;
      font: var(--mat-sys-title-medium);
      font-variant-numeric: tabular-nums;
    }
    dd.manca {
      color: var(--mat-sys-error);
    }
    dd mat-icon {
      font-size: 20px;
      width: 20px;
      height: 20px;
    }
    .nota {
      display: flex;
      gap: 8px;
      margin: 8px 0 0;
      font: var(--mat-sys-body-medium);
    }
    .nota mat-icon {
      flex: none;
      color: var(--mat-sys-on-surface-variant);
    }
    mat-dialog-actions {
      gap: 8px;
      justify-content: flex-end;
    }
    mat-dialog-actions button {
      min-height: 48px;
    }
    @media (max-width: 760px) {
      mat-dialog-actions button {
        flex: 1;
      }
    }
  `,
})
export class ChiusuraDialog {
  protected readonly d = inject<DatiChiusura>(MAT_DIALOG_DATA);
  protected readonly formato = formatoOre;

  protected testoAssenti(): string {
    const n = this.d.assenti;
    const assenti = n === 1 ? '1 assente' : `${n} assenti`;
    const s = this.d.assentiSenzaMotivo;
    if (!s) {
      return `${assenti}, tutti con il motivo.`;
    }
    return `${assenti}, ${s === 1 ? '1 senza motivo' : `${s} senza motivo`}.`;
  }
}
