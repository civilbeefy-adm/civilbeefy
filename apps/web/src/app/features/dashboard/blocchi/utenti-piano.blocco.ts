import { Component, computed, inject } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { AbilitazioniService } from '../../../core/abilitazioni/abilitazioni.service';
import { IndicatoreComponent } from '../indicatore.component';

/** Piano dell'azienda e utenti massimi, per chi gestisce gli utenti. */
@Component({
  selector: 'app-blocco-utenti-piano',
  imports: [IndicatoreComponent, MatIconModule, RouterLink],
  template: `
    <div class="indicatori">
      <app-indicatore etichetta="Utenti massimi" [valore]="massimo()" />
      <div class="piano">
        <span class="etichetta">Piano</span>
        <span class="nome">{{ piano() }}</span>
        @if (validita()) {
          <span class="nota">valido fino al {{ validita() }}</span>
        }
      </div>
    </div>
    <a routerLink="/utenti" class="collegamento"
      >Gestisci gli utenti<mat-icon aria-hidden="true">chevron_right</mat-icon></a
    >
  `,
  styles: `
    .indicatori {
      display: flex;
      flex-wrap: wrap;
      gap: 24px 40px;
      margin-bottom: 12px;
    }
    .piano {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .etichetta {
      font: var(--mat-sys-label-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .nome {
      font: var(--mat-sys-headline-medium);
      font-stretch: 88%;
      font-weight: 650;
      text-transform: capitalize;
    }
    .nota {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .collegamento {
      display: inline-flex;
      align-items: center;
      font: var(--mat-sys-label-large);
    }
  `,
})
export class UtentiPianoBlocco {
  private readonly abilitazioni = inject(AbilitazioniService);
  protected readonly massimo = computed(() => this.abilitazioni.entitlements()?.maxUsers ?? null);
  protected readonly piano = computed(() => this.abilitazioni.entitlements()?.plan ?? '—');
  protected readonly validita = computed(() => {
    const fino = this.abilitazioni.entitlements()?.validUntil;
    return fino ? new Date(fino).toLocaleDateString('it-IT') : '';
  });
}
