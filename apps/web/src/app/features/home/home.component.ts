import { Component, computed, inject } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { AbilitazioniService } from '../../core/abilitazioni/abilitazioni.service';
import { NotificheService } from '../../core/notifiche/notifiche.service';
import { ProfiloService } from '../../core/profilo/profilo.service';

/** Pagina iniziale: saluto, comunicazioni da confermare, accessi rapidi. */
@Component({
  selector: 'app-home',
  imports: [RouterLink, MatIconModule],
  template: `
    <div class="page">
      <div class="page-header hero">
        <div>
          <h1>{{ greeting() }}{{ firstName() ? ', ' + firstName() : '' }}</h1>
          <span class="subtitle">{{ profile.me()?.tenant?.name ?? '' }} · {{ oggi }}</span>
        </div>
      </div>

      @if (notifications.counts().toAcknowledge > 0) {
        <a class="banner warn" routerLink="/notifiche" data-testid="ack-banner">
          <mat-icon>assignment_late</mat-icon>
          <span>
            Hai {{ notifications.counts().toAcknowledge }} comunicazion{{ notifications.counts().toAcknowledge === 1 ? 'e' : 'i' }}
            da confermare
          </span>
          <span class="azione">Conferma ora<mat-icon aria-hidden="true">chevron_right</mat-icon></span>
        </a>
      }

      <section aria-labelledby="accessi-titolo">
        <h2 id="accessi-titolo" class="sezione">Accessi rapidi</h2>
        <nav class="accessi" aria-labelledby="accessi-titolo">
          <a routerLink="/notifiche" class="accesso">
            <span class="icona esagono" aria-hidden="true"><mat-icon>notifications</mat-icon></span>
            <span class="testo">
              <span class="titolo">Notifiche</span>
              <span class="descrizione">
                @if (notifications.counts().unread > 0) {
                  {{ notifications.counts().unread }} da leggere
                } @else {
                  Nessuna notifica da leggere
                }
              </span>
            </span>
            @if (notifications.counts().unread > 0) {
              <span class="conteggio" aria-hidden="true">{{ notifications.counts().unread }}</span>
            }
            <mat-icon class="freccia" aria-hidden="true">chevron_right</mat-icon>
          </a>
          @if (can('notifications:send')) {
            <a routerLink="/comunicazioni" class="accesso">
              <span class="icona esagono" aria-hidden="true"><mat-icon>campaign</mat-icon></span>
              <span class="testo">
                <span class="titolo">Comunicazioni</span>
                <span class="descrizione">Avvisi ai dipendenti e presa visione</span>
              </span>
              <mat-icon class="freccia" aria-hidden="true">chevron_right</mat-icon>
            </a>
          }
          @if (can('assistant:use') && entitlements.features().has('aiAssistant')) {
            <a routerLink="/assistente" class="accesso">
              <span class="icona esagono" aria-hidden="true"><mat-icon>smart_toy</mat-icon></span>
              <span class="testo">
                <span class="titolo">Assistente</span>
                <span class="descrizione">Chiedi aiuto all'assistente</span>
              </span>
              <mat-icon class="freccia" aria-hidden="true">chevron_right</mat-icon>
            </a>
          }
        </nav>
      </section>
    </div>
  `,
  styles: `
    /* Fascia di benvenuto: carta millimetrata da disegno tecnico, nei colori del tema. */
    .hero {
      padding: 28px 24px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
      background-color: var(--mat-sys-surface-container-lowest);
      background-image:
        linear-gradient(color-mix(in srgb, var(--mat-sys-primary) 9%, transparent) 1px, transparent 1px),
        linear-gradient(90deg, color-mix(in srgb, var(--mat-sys-primary) 9%, transparent) 1px, transparent 1px);
      background-size: 24px 24px;
    }
    .banner {
      text-decoration: none;
    }
    .azione {
      display: flex;
      align-items: center;
      margin-left: auto;
      font: var(--mat-sys-label-large);
      white-space: nowrap;
    }
    .sezione {
      font: var(--mat-sys-title-small);
      color: var(--mat-sys-on-surface-variant);
      margin: 32px 0 8px;
    }
    /* Un'unica superficie con righe separate: le voci sono dello stesso tipo, non card equivalenti. */
    .accessi {
      display: flex;
      flex-direction: column;
      max-width: 720px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface-container-lowest);
      overflow: hidden;
    }
    .accesso {
      display: flex;
      align-items: center;
      gap: 16px;
      padding: 14px 16px;
      min-height: 48px;
      color: inherit;
      text-decoration: none;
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
export class HomeComponent {
  readonly profile = inject(ProfiloService);
  readonly notifications = inject(NotificheService);
  readonly entitlements = inject(AbilitazioniService);

  readonly oggi = new Date().toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
  readonly firstName = computed(() => (this.profile.me()?.name ?? '').split(' ')[0]);
  readonly greeting = computed(() => {
    const hour = new Date().getHours();
    return hour < 13 ? 'Buongiorno' : hour < 18 ? 'Buon pomeriggio' : 'Buonasera';
  });

  can(permission: string): boolean {
    return this.profile.permissions().has(permission);
  }
}
