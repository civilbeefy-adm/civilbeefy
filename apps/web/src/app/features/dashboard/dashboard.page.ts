import { NgComponentOutlet } from '@angular/common';
import { Component, HostListener, computed, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { AbilitazioniService } from '../../core/abilitazioni/abilitazioni.service';
import { MENU } from '../../core/layout/menu.config';
import { filtraMenu, vociNavigabili } from '../../core/layout/menu.filter';
import { apriRicercaMenu } from '../../core/layout/palette-comandi.dialog';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { BLOCCHI, bloccoVisibile } from './blocchi.registro';

/**
 * Dashboard: pagina iniziale. I blocchi mostrati dipendono dai permessi e dal piano; quelli di moduli non
 * ancora esistenti stanno in una sezione a parte, come segnaposto.
 */
@Component({
  selector: 'app-dashboard',
  imports: [MatIconModule, NgComponentOutlet],
  template: `
    <div class="page">
      <header class="hero">
        <div class="saluto">
          <h1>{{ saluto() }}{{ nome() ? ', ' + nome() : '' }}</h1>
          <span class="subtitle">{{ profile.me()?.tenant?.name ?? '' }} · {{ oggi }}</span>
        </div>
        <button type="button" class="cerca" (click)="cerca()" data-testid="dashboard-cerca">
          <mat-icon aria-hidden="true">search</mat-icon>
          <span class="etichetta">Cerca una pagina…</span>
          <kbd aria-hidden="true">Ctrl K</kbd>
          <span class="solo-lettori">Cerca una pagina, scorciatoia Ctrl K</span>
        </button>
      </header>

      <section class="griglia" aria-label="Blocchi della dashboard">
        @for (b of attivi(); track b.id; let i = $index) {
          <section class="blocco" [class]="b.dimensione" [style.--i]="i" [attr.aria-labelledby]="'blocco-' + b.id" [attr.data-testid]="'blocco-' + b.id">
            <h2 [id]="'blocco-' + b.id"><mat-icon aria-hidden="true">{{ b.icona }}</mat-icon>{{ b.titolo }}</h2>
            <ng-container *ngComponentOutlet="b.componente; inputs: b.ingressi ?? {}" />
          </section>
        }
      </section>

      @if (inArrivo().length > 0) {
        <h2 class="prossimamente">In arrivo con i prossimi moduli</h2>
        <section class="griglia" aria-label="Blocchi in arrivo">
          @for (b of inArrivo(); track b.id; let i = $index) {
            <section class="blocco segnaposto" [class]="b.dimensione" [style.--i]="i" [attr.aria-labelledby]="'blocco-' + b.id" [attr.data-testid]="'blocco-' + b.id">
              <h2 [id]="'blocco-' + b.id"><mat-icon aria-hidden="true">{{ b.icona }}</mat-icon>{{ b.titolo }}</h2>
              <ng-container *ngComponentOutlet="b.componente; inputs: b.ingressi ?? {}" />
            </section>
          }
        </section>
      }
    </div>
  `,
  styles: `
    .hero {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 16px 24px;
      margin-bottom: 24px;
      padding: 28px 24px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
      background-color: var(--mat-sys-surface-container-lowest);
      background-image:
        linear-gradient(color-mix(in srgb, var(--mat-sys-primary) 9%, transparent) 1px, transparent 1px),
        linear-gradient(90deg, color-mix(in srgb, var(--mat-sys-primary) 9%, transparent) 1px, transparent 1px);
      background-size: 24px 24px;
    }
    .saluto h1 {
      margin: 0;
      font: var(--mat-sys-headline-medium);
      font-stretch: 88%;
      font-weight: 650;
      letter-spacing: -0.01em;
    }
    .cerca {
      display: flex;
      align-items: center;
      gap: 10px;
      width: min(100%, 360px);
      min-height: 44px;
      padding: 0 14px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-surface);
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-medium);
      cursor: pointer;
      transition: border-color 0.15s;
    }
    .cerca:hover {
      border-color: var(--mat-sys-outline);
    }
    .cerca:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 2px;
    }
    .etichetta {
      flex: 1;
      text-align: left;
    }
    kbd {
      padding: 1px 6px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-extra-small);
      font: var(--mat-sys-label-small);
    }
    .solo-lettori {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }
    .griglia {
      display: grid;
      grid-template-columns: repeat(12, minmax(0, 1fr));
      gap: 16px;
    }
    .blocco {
      grid-column: span 6;
      min-width: 0;
      padding: 16px 20px 20px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface-container-lowest);
      animation: entra 480ms cubic-bezier(0.22, 1, 0.36, 1) both;
      animation-delay: calc(var(--i, 0) * 60ms);
    }
    .blocco.piccolo {
      grid-column: span 4;
    }
    .blocco.grande {
      grid-column: span 12;
    }
    .blocco.segnaposto {
      border-style: dashed;
      background: transparent;
    }
    .blocco h2 {
      display: flex;
      align-items: center;
      gap: 10px;
      margin: 0 0 16px;
      font: var(--mat-sys-title-medium);
    }
    .blocco h2 mat-icon {
      color: var(--mat-sys-primary);
    }
    .prossimamente {
      margin: 32px 0 12px;
      font: var(--mat-sys-title-small);
      color: var(--mat-sys-on-surface-variant);
    }
    @keyframes entra {
      from {
        opacity: 0;
        transform: translateY(10px);
      }
      to {
        opacity: 1;
        transform: none;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .blocco {
        animation: none;
      }
    }
    @media (max-width: 1100px) {
      .blocco.piccolo {
        grid-column: span 6;
      }
    }
    @media (max-width: 700px) {
      .hero {
        padding: 20px 16px;
      }
      .blocco,
      .blocco.piccolo,
      .blocco.grande {
        grid-column: 1 / -1;
      }
    }
  `,
})
export class DashboardPage {
  protected readonly profile = inject(ProfiloService);
  private readonly abilitazioni = inject(AbilitazioniService);
  private readonly dialog = inject(MatDialog);

  protected readonly oggi = new Date().toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
  protected readonly nome = computed(() => (this.profile.me()?.name ?? '').split(' ')[0]);
  protected readonly saluto = computed(() => {
    const ora = new Date().getHours();
    return ora < 13 ? 'Buongiorno' : ora < 18 ? 'Buon pomeriggio' : 'Buonasera';
  });

  private readonly visibili = computed(() =>
    BLOCCHI.filter((b) => bloccoVisibile(b, { permessi: this.profile.permissions(), funzionalita: this.abilitazioni.features() })),
  );
  protected readonly attivi = computed(() => this.visibili().filter((b) => !b.moduloAtteso));
  protected readonly inArrivo = computed(() => this.visibili().filter((b) => b.moduloAtteso));

  /** Scorciatoia Ctrl+K (Cmd+K su Mac) anche se il menu in uso non è la variante D. */
  @HostListener('document:keydown', ['$event'])
  protected tastiera(evento: KeyboardEvent): void {
    if (evento.key.toLowerCase() === 'k' && (evento.ctrlKey || evento.metaKey)) {
      evento.preventDefault();
      this.cerca();
    }
  }

  protected cerca(): void {
    const voci = filtraMenu(MENU, { permessi: this.profile.permissions(), funzionalita: this.abilitazioni.features() });
    apriRicercaMenu(this.dialog, vociNavigabili(voci));
  }
}
