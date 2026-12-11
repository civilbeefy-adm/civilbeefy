import { Component, computed, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Tema, TemaService } from './tema.service';

const VOCI: { tema: Tema; label: string; icon: string }[] = [
  { tema: 'chiaro', label: 'Chiaro', icon: 'light_mode' },
  { tema: 'scuro', label: 'Scuro', icon: 'dark_mode' },
  { tema: 'sistema', label: 'Come il dispositivo', icon: 'brightness_auto' },
];

/** Pulsante con menu per scegliere tra modalità chiara, scura e automatica. */
@Component({
  selector: 'app-selettore-tema',
  imports: [MatButtonModule, MatIconModule, MatMenuModule, MatTooltipModule],
  template: `
    <button
      mat-icon-button
      [matMenuTriggerFor]="menu"
      matTooltip="Tema"
      aria-label="Scegli il tema chiaro o scuro"
      data-testid="tema"
    >
      <mat-icon>{{ icona() }}</mat-icon>
    </button>
    <mat-menu #menu="matMenu" xPosition="before">
      @for (voce of voci; track voce.tema) {
        <button
          mat-menu-item
          (click)="tema.set(voce.tema)"
          [attr.aria-pressed]="tema.tema() === voce.tema"
        >
          <mat-icon>{{ voce.icon }}</mat-icon>
          <span>{{ voce.label }}</span>
          @if (tema.tema() === voce.tema) {
            <mat-icon class="check" iconPositionEnd>check</mat-icon>
          }
        </button>
      }
    </mat-menu>
  `,
  styles: `
    .check {
      margin: 0 0 0 auto;
    }
  `,
})
export class SelettoreTemaComponent {
  readonly tema = inject(TemaService);
  readonly voci = VOCI;
  readonly icona = computed(
    () => VOCI.find((v) => v.tema === this.tema.tema())?.icon ?? 'brightness_auto',
  );
}
