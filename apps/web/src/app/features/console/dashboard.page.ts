import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatTableModule } from '@angular/material/table';
import { RouterLink } from '@angular/router';
import { euro } from '../../shared/euro';
import { Confronto, ConsoleApiService, Dashboard, TipoPeriodo } from './console-api.service';
import { STATUS_LABELS } from './console-labels';
import { CONSOLE_BASE } from './console-base';

function percentuale(c: Confronto): string | null {
  if (c.previous === 0) {
    return null;
  }
  const pct = ((c.current - c.previous) / Math.abs(c.previous)) * 100;
  return `${pct > 0 ? '+' : ''}${pct.toFixed(1)}%`;
}

/** Dashboard clienti: indicatori del periodo, confronto con l'anno prima, tabella per cliente. */
@Component({
  selector: 'app-console-dashboard',
  imports: [
    DatePipe,
    FormsModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressSpinnerModule,
    MatSelectModule,
    MatTableModule,
    RouterLink,
  ],
  template: `
    <div class="page">
      <div class="page-header">
        <h1>Dashboard clienti</h1>
        <span class="spacer"></span>
        <button mat-stroked-button (click)="exporta('clients')" data-testid="export-clients">
          <mat-icon>download</mat-icon>Clienti CSV
        </button>
        <button mat-stroked-button (click)="exporta('costs')" data-testid="export-costs">
          <mat-icon>download</mat-icon>Costi CSV
        </button>
      </div>
      @if (error()) {
        <div class="banner error" role="alert">{{ error() }}</div>
      }
      <div class="filters">
        <mat-button-toggle-group
          [value]="tipo()"
          (change)="setTipo($event.value)"
          aria-label="Periodo"
        >
          <mat-button-toggle value="month">Mese</mat-button-toggle>
          <mat-button-toggle value="quarter">Trimestre</mat-button-toggle>
          <mat-button-toggle value="year">Anno</mat-button-toggle>
        </mat-button-toggle-group>
        <mat-form-field class="narrow">
          <mat-label>Anno</mat-label>
          <input
            matInput
            type="number"
            [ngModel]="anno()"
            (ngModelChange)="setAnno($event)"
            data-testid="year"
          />
        </mat-form-field>
        @if (tipo() === 'month') {
          <mat-form-field class="narrow">
            <mat-label>Mese</mat-label>
            <mat-select [value]="n()" (selectionChange)="setN($event.value)">
              @for (m of mesi; track m) {
                <mat-option [value]="m">{{ m }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
        } @else if (tipo() === 'quarter') {
          <mat-form-field class="narrow">
            <mat-label>Trimestre</mat-label>
            <mat-select [value]="n()" (selectionChange)="setN($event.value)">
              @for (t of [1, 2, 3, 4]; track t) {
                <mat-option [value]="t">{{ t }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
        }
      </div>
      @if (loading()) {
        <mat-spinner diameter="32" />
      } @else if (d(); as d) {
        <div class="kpis">
          <mat-card appearance="outlined" data-testid="kpi-clients">
            <mat-card-header><mat-card-title>Clienti</mat-card-title></mat-card-header>
            <mat-card-content>
              <div class="big">{{ d.clientsByStatus['active'] }} attivi</div>
              <div class="muted">
                {{ d.clientsByStatus['suspended'] + d.clientsByStatus['expired'] }} sospesi o
                scaduti · {{ d.clientsByStatus['archived'] }} archiviati
              </div>
            </mat-card-content>
          </mat-card>
          <mat-card appearance="outlined" data-testid="kpi-new">
            <mat-card-header><mat-card-title>Nuovi clienti</mat-card-title></mat-card-header>
            <mat-card-content>
              <div class="big">{{ d.newClients.current }}</div>
              <div class="muted">anno prima: {{ d.newClients.previous }}</div>
            </mat-card-content>
          </mat-card>
          <mat-card appearance="outlined" data-testid="kpi-lost">
            <mat-card-header><mat-card-title>Clienti persi</mat-card-title></mat-card-header>
            <mat-card-content>
              <div class="big">{{ d.lostClients.current }}</div>
              <div class="muted">anno prima: {{ d.lostClients.previous }}</div>
            </mat-card-content>
          </mat-card>
          <mat-card appearance="outlined" data-testid="kpi-users">
            <mat-card-header
              ><mat-card-title>Utenti (clienti attivi)</mat-card-title></mat-card-header
            >
            <mat-card-content>
              <div class="big">{{ d.usedUsers }} / {{ d.purchasedUsers }}</div>
              <div class="muted">usati / acquistati</div>
            </mat-card-content>
          </mat-card>
          <mat-card appearance="outlined" data-testid="kpi-costs">
            <mat-card-header><mat-card-title>Costi del periodo</mat-card-title></mat-card-header>
            <mat-card-content>
              <div class="big">{{ euro(d.costs.current) }}</div>
              <div class="muted">
                anno prima: {{ euro(d.costs.previous) }}
                @if (variazione(); as v) {
                  ({{ v }})
                }
              </div>
              <div class="muted">
                generali {{ euro(d.generalCosts) }} · attribuiti
                {{ euro(d.attributedCosts) }}
              </div>
            </mat-card-content>
          </mat-card>
        </div>

        <div class="kpis">
          <mat-card appearance="outlined" data-testid="kpi-mrr">
            <mat-card-header
              ><mat-card-title>Entrate ricorrenti mensili</mat-card-title></mat-card-header
            >
            <mat-card-content>
              <div class="big">{{ euro(d.monthlyRecurringRevenue) }}</div>
              <div class="muted">quote di oggi dei clienti attivi, nette</div>
            </mat-card-content>
          </mat-card>
          <mat-card appearance="outlined" data-testid="kpi-expected">
            <mat-card-header><mat-card-title>Ricavi attesi</mat-card-title></mat-card-header>
            <mat-card-content>
              <div class="big">{{ euro(d.expectedRevenue.current) }}</div>
              <div class="muted">
                anno prima: {{ euro(d.expectedRevenue.previous) }}
                {{ delta(d.expectedRevenue) }}
              </div>
            </mat-card-content>
          </mat-card>
          <mat-card appearance="outlined" data-testid="kpi-collected">
            <mat-card-header><mat-card-title>Incassato</mat-card-title></mat-card-header>
            <mat-card-content>
              <div class="big">{{ euro(d.collectedRevenue.current) }}</div>
              <div class="muted">
                anno prima: {{ euro(d.collectedRevenue.previous) }}
                {{ delta(d.collectedRevenue) }}
              </div>
            </mat-card-content>
          </mat-card>
          <mat-card appearance="outlined" data-testid="kpi-margin">
            <mat-card-header><mat-card-title>Margine</mat-card-title></mat-card-header>
            <mat-card-content>
              <div class="big" [class.negative]="d.margin.current < 0">
                {{ euro(d.margin.current) }}
              </div>
              <div class="muted">
                incassato − costi · anno prima: {{ euro(d.margin.previous) }}
                {{ delta(d.margin) }}
              </div>
            </mat-card-content>
          </mat-card>
        </div>
        <p class="muted note">Ricavi e margine netti di IVA; i ritardi sono importi lordi.</p>

        <div class="grid2">
          <mat-card appearance="outlined">
            <mat-card-header
              ><mat-card-title>Incassato e costi per mese</mat-card-title></mat-card-header
            >
            <mat-card-content>
              <svg
                class="chart"
                viewBox="0 0 400 140"
                role="img"
                [attr.aria-label]="descrizioneBarre()"
                data-testid="chart-months"
              >
                @for (b of barre(); track b.month) {
                  <rect
                    class="bar in"
                    [attr.x]="b.x"
                    [attr.y]="b.yIn"
                    [attr.width]="b.w / 2"
                    [attr.height]="b.hIn"
                    rx="2"
                  >
                    <title>{{ b.label }} incassato: {{ euro(b.collected) }}</title>
                  </rect>
                  <rect
                    class="bar"
                    [attr.x]="b.x + b.w / 2"
                    [attr.y]="b.y"
                    [attr.width]="b.w / 2"
                    [attr.height]="b.h"
                    rx="2"
                  >
                    <title>{{ b.label }} costi: {{ euro(b.costs) }}</title>
                  </rect>
                  <text class="label" [attr.x]="b.x + b.w / 2" y="136" text-anchor="middle">
                    {{ b.label }}
                  </text>
                }
              </svg>
              <div class="legend muted">
                <span><span class="swatch in"></span>Incassato</span>
                <span><span class="swatch"></span>Costi</span>
              </div>
            </mat-card-content>
          </mat-card>
          <mat-card appearance="outlined">
            <mat-card-header><mat-card-title>Costi per categoria</mat-card-title></mat-card-header>
            <mat-card-content>
              @for (c of categorie(); track c.name) {
                <div class="cat">
                  <span>{{ c.name }}</span>
                  <span class="track"><span class="fill" [style.width.%]="c.pct"></span></span>
                  <span>{{ euro(c.value) }}</span>
                </div>
              } @empty {
                <div class="muted">Nessun costo nel periodo.</div>
              }
            </mat-card-content>
          </mat-card>
        </div>

        <div class="grid2">
          <mat-card appearance="outlined">
            <mat-card-header><mat-card-title>Pagamenti in ritardo</mat-card-title></mat-card-header>
            <mat-card-content data-testid="overdue">
              @for (r of d.overduePayments; track r.tenantId) {
                <div class="row">
                  <a [routerLink]="[base, 'aziende', r.tenantId]" class="link">{{ r.name }}</a>
                  <span
                    >{{ euro(r.amountGross) }} · dal {{ r.oldestDueOn | date: 'dd/MM/yyyy' }}</span
                  >
                </div>
              } @empty {
                <div class="muted">Nessun pagamento in ritardo.</div>
              }
            </mat-card-content>
          </mat-card>
          <mat-card appearance="outlined">
            <mat-card-header
              ><mat-card-title>Contratti in scadenza (90 giorni)</mat-card-title></mat-card-header
            >
            <mat-card-content data-testid="expiring-contracts">
              @for (c of d.expiringContracts; track c.tenantId + c.endsOn + c.title) {
                <div class="row">
                  <a [routerLink]="[base, 'aziende', c.tenantId]" class="link">{{ c.name }}</a>
                  <span
                    >{{ c.title }} · {{ c.endsOn | date: 'dd/MM/yyyy' }}
                    <span class="chip">{{ entro(c.endsOn) }}</span></span
                  >
                </div>
              } @empty {
                <div class="muted">Nessun contratto in scadenza.</div>
              }
            </mat-card-content>
          </mat-card>
        </div>

        <mat-card appearance="outlined">
          <mat-card-header
            ><mat-card-title>Licenze in scadenza (90 giorni)</mat-card-title></mat-card-header
          >
          <mat-card-content data-testid="expiring">
            @for (l of d.expiringLicenses; track l.tenantId) {
              <div>
                <a [routerLink]="[base, 'aziende', l.tenantId]" class="link">{{ l.name }}</a> —
                {{ l.validUntil | date: 'dd/MM/yyyy' }}
              </div>
            } @empty {
              <div class="muted">Nessuna licenza in scadenza.</div>
            }
          </mat-card-content>
        </mat-card>

        <mat-card appearance="outlined">
          <mat-card-header><mat-card-title>Per cliente</mat-card-title></mat-card-header>
          <table mat-table [dataSource]="d.clients" class="full-width" data-testid="clients-table">
            <ng-container matColumnDef="name">
              <th mat-header-cell *matHeaderCellDef>Cliente</th>
              <td mat-cell *matCellDef="let c">
                <a [routerLink]="[base, 'aziende', c.tenantId]" class="link">{{ c.name }}</a>
              </td>
            </ng-container>
            <ng-container matColumnDef="status">
              <th mat-header-cell *matHeaderCellDef>Stato</th>
              <td mat-cell *matCellDef="let c">{{ statusLabel(c.status) }}</td>
            </ng-container>
            <ng-container matColumnDef="users">
              <th mat-header-cell *matHeaderCellDef>Utenti usati / acquistati</th>
              <td mat-cell *matCellDef="let c">
                {{ c.usedUsers < 0 ? '—' : c.usedUsers }} / {{ c.maxUsers ?? '—' }}
              </td>
            </ng-container>
            <ng-container matColumnDef="license">
              <th mat-header-cell *matHeaderCellDef>Scadenza licenza</th>
              <td mat-cell *matCellDef="let c">
                {{ c.licenseValidUntil ? (c.licenseValidUntil | date: 'dd/MM/yyyy') : '—' }}
              </td>
            </ng-container>
            <ng-container matColumnDef="contract">
              <th mat-header-cell *matHeaderCellDef>Scadenza contratto</th>
              <td mat-cell *matCellDef="let c">
                {{ c.contractEndsOn ? (c.contractEndsOn | date: 'dd/MM/yyyy') : '—' }}
              </td>
            </ng-container>
            <ng-container matColumnDef="fee">
              <th mat-header-cell *matHeaderCellDef class="num">Quota mensile</th>
              <td mat-cell *matCellDef="let c" class="num">
                {{ c.monthlyFee === null ? '—' : euro(c.monthlyFee) }}
              </td>
            </ng-container>
            <ng-container matColumnDef="collected">
              <th mat-header-cell *matHeaderCellDef class="num">Incassato</th>
              <td mat-cell *matCellDef="let c" class="num">{{ euro(c.collected) }}</td>
            </ng-container>
            <ng-container matColumnDef="overdue">
              <th mat-header-cell *matHeaderCellDef class="num">In ritardo</th>
              <td mat-cell *matCellDef="let c" class="num" [class.negative]="c.overdue > 0">
                {{ c.overdue > 0 ? euro(c.overdue) : '—' }}
              </td>
            </ng-container>
            <ng-container matColumnDef="costs">
              <th mat-header-cell *matHeaderCellDef class="num">Costi attribuiti</th>
              <td mat-cell *matCellDef="let c" class="num">{{ euro(c.attributedCosts) }}</td>
            </ng-container>
            <ng-container matColumnDef="margin">
              <th mat-header-cell *matHeaderCellDef class="num">Margine</th>
              <td mat-cell *matCellDef="let c" class="num" [class.negative]="c.margin < 0">
                {{ euro(c.margin) }}
              </td>
            </ng-container>
            <tr mat-header-row *matHeaderRowDef="columns"></tr>
            <tr mat-row *matRowDef="let row; columns: columns"></tr>
            <tr class="mat-row" *matNoDataRow>
              <td class="mat-cell muted" [attr.colspan]="columns.length">Nessun cliente.</td>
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
      margin-bottom: 8px;
    }
    .narrow {
      width: 110px;
    }
    .kpis {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 16px;
      margin-bottom: 16px;
    }
    .grid2 {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
      gap: 16px;
      margin-bottom: 16px;
    }
    mat-card {
      margin-bottom: 16px;
    }
    .big {
      font: var(--mat-sys-headline-small);
    }
    .link {
      color: var(--mat-sys-primary);
    }
    .chart {
      width: 100%;
      height: auto;
    }
    .chart .bar {
      fill: var(--mat-sys-outline);
    }
    .chart .bar.in {
      fill: var(--mat-sys-primary);
    }
    .legend {
      display: flex;
      gap: 16px;
    }
    .swatch {
      display: inline-block;
      width: 10px;
      height: 10px;
      border-radius: 2px;
      margin-right: 6px;
      background: var(--mat-sys-outline);
    }
    .swatch.in {
      background: var(--mat-sys-primary);
    }
    .row {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      padding: 4px 0;
    }
    .chip {
      font: var(--mat-sys-label-small);
      padding: 2px 6px;
      border-radius: 8px;
      background: var(--mat-sys-surface-variant);
      color: var(--mat-sys-on-surface-variant);
    }
    .num {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    .negative {
      color: var(--mat-sys-error);
    }
    .note {
      margin-top: -8px;
    }
    .chart .label {
      fill: var(--mat-sys-on-surface-variant);
      font-size: 12px;
      font-variant-numeric: tabular-nums;
    }
    .cat {
      display: grid;
      grid-template-columns: 1fr 2fr auto;
      gap: 8px;
      align-items: center;
      margin: 6px 0;
    }
    .track {
      height: 8px;
      border-radius: 4px;
      background: var(--mat-sys-surface-variant);
    }
    .fill {
      display: block;
      height: 100%;
      border-radius: 4px;
      background: var(--mat-sys-primary);
    }
  `,
})
export class DashboardPage {
  readonly base = inject(CONSOLE_BASE);
  private readonly api = inject(ConsoleApiService);

