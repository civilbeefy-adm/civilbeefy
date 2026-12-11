import { Component, computed, inject } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { AbilitazioniService } from '../../../core/abilitazioni/abilitazioni.service';
import { NotificheService } from '../../../core/notifiche/notifiche.service';
import { ProfiloService } from '../../../core/profilo/profilo.service';

interface Accesso {
  rotta: string;
  titolo: string;
  descrizione: string;
  icona: string;
  conteggio?: number;
}

/** Collegamenti alle pagine di lavoro, filtrati per permesso e piano. */
@Component({
  selector: 'app-blocco-accessi-rapidi',
  imports: [MatIconModule, RouterLink],
  template: `
    <nav aria-label="Accessi rapidi">
      @for (a of accessi(); track a.rotta) {
        <a [routerLink]="a.rotta" class="accesso">
          <span class="icona esagono" aria-hidden="true"
            ><mat-icon>{{ a.icona }}</mat-icon></span
          >
          <span class="testo">
            <span class="titolo">{{ a.titolo }}</span>
            <span class="descrizione">{{ a.descrizione }}</span>
          </span>
          @if (a.conteggio) {
            <span class="conteggio" aria-hidden="true">{{ a.conteggio }}</span>
          }
          <mat-icon class="freccia" aria-hidden="true">chevron_right</mat-icon>
        </a>
      }
    </nav>
  `,
  styles: `
    nav {
      display: flex;
      flex-direction: column;
    }
    .accesso {
      display: flex;
      align-items: center;
      gap: 16px;
      min-height: 48px;
      padding: 10px 4px;
      color: inherit;
      text-decoration: none;
      border-radius: var(--mat-sys-corner-medium);
      transition: background 0.15s;
    }
    .accesso + .accesso {
      border-top: 1px solid var(--mat-sys-outline-variant);
    }
    .accesso:hover {
      background: var(--mat-sys-surface-container-low);
    }
    .accesso:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: -2px;
    }
    .icona {
      display: grid;
      place-items: center;
      flex: none;
      width: 44px;
      height: 44px;
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
    }
    .testo {
      display: flex;
      flex-direction: column;
      flex: 1;
      min-width: 0;
    }
    .titolo {
      font: var(--mat-sys-title-medium);
    }
    .descrizione {
      font: var(--mat-sys-body-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .conteggio {
      min-width: 24px;
      padding: 2px 8px;
      border-radius: 12px;
      text-align: center;
      font: var(--mat-sys-label-large);
      font-variant-numeric: tabular-nums;
      background: var(--mat-sys-tertiary);
      color: var(--mat-sys-on-tertiary);
    }
    .freccia {
      flex: none;
      color: var(--mat-sys-on-surface-variant);
    }
  `,
})
export class AccessiRapidiBlocco {
  private readonly profilo = inject(ProfiloService);
  private readonly notifiche = inject(NotificheService);
  private readonly abilitazioni = inject(AbilitazioniService);

  protected readonly accessi = computed<Accesso[]>(() => {
    const unread = this.notifiche.counts().unread;
    const elenco: Accesso[] = [
      {
        rotta: '/notifiche',
        titolo: 'Notifiche',
        descrizione: unread > 0 ? `${unread} da leggere` : 'Nessuna notifica da leggere',
        icona: 'notifications',
        conteggio: unread,
      },
    ];
    if (this.profilo.permissions().has('notifications:send')) {
      elenco.push({
        rotta: '/comunicazioni',
        titolo: 'Comunicazioni',
        descrizione: 'Avvisi ai dipendenti e presa visione',
        icona: 'campaign',
      });
    }
    if (
      this.profilo.permissions().has('assistant:use') &&
      this.abilitazioni.features().has('aiAssistant')
    ) {
      elenco.push({
        rotta: '/assistente',
        titolo: 'Assistente',
        descrizione: "Chiedi aiuto all'assistente",
        icona: 'smart_toy',
      });
    }
    return elenco;
  });
}
