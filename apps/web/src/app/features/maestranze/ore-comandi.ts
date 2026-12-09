import { Component, computed, input, model } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { CampoDataComponent } from '../../shared/campo-data.component';
import { giornoIso } from './ore.service';

const FORMATO_GIORNO = new Intl.DateTimeFormat('it-IT', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});

/** Ore con la virgola e senza zeri inutili: 7,5 · 8. */
export function formatoOre(n: number | null | undefined): string {
  return n == null ? '–' : n.toLocaleString('it-IT', { maximumFractionDigits: 2 });
}

/** Giorno della pagina delle ore: frecce ‹ › e selettore; non va oltre `massimo` (di solito oggi). */
@Component({
  selector: 'app-scelta-giorno',
  imports: [MatButtonModule, MatIconModule, CampoDataComponent],
  template: `
    <div class="giorno">
      <button mat-icon-button type="button" (click)="sposta(-1)" aria-label="Giorno precedente">
        <mat-icon>chevron_left</mat-icon>
      </button>
      <div class="testo" aria-live="polite">
        <strong>{{ etichetta() }}</strong>
        @if (relativo()) {
          <span>{{ relativo() }}</span>
        }
      </div>
      <button
        mat-icon-button
        type="button"
        (click)="sposta(1)"
        [disabled]="!!massimo() && giorno() >= massimo()!"
        aria-label="Giorno successivo"
      >
        <mat-icon>chevron_right</mat-icon>
      </button>
      @if (conCalendario()) {
        <app-campo-data class="calendario" etichetta="Vai al giorno" [(valore)]="giorno" />
      }
    </div>
  `,
  styles: `
    .giorno {
      display: flex;
      align-items: center;
      gap: 4px;
      flex-wrap: wrap;
    }
    .testo {
      display: flex;
      flex-direction: column;
      align-items: center;
      min-width: 190px;
      text-align: center;
    }
    strong {
      font: var(--mat-sys-title-medium);
    }
    strong::first-letter {
      text-transform: uppercase;
    }
    span {
      font: var(--mat-sys-label-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .calendario {
      width: 190px;
      margin-left: 12px;
    }
  `,
})
export class SceltaGiornoComponent {
  readonly giorno = model.required<string>();
  readonly massimo = input<string | null>(null);
  readonly conCalendario = input(false);

  protected readonly etichetta = computed(() =>
    FORMATO_GIORNO.format(new Date(`${this.giorno()}T12:00:00`)),
  );
  protected readonly relativo = computed(() => {
    const oggi = giornoIso();
    if (this.giorno() === oggi) {
      return 'Oggi';
    }
    return this.giorno() === giornoIso(oggi, -1) ? 'Ieri' : '';
  });

  protected sposta(giorni: number): void {
    const nuovo = giornoIso(this.giorno(), giorni);
    const max = this.massimo();
    this.giorno.set(max && nuovo > max ? max : nuovo);
  }
}

/** Ore con i pulsanti − e + (mezz'ora alla volta), da 0 a 24. `grande` per il telefono dell'operaio. */
@Component({
  selector: 'app-contaore',
  imports: [MatButtonModule, MatIconModule],
  template: `
    <div class="contaore" [class.grande]="grande()" role="group" [attr.aria-label]="etichetta()">
      <button
        mat-icon-button
        type="button"
        (click)="cambia(-0.5)"
        [disabled]="disabilitato() || (valore() ?? 0) <= 0"
        [attr.aria-label]="'Togli mezz\\'ora a ' + etichetta()"
      >
        <mat-icon>remove</mat-icon>
      </button>
      <output class="numero" [attr.aria-label]="etichetta() + ': ' + testo()">
        {{ testo() }}<small>h</small>
      </output>
      <button
        mat-icon-button
        type="button"
        (click)="cambia(0.5)"
        [disabled]="disabilitato() || (valore() ?? 0) >= 24"
        [attr.aria-label]="'Aggiungi mezz\\'ora a ' + etichetta()"
      >
        <mat-icon>add</mat-icon>
      </button>
    </div>
  `,
  styles: `
    .contaore {
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
    .numero {
      min-width: 56px;
      text-align: center;
      font: var(--mat-sys-title-large);
      font-variant-numeric: tabular-nums;
    }
    small {
      margin-left: 2px;
      font: var(--mat-sys-label-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .grande {
      gap: 16px;
    }
    .grande button {
      --mat-icon-button-state-layer-size: 64px;
      width: 64px;
      height: 64px;
      border: 1px solid var(--mat-sys-outline-variant);
    }
    .grande .numero {
      min-width: 140px;
      font: var(--mat-sys-display-large);
      letter-spacing: -0.02em;
    }
    .grande small {
      font: var(--mat-sys-title-medium);
    }
  `,
})
export class ContaoreComponent {
  readonly valore = model<number | null>(null);
  readonly etichetta = input('Ore');
  readonly grande = input(false);
  readonly disabilitato = input(false);

  protected readonly testo = computed(() => formatoOre(this.valore() ?? 0));

  protected cambia(delta: number): void {
    this.valore.set(Math.min(24, Math.max(0, (this.valore() ?? 0) + delta)));
  }
}
