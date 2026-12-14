import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTableModule } from '@angular/material/table';
import { MatTooltipModule } from '@angular/material/tooltip';
import { RouterLink } from '@angular/router';
import { euro } from '../../shared/euro';
import { ConsoleApiService, RigaScadenza } from './console-api.service';
import { CONSOLE_BASE } from './console-base';
import { dayLabel, DUE_STATE_LABELS, monthLabel } from './console-labels';
import { StatoScadenzaComponent } from './stato-scadenza.component';

type Vista = 'open' | 'month';

/** `yyyy-MM` del mese indicato spostato di `delta` mesi. */
export function meseSpostato(mese: string, delta: number): string {
  const [y, m] = mese.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** Mese corrente nell'ora locale (non in UTC: a mezzanotte cambierebbe mese in anticipo). */
function meseCorrente(): string {
  const oggi = new Date();
  return meseSpostato(`${oggi.getFullYear()}-${oggi.getMonth() + 1}`, 0);
}

/**
 * Pagamenti di tutte le aziende (voce 1.5): le scadenze ancora da incassare, oppure quelle di un mese,
 * con il filtro per stato. Incassi e correzioni si fanno dalla scheda Economia dell'azienda.
 */
@Component({
  selector: 'app-console-pagamenti',
  imports: [
    FormsModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MatSelectModule,
    MatTableModule,
    MatTooltipModule,
    RouterLink,
    StatoScadenzaComponent,
  ],
  template: `
    <div class="page">
      <div class="page-header">
        <h1>Pagamenti</h1>
        <span class="spacer"></span>
        <button
          mat-stroked-button
          (click)="generate()"
          [disabled]="busy()"
          matTooltip="Lo fa comunque ogni mattina il processo giornaliero"
          data-testid="generate"
        >
          <mat-icon>event_repeat</mat-icon>Genera le scadenze del mese
        </button>
      </div>
      @if (error()) {
        <div class="banner error" role="alert">{{ error() }}</div>
      }
      <div class="filters">
        <mat-button-toggle-group
          [value]="vista()"
          (change)="setVista($event.value)"
          aria-label="Quali scadenze"
          data-testid="view"
        >
          <mat-button-toggle value="open">Da incassare</mat-button-toggle>
          <mat-button-toggle value="month">Per mese</mat-button-toggle>
        </mat-button-toggle-group>
        @if (vista() === 'month') {
          <div class="mese" role="group" aria-label="Mese di competenza">
            <button
              mat-icon-button
              (click)="sposta(-1)"
              aria-label="Mese precedente"
              data-testid="prev-month"
            >
              <mat-icon>chevron_left</mat-icon>
            </button>
            <span class="mese-nome" data-testid="month">{{ meseNome() }}</span>
            <button
              mat-icon-button
              (click)="sposta(1)"
              aria-label="Mese successivo"
              data-testid="next-month"
            >
              <mat-icon>chevron_right</mat-icon>
            </button>
          </div>
        }
        <mat-form-field class="stato" subscriptSizing="dynamic">
          <mat-label>Stato</mat-label>
          <mat-select
            [value]="stato()"
            (selectionChange)="setStato($event.value)"
            data-testid="state"
          >
            <mat-option value="">Tutti</mat-option>
            @for (s of stati; track s) {
              <mat-option [value]="s">{{ labels[s] }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
      </div>

      @if (loading()) {
        <mat-spinner diameter="32" />
      } @else {
        <section class="totali" aria-label="Totali delle scadenze elencate" data-testid="totals">
          <div>
            <span class="etichetta">Scadenze</span>
            <span class="valore">{{ righe().length }}</span>
          </div>
          <div>
            <span class="etichetta">Dovuto IVA incl.</span>
            <span class="valore">{{ euro(totali().gross) }}</span>
          </div>
          <div>
            <span class="etichetta">Incassato</span>
            <span class="valore">{{ euro(totali().received) }}</span>
          </div>
          <div [class.allarme]="totali().overdue > 0">
            <span class="etichetta">In ritardo</span>
            <span class="valore" data-testid="total-overdue">{{ euro(totali().overdue) }}</span>
          </div>
        </section>

        <mat-card appearance="outlined">
          <table mat-table [dataSource]="righe()" class="full-width" data-testid="dues">
            <ng-container matColumnDef="tenant">
              <th mat-header-cell *matHeaderCellDef>Azienda</th>
              <td mat-cell *matCellDef="let r">
                @if (r.tenantStatus) {
                  <a
                    [routerLink]="[base, 'aziende', r.tenantId]"
                    class="link"
                    data-testid="tenant-link"
                    >{{ r.tenantName }}</a
                  >
                  @if (r.tenantStatus === 'suspended') {
                    <div class="muted">Sospesa</div>
                  }
                } @else {
                  {{ r.tenantName ?? 'Azienda eliminata' }}
                  <div class="muted">Eliminata: resta lo storico</div>
                }
              </td>
            </ng-container>
            <ng-container matColumnDef="month">
              <th mat-header-cell *matHeaderCellDef>Mese</th>
              <td mat-cell *matCellDef="let r" class="cap">{{ mese(r.due.periodMonth) }}</td>
            </ng-container>
            <ng-container matColumnDef="dueOn">
              <th mat-header-cell *matHeaderCellDef>Scade il</th>
              <td mat-cell *matCellDef="let r">{{ giorno(r.due.dueOn) }}</td>
            </ng-container>
            <ng-container matColumnDef="gross">
              <th mat-header-cell *matHeaderCellDef class="num">Dovuto</th>
              <td mat-cell *matCellDef="let r" class="num">{{ euro(r.due.amountGross) }}</td>
            </ng-container>
            <ng-container matColumnDef="received">
              <th mat-header-cell *matHeaderCellDef class="num">Incassato</th>
              <td mat-cell *matCellDef="let r" class="num">{{ euro(r.due.received) }}</td>
            </ng-container>
            <ng-container matColumnDef="balance">
              <th mat-header-cell *matHeaderCellDef class="num">Residuo</th>
              <td mat-cell *matCellDef="let r" class="num">
                {{ r.due.state === 'cancelled' ? '—' : euro(r.due.balance) }}
              </td>
            </ng-container>
            <ng-container matColumnDef="state">
              <th mat-header-cell *matHeaderCellDef>Stato</th>
              <td mat-cell *matCellDef="let r">
                <app-stato-scadenza [stato]="r.due.state" [giorni]="r.due.daysOverdue" />
              </td>
            </ng-container>
            <tr mat-header-row *matHeaderRowDef="columns"></tr>
            <tr mat-row *matRowDef="let row; columns: columns"></tr>
            <tr class="mat-row" *matNoDataRow>
              <td class="mat-cell vuoto" [attr.colspan]="columns.length" data-testid="empty">
                {{ vuoto() }}
              </td>
            </tr>
          </table>
        </mat-card>
      }
    </div>
  `,
  styles: `
    .filters {
      display: flex;
      flex-wrap: wrap;
      gap: 16px;
      align-items: center;
      margin-bottom: 16px;
    }
    .mese {
      display: flex;
      align-items: center;
      gap: 4px;
    }
    .mese-nome {
      min-width: 150px;
      text-align: center;
      font: var(--mat-sys-title-medium);
      text-transform: capitalize;
    }
    .stato {
      width: 180px;
    }
    .totali {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      margin-bottom: 16px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
      overflow: hidden;
    }
    .totali > div {
      display: flex;
      flex-direction: column;
      gap: 2px;
      padding: 12px 20px;
    }
    .totali > div + div {
      border-left: 1px solid var(--mat-sys-outline-variant);
    }
    .etichetta {
      font: var(--mat-sys-label-large);
      color: var(--mat-sys-on-surface-variant);
    }
    .valore {
      font: var(--mat-sys-title-large);
      font-variant-numeric: tabular-nums;
    }
    .allarme {
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
    .allarme .etichetta {
      color: inherit;
    }
    .full-width {
      width: 100%;
    }
    .num {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    .cap {
      text-transform: capitalize;
    }
    .link {
      color: var(--mat-sys-primary);
      font: var(--mat-sys-title-small);
    }
    .muted {
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-small);
    }
    .vuoto {
      padding: 24px 16px;
      color: var(--mat-sys-on-surface-variant);
    }
    @media (max-width: 900px) {
      .totali {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
      .totali > div + div {
        border-left: 0;
      }
    }
  `,
})
export class PagamentiPage {
  readonly base = inject(CONSOLE_BASE);
  private readonly api = inject(ConsoleApiService);
  private readonly snack = inject(MatSnackBar);

  readonly columns = ['tenant', 'month', 'dueOn', 'gross', 'received', 'balance', 'state'];
  readonly stati = ['overdue', 'to_collect', 'partial', 'paid', 'free', 'cancelled'];
  readonly labels = DUE_STATE_LABELS;
  readonly euro = euro;
  readonly mese = monthLabel;
  readonly giorno = dayLabel;

  readonly vista = signal<Vista>('open');
  readonly meseScelto = signal(meseCorrente());
  readonly stato = signal('');
  readonly righe = signal<RigaScadenza[]>([]);
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly meseNome = computed(() => monthLabel(this.meseScelto()));
  readonly totali = computed(() => {
    let gross = 0;
    let received = 0;
    let overdue = 0;
    for (const { due } of this.righe()) {
      if (due.state === 'cancelled') {
        continue;
      }
      gross += due.amountGross;
      received += due.received;
      if (due.state === 'overdue') {
        overdue += due.balance;
      }
    }
    const c = (n: number) => Math.round(n * 100) / 100;
    return { gross: c(gross), received: c(received), overdue: c(overdue) };
  });
  private requestId = 0;

  constructor() {
    void this.load();
  }

  vuoto(): string {
    if (this.stato()) {
      return `Nessuna scadenza «${this.labels[this.stato()]}» con questi filtri.`;
    }
    return this.vista() === 'open'
      ? 'Nessuna scadenza da incassare: tutti i clienti sono in regola.'
      : `Nessuna scadenza per ${this.meseNome()}.`;
  }

  setVista(v: Vista): void {
    this.vista.set(v);
    void this.load();
  }

  setStato(s: string): void {
    this.stato.set(s);
    void this.load();
  }

  sposta(delta: number): void {
    this.meseScelto.set(meseSpostato(this.meseScelto(), delta));
    void this.load();
  }

  async generate(): Promise<void> {
    this.busy.set(true);
    try {
      const { created } = await this.api.generateDues();
      this.snack.open(
        created === 0
          ? 'Nessuna scadenza nuova: erano già tutte generate'
          : `${created} ${created === 1 ? 'scadenza generata' : 'scadenze generate'}`,
        undefined,
        { duration: 3000 },
      );
      await this.load();
    } catch (e) {
      this.snack.open((e as Error).message, 'OK');
    } finally {
      this.busy.set(false);
    }
  }

  async load(): Promise<void> {
    const request = ++this.requestId;
    try {
      const righe = await this.api.allDues({
        month: this.vista() === 'month' ? this.meseScelto() : undefined,
        state: this.stato() || undefined,
      });
      if (request !== this.requestId) {
        return; // risposta superata da una richiesta più recente
      }
      this.righe.set(righe);
      this.error.set(null);
    } catch (e) {
      if (request === this.requestId) {
        this.error.set((e as Error).message);
      }
    } finally {
      this.loading.set(false);
    }
  }
}
