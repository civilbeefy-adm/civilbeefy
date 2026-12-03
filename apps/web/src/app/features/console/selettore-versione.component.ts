import { Component, inject } from '@angular/core';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { Router } from '@angular/router';
import { CONSOLE_BASE } from './console-base';

/** Le tre cornici in prova, con il prefisso a cui rispondono. */
const VERSIONI = [
  { base: '/console', etichetta: 'Attuale', titolo: 'Cornice attuale' },
  { base: '/console/versione1', etichetta: 'V1', titolo: 'Versione 1: barra laterale' },
  { base: '/console/versione2', etichetta: 'V2', titolo: 'Versione 2: intestazione a schede' },
] as const;

/**
 * Tre piccoli pulsanti per passare da una cornice all'altra restando sulla stessa pagina.
 * Provvisorio: sparisce quando se ne sceglie una.
 */
@Component({
  selector: 'app-selettore-versione',
  imports: [MatButtonToggleModule],
  template: `
    <mat-button-toggle-group
      class="versioni"
      hideSingleSelectionIndicator
      [value]="base"
      (change)="vai($event.value)"
      aria-label="Versione della console"
    >
      @for (v of versioni; track v.base) {
        <mat-button-toggle
          [value]="v.base"
          [title]="v.titolo"
          [attr.data-testid]="'versione-' + v.etichetta"
          >{{ v.etichetta }}</mat-button-toggle
        >
      }
    </mat-button-toggle-group>
  `,
  styles: `
    .versioni {
      --mat-button-toggle-height: 28px;
      --mat-button-toggle-label-text-size: 12px;
      --mat-button-toggle-label-text-weight: 600;
      --mat-button-toggle-legacy-height: 28px;
    }
    .versioni ::ng-deep .mat-button-toggle-label-content {
      line-height: 28px;
      padding: 0 10px;
    }
  `,
})
export class SelettoreVersioneComponent {
  readonly base = inject(CONSOLE_BASE);
  private readonly router = inject(Router);
  readonly versioni = VERSIONI;

  vai(nuovaBase: string): void {
    const resto = this.router.url.slice(this.base.length);
    void this.router.navigateByUrl(nuovaBase + resto);
  }
}