  readonly euro = euro;
  readonly columns = [
    'name',
    'status',
    'users',
    'license',
    'contract',
    'fee',
    'collected',
    'overdue',
    'costs',
    'margin',
  ];
  readonly mesi = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
  readonly tipo = signal<TipoPeriodo>('month');
  readonly anno = signal(new Date().getFullYear());
  readonly n = signal(new Date().getMonth() + 1);
  readonly d = signal<Dashboard | null>(null);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  private requestId = 0;

  readonly variazione = computed(() => {
    const c = this.d()?.costs;
    return c ? percentuale(c) : null;
  });

  /** Variazione percentuale sull'anno prima, tra parentesi; vuota se l'anno prima è zero. */
  delta(c: Confronto): string {
    const pct = percentuale(c);
    return pct ? `(${pct})` : '';
  }

  /** Fascia di scadenza del contratto: entro 30, 60 o 90 giorni da oggi. */
  entro(endsOn: string): string {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const days = Math.round(
      (new Date(endsOn + 'T00:00:00').getTime() - today.getTime()) / 86_400_000,
    );
    return days <= 30 ? 'entro 30 gg' : days <= 60 ? 'entro 60 gg' : 'entro 90 gg';
  }

  readonly barre = computed(() => {
    const months = this.d()?.costsByMonth ?? [];
    const max = Math.max(1, ...months.map((m) => Math.max(m.costs, m.collected)));
    const slot = 400 / Math.max(1, months.length);
    return months.map((m, i) => {
      const h = (m.costs / max) * 110;
      const hIn = (Math.max(0, m.collected) / max) * 110;
      return {
        month: m.month,
        costs: m.costs,
        collected: m.collected,
        yIn: 120 - hIn,
        hIn,
        label: m.month.slice(5),
        x: i * slot + slot * 0.15,
        w: slot * 0.7,
        y: 120 - h,
        h,
      };
    });
  });

