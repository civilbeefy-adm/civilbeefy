import { Component, HostListener, inject, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { SincronizzazioneService } from '../../../core/sincronizzazione/sincronizzazione.service';

/** Stato di rete e delle modifiche in coda: serve soprattutto a chi lavora in cantiere, offline. */
@Component({
  selector: 'app-blocco-sincronizzazione',
  imports: [MatIconModule],
  template: `
    <p class="riga">
      <mat-icon aria-hidden="true">{{ online() ? 'cloud_done' : 'cloud_off' }}</mat-icon>
      {{ online() ? 'Online' : 'Senza rete: lavori offline' }}
    </p>
    <p class="riga">
      <mat-icon aria-hidden="true">{{ sync.pending() > 0 ? 'upload' : 'done_all' }}</mat-icon>
      @if (sync.pending() > 0) {
        {{ sync.pending() }} modific{{ sync.pending() === 1 ? 'a' : 'he' }} da inviare
      } @else {
        Tutto sincronizzato
      }
    </p>
    @if (sync.conflicts() > 0) {
      <p class="riga conflitti">
        <mat-icon aria-hidden="true">warning</mat-icon>{{ sync.conflicts() }} da risolvere
      </p>
    }
  `,
  styles: `
    .riga {
      display: flex;
      align-items: center;
      gap: 12px;
      margin: 0 0 8px;
      font: var(--mat-sys-body-medium);
    }
    .riga mat-icon {
      color: var(--mat-sys-on-surface-variant);
    }
    .conflitti mat-icon {
      color: var(--mat-sys-error);
    }
  `,
})
export class SincronizzazioneBlocco {
  protected readonly sync = inject(SincronizzazioneService);
  protected readonly online = signal(typeof navigator === 'undefined' ? true : navigator.onLine);

  @HostListener('window:online')
  protected inLinea(): void {
    this.online.set(true);
  }

  @HostListener('window:offline')
  protected senzaRete(): void {
    this.online.set(false);
  }
}
