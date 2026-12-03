import { Component, inject } from '@angular/core';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { ActivatedRoute } from '@angular/router';

/** Segnaposto per le voci di menu i cui moduli non esistono ancora. */
@Component({
  selector: 'app-in-arrivo',
  imports: [MatCardModule, MatIconModule],
  template: `
    <div class="page">
      <div class="page-header">
        <h1>{{ titolo }}</h1>
      </div>
      <mat-card>
        <mat-card-content class="contenuto" data-testid="in-arrivo">
          <mat-icon aria-hidden="true">schedule</mat-icon>
          <span>In arrivo</span>
        </mat-card-content>
      </mat-card>
    </div>
  `,
  styles: `
    .contenuto {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 24px 16px;
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-title-medium);
    }
  `,
})
export class InArrivoPage {
  readonly titolo: string = inject(ActivatedRoute).snapshot.data['titolo'] ?? '';
}