  /** Il grafico è un'immagine: i lettori di schermo ricevono i valori come testo. */
  readonly descrizioneBarre = computed(
    () =>
      'Incassato e costi per mese: ' +
      this.barre()
        .map((b) => `${b.label} incassato ${this.euro(b.collected)}, costi ${this.euro(b.costs)}`)
        .join(', '),
  );

  readonly categorie = computed(() => {
    const entries = Object.entries(this.d()?.costsByCategory ?? {});
    const max = Math.max(1, ...entries.map(([, v]) => v));
    return entries.map(([name, value]) => ({ name, value, pct: (value / max) * 100 }));
  });

  constructor() {
    void this.load();
  }

  async load(): Promise<void> {
    const request = ++this.requestId;
    this.loading.set(true);
    try {
      const result = await this.api.dashboard(this.tipo(), this.anno(), this.n());
      if (request === this.requestId) {
        this.d.set(result);
        this.error.set(null);
      }
    } catch (e) {
      if (request === this.requestId) {
        this.error.set((e as Error).message);
      }
    } finally {
      if (request === this.requestId) {
        this.loading.set(false);
      }
    }
  }

  setTipo(value: TipoPeriodo): void {
    this.tipo.set(value);
    this.n.set(
      value === 'quarter' ? Math.floor(new Date().getMonth() / 3) + 1 : new Date().getMonth() + 1,
    );
    void this.load();
  }

  setAnno(value: number): void {
    if (Number.isInteger(value) && value >= 2000 && value <= 2100) {
      this.anno.set(value);
      void this.load();
    }
  }

  setN(value: number): void {
    this.n.set(value);
    void this.load();
  }

  async exporta(what: 'clients' | 'costs'): Promise<void> {
    try {
      await this.api.exportCsv(what, this.tipo(), this.anno(), this.n());
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }

  statusLabel(status: string): string {
    return STATUS_LABELS[status] ?? status;
  }
}
