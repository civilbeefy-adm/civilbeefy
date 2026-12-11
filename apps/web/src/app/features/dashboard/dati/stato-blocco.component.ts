import { DatePipe } from '@angular/common';
import { Component, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { StatoLettura } from './lettura';

/**
 * Stati comuni dei blocchi: caricamento (barra sottile, senza spostare il contenuto), nessun dato senza rete, errore
 * con «Riprova», e la nota «Senza rete: dati delle …» quando il blocco mostra la copia salvata.
 */
@Component({
  selector: 'app-stato-blocco',
  imports: [DatePipe, MatButtonModule, MatIconModule, MatProgressBarModule],
  template: `
    @switch (stato()) {
      @case ('caricamento') {
        <mat-progress-bar mode="indeterminate" aria-label="Caricamento dei dati del blocco" />
      }
      @case ('vuoto-offline') {
        <p class="avviso" role="status">
          <mat-icon aria-hidden="true">cloud_off</mat-icon>
          Senza rete e nessun dato salvato su questo dispositivo. Si aggiorna appena torna la
          connessione.
        </p>
      }
      @case ('errore') {
        <p class="avviso" role="alert">
          <mat-icon aria-hidden="true">error</mat-icon>
          Dati non disponibili in questo momento.
          <button mat-button type="button" (click)="riprova.emit()">Riprova</button>
        </p>
      }
      @default {
        @if (offline() && aggiornatoAlle()) {
          <p class="vecchio" role="status">
            <mat-icon aria-hidden="true">cloud_off</mat-icon>
            Senza rete: dati delle {{ aggiornatoAlle() | date: 'HH:mm' }} del
            {{ aggiornatoAlle() | date: 'd/M' }}
          </p>
        }
      }
    }
  `,
  styles: `
    :host {
      display: block;
    }
    mat-progress-bar {
      margin-bottom: 12px;
    }
    .avviso,
    .vecchio {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
      margin: 0 0 12px;
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .vecchio {
      padding: 4px 10px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-surface-container-high);
      width: fit-content;
    }
    mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
  `,
})
export class StatoBloccoComponent {
  readonly stato = input.required<StatoLettura>();
  readonly offline = input(false);
  readonly aggiornatoAlle = input<Date | null>(null);
  readonly riprova = output<void>();
}
