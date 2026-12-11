import { DatePipe } from '@angular/common';
import { Component, OnDestroy, computed, inject, signal } from '@angular/core';
import { MatBadgeModule } from '@angular/material/badge';
import { MatButtonModule } from '@angular/material/button';
import { MatDividerModule } from '@angular/material/divider';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Router } from '@angular/router';
import { ETICHETTE_ANAGRAFICA } from '../../shared/etichette-anagrafica';
import { CONSOLE_BASE } from './console-base';
import { ConsoleApiService, NotificaConsole } from './console-api.service';

/** Ogni quanto la console chiede al server le nuove notifiche. */
const INTERVALLO_MS = 15_000;

/**
 * Campanella della console: avvisa «al momento» (interrogazione periodica) quando un utente con ruolo Proprietà
 * modifica i dati della propria azienda, e mostra i campi cambiati (prima → dopo) evidenziati.
 */
@Component({
  selector: 'app-notifiche-console',
  imports: [
    DatePipe,
    MatBadgeModule,
    MatButtonModule,
    MatDividerModule,
    MatIconModule,
    MatMenuModule,
  ],
  template: `
    <button
      mat-icon-button
      [matMenuTriggerFor]="pannello"
      data-testid="console-notifiche"
      [attr.aria-label]="
        nonLette() > 0 ? nonLette() + ' notifiche non lette' : 'Notifiche della console'
      "
    >
      <mat-icon
        [matBadge]="nonLette() > 0 ? nonLette() : null"
        matBadgeColor="warn"
        matBadgeSize="small"
        >notifications</mat-icon
      >
    </button>
    <mat-menu #pannello="matMenu" class="pannello-notifiche" xPosition="before">
      <div class="testa" (click)="$event.stopPropagation()" (keydown)="$event.stopPropagation()">
        <strong>Notifiche</strong>
        @if (nonLette() > 0) {
          <button mat-button (click)="tutteLette()" data-testid="notifiche-tutte-lette">
            Segna tutte come lette
          </button>
        }
      </div>
      <mat-divider />
      @for (n of elenco(); track n.id) {
        <button
          mat-menu-item
          class="avviso"
          [class.non-letta]="!n.readAt"
          (click)="apri(n)"
          data-testid="notifica-console"
        >
          <span class="riga">
            <strong>{{ n.tenantName }}</strong>
            <span class="muted">
              {{ n.actorName ?? 'Un utente' }} ha modificato i dati dell'azienda ·
              {{ n.createdAt | date: 'dd/MM/yyyy HH:mm' }}
            </span>
            <ul class="modifiche">
              @for (c of n.changes; track c.field) {
                <li data-testid="notifica-campo">
                  <span class="campo">{{ etichetta(c.field) }}</span>
                  <del>{{ c.from || 'vuoto' }}</del>
                  <mat-icon aria-hidden="true">arrow_forward</mat-icon>
                  <mark>{{ c.to || 'vuoto' }}</mark>
                </li>
              }
            </ul>
          </span>
        </button>
      } @empty {
        <p class="vuoto muted" (click)="$event.stopPropagation()">Nessuna notifica.</p>
      }
    </mat-menu>
  `,
  styles: `
    .testa {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding: 8px 16px;
    }
    .vuoto {
      padding: 16px;
      margin: 0;
    }
    .avviso {
      height: auto;
      min-height: 0;
      padding-block: 10px;
      white-space: normal;
      border-left: 4px solid transparent;
    }
    .non-letta {
      border-left-color: var(--mat-sys-tertiary);
      background: var(--mat-sys-surface-container-high);
    }
    .riga {
      display: flex;
      flex-direction: column;
      gap: 4px;
      max-width: 420px;
    }
    .modifiche {
      list-style: none;
      margin: 4px 0 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .modifiche li {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
      font: var(--mat-sys-body-small);
    }
    .campo {
      font-weight: 600;
    }
    .modifiche mat-icon {
      font-size: 16px;
      width: 16px;
      height: 16px;
      margin: 0;
    }
    del {
      color: var(--mat-sys-on-surface-variant);
    }
    mark {
      padding: 0 4px;
      border-radius: var(--mat-sys-corner-extra-small);
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
    }
  `,
})
export class NotificheConsoleComponent implements OnDestroy {
  private readonly api = inject(ConsoleApiService);
  private readonly snack = inject(MatSnackBar);
  private readonly router = inject(Router);
  private readonly base = inject(CONSOLE_BASE);

  readonly elenco = signal<NotificaConsole[]>([]);
  readonly nonLette = computed(() => this.elenco().filter((n) => !n.readAt).length);
  private noti = new Set<string>();
  private primo = true;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    void this.aggiorna();
    this.timer = setInterval(() => void this.aggiorna(), INTERVALLO_MS);
  }

  ngOnDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
    }
  }

  etichetta(campo: string): string {
    return ETICHETTE_ANAGRAFICA[campo] ?? campo;
  }

  async aggiorna(): Promise<void> {
    try {
      const { items } = await this.api.notifications();
      this.elenco.set(items);
      // Dal secondo giro in poi, una notifica non letta mai vista prima si annuncia subito.
      const nuove = items.filter((n) => !n.readAt && !this.noti.has(n.id));
      if (!this.primo && nuove.length > 0) {
        const n = nuove[0];
        this.snack
          .open(
            `${n.tenantName} ha modificato i propri dati (${n.changes.map((c) => this.etichetta(c.field)).join(', ')})`,
            'Apri',
            { duration: 10000 },
          )
          .onAction()
          .subscribe(() => void this.apri(n));
      }
      items.filter((n) => !n.readAt).forEach((n) => this.noti.add(n.id));
      this.primo = false;
    } catch {
      // Rete assente o sessione scaduta: la guardia della console gestisce il login, qui si riprova al giro dopo.
    }
  }

  async apri(n: NotificaConsole): Promise<void> {
    await this.router.navigate([this.base, 'aziende', n.tenantId]);
    if (!n.readAt) {
      await this.api.markNotificationRead(n.id).catch(() => undefined);
      await this.aggiorna();
    }
  }

  async tutteLette(): Promise<void> {
    await this.api.markAllNotificationsRead().catch(() => undefined);
    await this.aggiorna();
  }
}
