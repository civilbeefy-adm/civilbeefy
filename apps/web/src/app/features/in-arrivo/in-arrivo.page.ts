import { Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { ActivatedRoute, RouterLink } from '@angular/router';

/** Segnaposto per le voci di menu i cui moduli non esistono ancora (si arriva solo da un indirizzo diretto). */
@Component({
  selector: 'app-in-arrivo',
  imports: [MatButtonModule, MatIconModule, RouterLink],
  template: `
    <div class="page">
      <div class="page-header">
        <h1>{{ titolo }}</h1>
      </div>
      <section class="contenuto" data-testid="in-arrivo">
        <span class="icona" aria-hidden="true"><mat-icon>construction</mat-icon></span>
        <h2>Questa sezione non è ancora disponibile</h2>
        <p>
          Stiamo lavorando a «{{ titolo }}». Quando sarà pronta comparirà nel menu, senza bisogno di
          fare nulla.
        </p>
        <a mat-flat-button routerLink="/">Torna alla home</a>
      </section>
    </div>
  `,
  styles: `
    .contenuto {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 8px;
      max-width: 520px;
      padding: 24px 0;
    }
    .icona {
      display: grid;
      place-items: center;
      width: 48px;
      height: 48px;
      margin-bottom: 8px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
    }
    h2 {
      margin: 0;
      font: var(--mat-sys-title-large);
    }
    p {
      margin: 0 0 16px;
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-large);
    }
  `,
})
export class InArrivoPage {
  readonly titolo: string = inject(ActivatedRoute).snapshot.data['titolo'] ?? '';
}
