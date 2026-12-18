import { Component, computed, inject, signal } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialog, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { Router } from '@angular/router';
import { normalizzaRicerca, VocePercorso } from './menu.filter';

/** Apre la ricerca rapida (una sola alla volta). */
export function apriRicercaMenu(dialog: MatDialog, voci: VocePercorso[]): void {
  if (dialog.openDialogs.length > 0) {
    return;
  }
  dialog.open(PaletteComandiDialog, {
    data: voci,
    width: '560px',
    maxWidth: '92vw',
    position: { top: '12vh' },
    autoFocus: 'first-tabbable',
  });
}

/**
 * Ricerca rapida nel menu (Ctrl+K): scrivi per filtrare le pagine, frecce per scegliere, Invio per aprire.
 * Pattern «combobox con listbox»: il focus resta nel campo e `aria-activedescendant` indica la voce attiva.
 */
@Component({
  selector: 'app-palette-comandi',
  imports: [MatIconModule],
  template: `
    <div class="campo">
      <mat-icon aria-hidden="true">search</mat-icon>
      <input
        #campo
        type="text"
        role="combobox"
        aria-label="Cerca una pagina"
        aria-controls="risultati-palette"
        aria-autocomplete="list"
        [attr.aria-expanded]="true"
        [attr.aria-activedescendant]="'voce-palette-' + attiva()"
        placeholder="Cerca una pagina…"
        autocomplete="off"
        spellcheck="false"
        [value]="testo()"
        (input)="scrivi($any($event.target).value)"
        (keydown)="tasto($event)"
        data-testid="palette-campo"
      />
      <kbd>Esc</kbd>
    </div>
    <ul id="risultati-palette" role="listbox" aria-label="Pagine">
      @for (r of risultati(); track r.voce.rotta; let i = $index) {
        <li
          role="option"
          [id]="'voce-palette-' + i"
          [class.attiva]="i === attiva()"
          [attr.aria-selected]="i === attiva()"
          (mouseenter)="attiva.set(i)"
          (click)="apri(r)"
        >
          @if (r.voce.icona) {
            <mat-icon aria-hidden="true">{{ r.voce.icona }}</mat-icon>
          } @else {
            <mat-icon aria-hidden="true">arrow_right_alt</mat-icon>
          }
          <span class="nome">{{ r.voce.etichetta }}</span>
          @if (r.percorso.length) {
            <span class="percorso">{{ r.percorso.join(' › ') }}</span>
          }
        </li>
      } @empty {
        <li class="vuoto" role="presentation">Nessuna pagina corrisponde a «{{ testo() }}».</li>
      }
    </ul>
  `,
  styles: `
    :host {
      display: block;
      color: var(--mat-sys-on-surface);
    }
    .campo {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 14px 16px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    /* Il campo non ha un contorno proprio: il focus si vede come linea primaria sotto la riga. */
    .campo:focus-within {
      box-shadow: inset 0 -2px 0 var(--mat-sys-primary);
    }
    .campo mat-icon {
      color: var(--mat-sys-on-surface-variant);
    }
    input {
      flex: 1;
      min-width: 0;
      border: 0;
      outline: none;
      background: none;
      color: inherit;
      font: var(--mat-sys-body-large);
    }
    input::placeholder {
      color: var(--mat-sys-on-surface-variant);
    }
    kbd {
      padding: 2px 6px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-extra-small);
      font: var(--mat-sys-label-small);
      color: var(--mat-sys-on-surface-variant);
    }
    ul {
      margin: 0;
      padding: 8px;
      list-style: none;
      max-height: min(420px, 60vh);
      overflow-y: auto;
    }
    li {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 10px 12px;
      border-radius: var(--mat-sys-corner-medium);
      cursor: pointer;
    }
    li.attiva {
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
    }
    .nome {
      font: var(--mat-sys-label-large);
    }
    .percorso {
      margin-left: auto;
      font: var(--mat-sys-body-small);
      opacity: 0.75;
    }
    .vuoto {
      cursor: default;
      color: var(--mat-sys-on-surface-variant);
    }
  `,
})
export class PaletteComandiDialog {
  private readonly voci = inject<VocePercorso[]>(MAT_DIALOG_DATA);
  private readonly ref = inject<MatDialogRef<PaletteComandiDialog>>(MatDialogRef);
  private readonly router = inject(Router);

  protected readonly testo = signal('');
  protected readonly attiva = signal(0);
  protected readonly risultati = computed(() => {
    const q = normalizzaRicerca(this.testo());
    if (!q) {
      return this.voci;
    }
    return this.voci.filter((r) =>
      normalizzaRicerca([r.voce.etichetta, ...r.percorso].join(' ')).includes(q),
    );
  });

  protected scrivi(valore: string): void {
    this.testo.set(valore);
    this.attiva.set(0);
  }

  protected tasto(evento: KeyboardEvent): void {
    const n = this.risultati().length;
    if (evento.key === 'ArrowDown' || evento.key === 'ArrowUp') {
      evento.preventDefault();
      if (n > 0) {
        this.attiva.update((i) => (i + (evento.key === 'ArrowDown' ? 1 : n - 1)) % n);
        document
          .getElementById('voce-palette-' + this.attiva())
          ?.scrollIntoView({ block: 'nearest' });
      }
    } else if (evento.key === 'Enter') {
      evento.preventDefault();
      const scelta = this.risultati()[this.attiva()];
      if (scelta) {
        this.apri(scelta);
      }
    }
  }

  protected apri(r: VocePercorso): void {
    if (r.voce.rotta) {
      void this.router.navigateByUrl(r.voce.rotta);
    }
    this.ref.close();
  }
}
