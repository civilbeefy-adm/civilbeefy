import { ChangeDetectionStrategy, Component, computed, input, model } from '@angular/core';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { MatTooltipModule } from '@angular/material/tooltip';
import { permessiInOrdineDiMenu } from '../../core/layout/menu.config';
import { Riga, abilitato, imposta, raggruppa, richiestoDaAltri, visibili } from './permessi-editor';
import { PermessoConcedibile } from './ruoli.service';

/**
 * Editor dei permessi di un ruolo: una sezione per modulo del menu e una riga per voce. La casella dice se il ruolo
 * la vede; accanto, la scelta tra Consultazione e Modifica (modificare implica consultare). I permessi senza una
 * coppia «vedere/modificare» sono una semplice casella. Togliere la casella toglie anche la modifica.
 * In sola lettura (ruolo di sistema) tutto è disattivato. Solo componenti Material, colori di sistema.
 */
@Component({
  selector: 'app-editor-permessi',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatCheckboxModule, MatFormFieldModule, MatSelectModule, MatTooltipModule],
  template: `
    @for (gruppo of gruppi(); track gruppo.module) {
      <section class="modulo" [attr.aria-label]="'Modulo ' + gruppo.module">
        <h3>{{ gruppo.module }}</h3>
        @for (riga of gruppo.righe; track riga.principale.code) {
          <div class="riga">
            <mat-checkbox
              [checked]="value().has(riga.principale.code)"
              [disabled]="soloLettura() || !abilita(riga.principale) || obbligato(riga)"
              (change)="spunta(riga.principale, $event.checked)"
              [matTooltip]="suggerimento(riga.principale, riga)"
              [attr.data-testid]="'perm-' + riga.principale.code"
            >
              {{ riga.principale.label }}
              @if (riga.principale.interfaceOnly && !riga.modificare) {
                <span class="nota">solo menu</span>
              }
            </mat-checkbox>
            @if (riga.modificare; as modifica) {
              <mat-form-field class="livello" appearance="outline" subscriptSizing="dynamic">
                <mat-select
                  [value]="livello(riga)"
                  [disabled]="soloLettura() || !value().has(riga.principale.code)"
                  (selectionChange)="scegli(modifica, $event.value)"
                  aria-label="Cosa può fare"
                  [attr.data-testid]="'livello-' + riga.principale.code"
                >
                  <mat-option value="view">Consultazione</mat-option>
                  <mat-option
                    value="edit"
                    [disabled]="!value().has(modifica.code) && !abilita(modifica)"
                  >
                    Modifica
                  </mat-option>
                </mat-select>
              </mat-form-field>
            }
          </div>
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
    }
    h3::first-letter {
      text-transform: uppercase;
    }
    .riga {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 190px;
      gap: 8px;
      align-items: center;
      min-height: 44px;
    }
    .livello {
      --mat-form-field-container-height: 36px;
      --mat-form-field-container-vertical-padding: 6px;
      width: 100%;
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

  private readonly ordineMenu = permessiInOrdineDiMenu();

  /** In sola lettura si vedono tutti i permessi del ruolo, compresi quelli che il piano oggi esclude. */
  readonly gruppi = computed(() =>
    raggruppa(visibili(this.permessi(), this.value()), this.ordineMenu),
  );

  abilita(p: PermessoConcedibile): boolean {
    return abilitato(p, this.value(), this.permessi());
  }

  /**
   * Una casella da sola è selezionata perché la richiede un altro permesso: si toglie togliendo quello. Con la scelta
   * Consultazione/Modifica non vale: togliere la casella toglie anche la modifica.
   */
  obbligato(riga: Riga): boolean {
    return (
      !riga.modificare &&
      this.value().has(riga.principale.code) &&
      richiestoDaAltri(riga.principale.code, this.value(), this.permessi())
    );
  }

  livello(riga: Riga): 'view' | 'edit' {
    return riga.modificare && this.value().has(riga.modificare.code) ? 'edit' : 'view';
  }

  spunta(p: PermessoConcedibile, attivo: boolean): void {
    this.value.set(imposta(this.value(), p.code, attivo, this.permessi()));
  }

  /** Modifica: aggiunge «modificare» (e «vedere»); Consultazione: toglie solo «modificare». */
  scegli(modifica: PermessoConcedibile, livello: 'view' | 'edit'): void {
    this.value.set(imposta(this.value(), modifica.code, livello === 'edit', this.permessi()));
  }

  suggerimento(p: PermessoConcedibile, riga: Riga): string {
    if (this.obbligato(riga)) {
      return 'Richiesto da un altro permesso scelto';
    }
    if (!this.value().has(p.code) && !this.abilita(p)) {
      return p.reason ? `Non concedibile: ${p.reason}` : 'Non concedibile';
    }
    return '';
  }
}
