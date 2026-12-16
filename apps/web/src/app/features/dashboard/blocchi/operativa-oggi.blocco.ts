import { Component, computed, inject } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { NotificheService } from '../../../core/notifiche/notifiche.service';
import { lettura } from '../dati/lettura';
import { Oggi } from '../dati/modelli';
import { StatoBloccoComponent } from '../dati/stato-blocco.component';

interface Riga {
  id: string;
  numero: number | null;
  testo: string;
  link: string;
  azione: string;
  urgente: boolean;
}

/**
 * «Operativa di oggi» (voce 1.8d, sostituisce «Da fare»): tutto ciò che aspetta un'azione, ogni riga con il permesso
 * della pagina che la risolve (lo decide il server: un conteggio assente non si mostra).
 */
@Component({
  selector: 'app-blocco-operativa-oggi',
  imports: [MatIconModule, RouterLink, StatoBloccoComponent],
  template: `
    <app-stato-blocco
      [stato]="l.stato()"
      [offline]="l.offline()"
      [aggiornatoAlle]="l.aggiornatoAlle()"
      (riprova)="l.carica()"
    />
    @if (righe().length === 0) {
      @if (l.stato() !== 'caricamento') {
        <p class="tutto-ok" data-testid="da-fare-vuoto">
          <mat-icon aria-hidden="true">check_circle</mat-icon>
          Tutto in ordine: niente da confermare, da chiudere o da leggere.
        </p>
      }
    } @else {
      <ul>
        @for (r of righe(); track r.id) {
          <li>
            <a
              [routerLink]="r.link"
              [class.urgente]="r.urgente"
              [attr.data-testid]="'oggi-' + r.id"
            >
              @if (r.numero !== null) {
                <span class="numero">{{ r.numero }}</span>
              } @else {
                <span class="numero" aria-hidden="true"><mat-icon>schedule</mat-icon></span>
              }
              <span class="testo">{{ r.testo }}</span>
              <span class="azione"
                >{{ r.azione }}<mat-icon aria-hidden="true">chevron_right</mat-icon></span
              >
            </a>
          </li>
        }
      </ul>
    }
  `,
  styles: `
    ul {
      margin: 0;
      padding: 0;
      list-style: none;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    a {
      display: flex;
      align-items: center;
      gap: 12px;
      min-height: 48px;
      padding: 6px 12px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface-container);
      color: var(--mat-sys-on-surface);
      text-decoration: none;
      transition: background-color 0.15s;
    }
    a:hover {
      background: var(--mat-sys-surface-container-high);
    }
    a.urgente {
      background: var(--app-warning-container);
      color: var(--app-on-warning-container);
    }
    a:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 2px;
    }
    .numero {
      min-width: 32px;
      font: var(--mat-sys-title-large);
      font-stretch: 88%;
      font-weight: 650;
      font-variant-numeric: tabular-nums;
      text-align: center;
    }
    .numero mat-icon {
      vertical-align: middle;
    }
    .testo {
      flex: 1;
      font: var(--mat-sys-body-medium);
    }
    .azione {
      display: flex;
      align-items: center;
      font: var(--mat-sys-label-large);
      white-space: nowrap;
    }
    .tutto-ok {
      display: flex;
      align-items: center;
      gap: 12px;
      margin: 0;
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-medium);
    }
    .tutto-ok mat-icon {
      color: var(--app-success);
    }
    @media (max-width: 480px) {
      .azione {
        font-size: 0;
      }
      .azione mat-icon {
        font-size: 24px;
      }
    }
  `,
})
export class OperativaOggiBlocco {
  private readonly notifiche = inject(NotificheService);
  protected readonly l = lettura<Oggi>('today');

  protected readonly righe = computed<Riga[]>(() => {
    const o = this.l.dati();
    const conteggi = this.notifiche.counts();
    const righe: Riga[] = [];
    const aggiungi = (
      id: string,
      n: number | null | undefined,
      uno: string,
      molti: string,
      link: string,
      azione: string,
      urgente = false,
    ) => {
      if (n) {
        righe.push({ id, numero: n, testo: n === 1 ? uno : molti, link, azione, urgente });
      }
    };
    aggiungi(
      'conferme',
      conteggi.toAcknowledge,
      'comunicazione da confermare',
      'comunicazioni da confermare',
      '/notifiche',
      'Conferma',
      true,
    );
    if (o?.myHoursToSend) {
      righe.push({
        id: 'mie-ore',
        numero: null,
        testo: 'Le ore di oggi non sono ancora inviate',
        link: '/maestranze/squadre',
        azione: 'Inserisci',
        urgente: true,
      });
    }
    aggiungi(
      'miei-compiti',
      o?.myTasksOpen,
      'compito da fare',
      'compiti da fare',
      '/maestranze/squadre',
      'Apri',
    );
    aggiungi(
      'ore',
      o?.hoursToConfirm,
      'giornata di ore da confermare',
      'giornate di ore da confermare',
      '/maestranze/squadre',
      'Conferma',
    );
    aggiungi(
      'ddt',
      o?.deliveryNotesToReview,
      'DDT da controllare',
      'DDT da controllare',
      '/materiali/ddt',
      'Controlla',
    );
    aggiungi(
      'segnalazioni',
      o?.openReports,
      'segnalazione aperta sui mezzi',
      'segnalazioni aperte sui mezzi',
      '/attrezzature/segnalazioni',
      'Apri',
    );
    aggiungi(
      'compiti',
      o?.tasksOpen,
      'compito aperto di oggi o in ritardo',
      'compiti aperti di oggi o in ritardo',
      '/rapportini/lista',
      'Apri',
    );
    aggiungi(
      'rapportini',
      o?.reportsNotClosed,
      'rapportino dei giorni scorsi da chiudere',
      'rapportini dei giorni scorsi da chiudere',
      '/rapportini/archivio',
      'Chiudi',
    );
    aggiungi(
      'notifiche',
      conteggi.unread,
      'notifica da leggere',
      'notifiche da leggere',
      '/notifiche',
      'Leggi',
    );
    return righe;
  });

  constructor() {
    void this.l.carica();
  }
}
