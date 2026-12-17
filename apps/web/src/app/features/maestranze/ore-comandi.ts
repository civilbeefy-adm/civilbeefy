import { Component, computed, input, model } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatChipsModule } from '@angular/material/chips';
import { MatIconModule } from '@angular/material/icon';
import { CampoDataComponent } from '../../shared/campo-data.component';
import { MOTIVI_CIG, MotivoCig, giornoIso } from './ore.service';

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
    <div class="giorno" [class.centrato]="centrato()">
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
    .giorno.centrato {
      justify-content: center;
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
  /** Giorno al centro della pagina (Gestione squadre, voce 1.12u). */
  readonly centrato = input(false);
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
        [attr.aria-label]="'Togli mezz’ora a ' + etichetta()"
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
        [attr.aria-label]="'Aggiungi mezz’ora a ' + etichetta()"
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

/**
 * Cassa integrazione proposta dall'operaio o dal caposquadra (voce 1.12e): ore con − e + e, se sono più di zero,
 * il motivo da scegliere (obbligatorio). Il motivo mancante è segnalato con il testo, non solo con il colore.
 */
@Component({
  selector: 'app-cassa-integrazione',
  imports: [ContaoreComponent, MatChipsModule, MatIconModule],
  template: `
    <div class="cig" role="group" [attr.aria-label]="etichetta()">
      <div class="testa">
        <span class="titolo"
          ><mat-icon aria-hidden="true">umbrella</mat-icon>{{ etichetta() }}</span
        >
        <app-contaore
          [etichetta]="etichetta()"
          [disabilitato]="disabilitato()"
          [valore]="ore()"
          (valoreChange)="ore.set($event)"
        />
      </div>
      @if ((ore() ?? 0) > 0) {
        <mat-chip-listbox
          class="motivi"
          [attr.aria-label]="'Motivo di ' + etichetta().toLowerCase()"
          [disabled]="disabilitato()"
          [value]="motivo()"
          (change)="motivo.set($event.value ?? null)"
        >
          @for (m of motivi; track m.valore) {
            <mat-chip-option [value]="m.valore"
              ><mat-icon matChipAvatar aria-hidden="true">{{ m.icona }}</mat-icon
              >{{ m.etichetta }}</mat-chip-option
            >
          }
        </mat-chip-listbox>
        @if (!motivo()) {
          <p class="manca" role="status">
            <mat-icon aria-hidden="true">error_outline</mat-icon>Scegli il motivo
          </p>
        }
      }
    </div>
  `,
  styles: `
    .cig {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .testa {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;
    }
    .titolo {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font: var(--mat-sys-title-small);
    }
    .titolo mat-icon {
      color: var(--mat-sys-on-surface-variant);
    }
    .manca {
      display: flex;
      align-items: center;
      gap: 6px;
      margin: 0;
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-error);
    }
    .manca mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
  `,
})
export class CassaIntegrazioneComponent {
  readonly ore = model<number | null>(0);
  readonly motivo = model<MotivoCig | null>(null);
  readonly etichetta = input('Cassa integrazione');
  readonly disabilitato = input(false);

  protected readonly motivi = MOTIVI_CIG;
}

/** Vero se ci sono ore di cassa integrazione senza motivo: non si salva finché non è scelto. */
export function motivoMancante(ore: number | null | undefined, motivo: MotivoCig | null): boolean {
  return (ore ?? 0) > 0 && !motivo;
}

/** Vero se ore lavorate e cassa integrazione insieme superano 24: il server le rifiuterebbe. */
export function oltreLaGiornata(
  ore: number | null | undefined,
  cig: number | null | undefined,
): boolean {
  return (ore ?? 0) + (cig ?? 0) > 24;
}
