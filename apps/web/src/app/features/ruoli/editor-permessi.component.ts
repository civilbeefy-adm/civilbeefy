import { ChangeDetectionStrategy, Component, computed, input, model } from '@angular/core';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatTooltipModule } from '@angular/material/tooltip';
import {
  ETICHETTE_LIVELLO,
  LIVELLI,
  abilitato,
  imposta,
  raggruppa,
  richiestoDaAltri,
  visibili,
} from './permessi-editor';
import { PermessoConcedibile } from './ruoli.service';

/**
 * Editor dei permessi di un ruolo: raggruppati per modulo e livello, a partire dal catalogo. Scegliere un permesso
 * seleziona anche quelli che implica («modificare» → «vedere»); togliere «vedere» toglie anche «modificare».
 * In sola lettura (ruolo di sistema) le caselle sono disattivate. Solo componenti Material, colori di sistema.
 */
@Component({
  selector: 'app-editor-permessi',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatCheckboxModule, MatTooltipModule],
  template: `
    @for (gruppo of gruppi(); track gruppo.module) {
      <section class="modulo" [attr.aria-label]="'Modulo ' + gruppo.module">
        <h3>{{ gruppo.module }}</h3>
        @for (livello of livelli; track livello) {
          @if (perLivello(gruppo.permessi, livello).length) {
            <div class="livello">
              <span class="livello-nome">{{ etichettaLivello[livello] }}</span>
              <div class="caselle">
                @for (p of perLivello(gruppo.permessi, livello); track p.code) {
                  <mat-checkbox
                    [checked]="value().has(p.code)"
                    [disabled]="soloLettura() || !abilita(p) || obbligato(p)"
                    (change)="cambia(p, $event.checked)"
                    [matTooltip]="suggerimento(p)"
                    [attr.data-testid]="'perm-' + p.code"
                  >
                    {{ p.label }}
                    @if (p.interfaceOnly) {
                      <span class="nota">solo menu</span>
                    }
                  </mat-checkbox>
                }
              </div>
            </div>
          }
        }
      </section>
    }
    @if (gruppi().length === 0) {
      <p class="muted">Nessun permesso disponibile.</p>
    }
  `,
  styles: `
    .modulo {
      padding: 8px 0 12px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    h3 {
      margin: 0 0 4px;
      font: var(--mat-sys-title-small);
      text-transform: capitalize;
    }
    .livello {
      display: grid;
      grid-template-columns: 110px 1fr;
      gap: 8px;
      align-items: start;
    }
    .livello-nome {
      padding-top: 10px;
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-label-medium);
    }
    .caselle {
      display: flex;
      flex-direction: column;
    }
    .nota {
      margin-left: 6px;
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-label-small);
    }
    .muted {
      color: var(--mat-sys-on-surface-variant);
    }
  `,
})
export class EditorPermessi {
  /** Catalogo con la concedibilità (GET /api/roles/permissions). */
  readonly permessi = input.required<PermessoConcedibile[]>();
  /** Codici selezionati. */
  readonly value = model<ReadonlySet<string>>(new Set());
  readonly soloLettura = input(false);

  readonly livelli = LIVELLI;
  readonly etichettaLivello = ETICHETTE_LIVELLO;

  /** In sola lettura si vedono tutti i permessi del ruolo, compresi quelli che il piano oggi esclude. */
  readonly gruppi = computed(() => raggruppa(visibili(this.permessi(), this.value())));

  perLivello(permessi: PermessoConcedibile[], livello: string): PermessoConcedibile[] {
    return permessi.filter((p) => p.level === livello);
  }

  abilita(p: PermessoConcedibile): boolean {
    return abilitato(p, this.value(), this.permessi());
  }

  /** Selezionato perché lo richiede un altro permesso scelto: si toglie togliendo quello. */
  obbligato(p: PermessoConcedibile): boolean {
    return this.value().has(p.code) && richiestoDaAltri(p.code, this.value(), this.permessi());
  }

  cambia(p: PermessoConcedibile, attivo: boolean): void {
    this.value.set(imposta(this.value(), p.code, attivo, this.permessi()));
  }

  suggerimento(p: PermessoConcedibile): string {
    if (this.obbligato(p)) {
      return 'Richiesto da un altro permesso scelto';
    }
    if (!this.value().has(p.code) && !this.abilita(p)) {
      return p.reason ? `Non concedibile: ${p.reason}` : 'Non concedibile';
    }
    return '';
  }
}
