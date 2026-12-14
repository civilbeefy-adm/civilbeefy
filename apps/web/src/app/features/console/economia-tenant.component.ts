import { DatePipe } from '@angular/common';
import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTableModule } from '@angular/material/table';
import { MatTooltipModule } from '@angular/material/tooltip';
import { firstValueFrom } from 'rxjs';
import { euro } from '../../shared/euro';
import {
  CondizioneEconomica,
  ConsoleApiService,
  ConsoleStatus,
  EconomiaAzienda,
  Incasso,
  Scadenza,
} from './console-api.service';
import { dayLabel, monthLabel, PAYMENT_METHOD_LABELS } from './console-labels';
import { CondizioneDialog, IncassoDialog, ScadenzaDialog, StornoDialog } from './economia-dialogs';
import { StatoScadenzaComponent } from './stato-scadenza.component';

/**
 * Condizioni economiche e pagamenti di un'azienda (voce 1.5, docs/moduli/condizioni-economiche.md):
 * solo per gli amministratori della piattaforma, l'azienda non li vede mai.
 */
@Component({
  selector: 'app-console-economia',
  imports: [
    DatePipe,
    FormsModule,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressBarModule,
    MatSlideToggleModule,
    MatTableModule,
    MatTooltipModule,
    StatoScadenzaComponent,
  ],
  template: `
    @if (busy()) {
      <mat-progress-bar mode="indeterminate" />
    }
    @if (data(); as e) {
      @if (e.billing.autoSuspendedAt && status() === 'suspended') {
        <div class="banner" role="status" data-testid="auto-suspended">
          <mat-icon>block</mat-icon>
          <div>
            <strong
              >Sospesa per mancato pagamento il
              {{ e.billing.autoSuspendedAt | date: 'd MMM y' }}.</strong
            >
            La riattivazione è manuale, dal menu dell'azienda.
            @if (e.summary.overdue > 0) {
              Restano in ritardo {{ euro(e.summary.overdue) }}.
            }
          </div>
        </div>
      }

      <section class="saldo" aria-label="Riepilogo dei pagamenti">
        <div class="cifra">
          <span class="etichetta">Incassato</span>
          <span class="valore" data-testid="sum-received">{{ euro(e.summary.received) }}</span>
        </div>
        <div class="cifra">
          <span class="etichetta">Da incassare</span>
          <span class="valore" data-testid="sum-to-collect">{{ euro(e.summary.toCollect) }}</span>
        </div>
        <div class="cifra" [class.allarme]="e.summary.overdue > 0">
          <span class="etichetta">In ritardo</span>
          <span class="valore" data-testid="sum-overdue">{{ euro(e.summary.overdue) }}</span>
          @if (e.summary.overdue === 0) {
            <span class="nota">Nessun arretrato</span>
          }
        </div>
      </section>

      <div class="colonne">
        <mat-card appearance="outlined">
          <mat-card-header>
            <mat-card-title>Condizione vigente</mat-card-title>
            <mat-card-subtitle>
              {{ e.usersPurchased ?? '—' }} utenti acquistati (dalla licenza)
            </mat-card-subtitle>
          </mat-card-header>
          <mat-card-content>
            @if (e.current; as c) {
              <p class="mensile" data-testid="monthly">
                {{ euro(mensile(c, e.usersPurchased)) }}
                <span>al mese, IVA esclusa</span>
              </p>
              <dl class="listino">
                <dt>Tariffa per utente</dt>
                <dd>{{ euro(c.unitFee) }}</dd>
                <dt>Sconto</dt>
                <dd>{{ c.discountPercent > 0 ? c.discountPercent + '%' : 'Nessuno' }}</dd>
                <dt>Mesi gratuiti</dt>
                <dd>{{ c.freeMonths > 0 ? c.freeMonths + ' dalla decorrenza' : 'Nessuno' }}</dd>
                <dt>IVA</dt>
                <dd>{{ c.vatRate }}%</dd>
                <dt>Scadenza</dt>
                <dd>il giorno {{ c.dueDay }} di ogni mese</dd>
                <dt>Prezzo di vendita</dt>
                <dd>{{ c.salePrice != null ? euro(c.salePrice) : '—' }}</dd>
                <dt>In vigore dal</dt>
                <dd>{{ giorno(c.validFrom) }}</dd>
              </dl>
              @if (c.notes) {
                <p class="muted">{{ c.notes }}</p>
              }
            } @else {
              <p class="vuoto" data-testid="no-pricing">
                Nessuna condizione economica: registra la tariffa per utente e il sistema genererà
                ogni mese la scadenza.
              </p>
            }
            <div class="azioni">
              <button
                mat-flat-button
                (click)="newPricing()"
                [disabled]="busy()"
                data-testid="new-pricing"
              >
                <mat-icon>add</mat-icon>
                {{ e.current ? 'Cambia condizione' : 'Registra condizione' }}
              </button>
              @if (e.pricing.length > 1) {
                <button mat-button (click)="storico.set(!storico())" data-testid="pricing-history">
                  {{ storico() ? 'Nascondi lo storico' : 'Storico (' + e.pricing.length + ')' }}
                </button>
              }
            </div>
            @if (storico()) {
              <ul class="storico">
                @for (p of e.pricing; track p.id) {
                  <li>
                    <strong>dal {{ giorno(p.validFrom) }}</strong>
                    {{ euro(p.unitFee) }} per utente
                    @if (p.discountPercent > 0) {
                      , sconto {{ p.discountPercent }}%
                    }
                    @if (p.freeMonths > 0) {
                      , {{ p.freeMonths }} mesi gratuiti
                    }
                    <span class="muted">
                      @if (p.createdByName) {
                        — {{ p.createdByName }}
                      }
                    </span>
                  </li>
                }
              </ul>
            }
          </mat-card-content>
        </mat-card>

        <mat-card appearance="outlined">
          <mat-card-header>
            <mat-card-title>Sospensione automatica</mat-card-title>
            <mat-card-subtitle>Per una scadenza non pagata da troppo tempo</mat-card-subtitle>
          </mat-card-header>
          <mat-card-content>
            <mat-slide-toggle
              [(ngModel)]="sogliaAttiva"
              [disabled]="busy()"
              data-testid="auto-suspend-toggle"
            >
              {{ sogliaAttiva ? 'Attiva' : 'Disattivata' }}
            </mat-slide-toggle>
            @if (sogliaAttiva) {
              <mat-form-field class="giorni">
                <mat-label>Giorni di ritardo</mat-label>
                <input
                  matInput
                  type="number"
                  min="1"
                  max="365"
                  step="1"
                  [(ngModel)]="sogliaGiorni"
                  data-testid="auto-suspend-days"
                />
                <mat-hint>Preavviso via email 7 giorni prima</mat-hint>
              </mat-form-field>
            }
            <p class="muted">
              @if (sogliaAttiva) {
                L'azienda viene sospesa quando una scadenza resta non pagata per più di
                {{ sogliaGiorni ?? '—' }} giorni. La riattivazione resta manuale.
              } @else {
                L'azienda non viene mai sospesa in automatico: i ritardi restano solo segnalati.
              }
            </p>
            @if (e.billing.reactivatedAt) {
              <p class="muted">
                Ultima riattivazione: {{ e.billing.reactivatedAt | date: 'd MMM y' }}.
              </p>
            }
            <div class="azioni">
              <button
                mat-stroked-button
                (click)="saveThreshold()"
                [disabled]="busy() || !sogliaCambiata() || !sogliaValida()"
                data-testid="save-threshold"
              >
                Salva soglia
              </button>
            </div>
          </mat-card-content>
        </mat-card>
      </div>

      <mat-card appearance="outlined" class="scadenziario">
        <mat-card-header>
          <mat-card-title>Scadenziario</mat-card-title>
          <mat-card-subtitle>
            Una scadenza al mese, generata dal sistema; si corregge a mano.
          </mat-card-subtitle>
        </mat-card-header>
        <mat-card-content>
          @if (e.dues.length === 0) {
            <p class="vuoto" data-testid="no-dues">
              Nessuna scadenza ancora.
              @if (e.current) {
                La prima arriva con il processo giornaliero, oppure generala subito dalla pagina
                Pagamenti.
              }
            </p>
          } @else {
            <table
              mat-table
              [dataSource]="e.dues"
              multiTemplateDataRows
              class="full-width"
              data-testid="dues"
            >
              <ng-container matColumnDef="month">
                <th mat-header-cell *matHeaderCellDef>Mese</th>
                <td mat-cell *matCellDef="let d" class="mese">{{ mese(d.periodMonth) }}</td>
              </ng-container>
              <ng-container matColumnDef="dueOn">
                <th mat-header-cell *matHeaderCellDef>Scade il</th>
                <td mat-cell *matCellDef="let d">{{ giorno(d.dueOn) }}</td>
              </ng-container>
              <ng-container matColumnDef="users">
                <th mat-header-cell *matHeaderCellDef class="num">Utenti</th>
                <td mat-cell *matCellDef="let d" class="num">{{ d.usersBilled }}</td>
              </ng-container>
              <ng-container matColumnDef="gross">
                <th mat-header-cell *matHeaderCellDef class="num">Totale IVA incl.</th>
                <td mat-cell *matCellDef="let d" class="num">{{ euro(d.amountGross) }}</td>
              </ng-container>
              <ng-container matColumnDef="received">
                <th mat-header-cell *matHeaderCellDef class="num">Incassato</th>
                <td mat-cell *matCellDef="let d" class="num">
                  @if (d.receipts.length) {
                    <button
                      mat-button
                      class="incassi"
                      (click)="toggle(d)"
                      [attr.aria-expanded]="aperta() === d.id"
                      data-testid="toggle-receipts"
                    >
                      {{ euro(d.received) }}
                      <mat-icon iconPositionEnd>{{
                        aperta() === d.id ? 'expand_less' : 'expand_more'
                      }}</mat-icon>
                    </button>
                  } @else {
                    {{ euro(d.received) }}
                  }
                </td>
              </ng-container>
              <ng-container matColumnDef="state">
                <th mat-header-cell *matHeaderCellDef>Stato</th>
                <td mat-cell *matCellDef="let d">
                  <app-stato-scadenza [stato]="d.state" [giorni]="d.daysOverdue" />
                </td>
              </ng-container>
              <ng-container matColumnDef="actions">
                <th mat-header-cell *matHeaderCellDef></th>
                <td mat-cell *matCellDef="let d" class="num">
                  @if (d.balance > 0 && d.state !== 'cancelled') {
                    <button
                      mat-stroked-button
                      (click)="addReceipt(d)"
                      [disabled]="busy()"
                      data-testid="add-receipt"
                    >
                      Registra incasso
                    </button>
                  }
                  <button
                    mat-icon-button
                    matTooltip="Correggi o annulla la scadenza"
                    aria-label="Correggi o annulla la scadenza"
                    (click)="editDue(d)"
                    [disabled]="busy()"
                    data-testid="edit-due"
                  >
                    <mat-icon>edit</mat-icon>
                  </button>
                </td>
              </ng-container>
              <ng-container matColumnDef="detail">
                <td mat-cell *matCellDef="let d" [attr.colspan]="columns.length" class="dettaglio">
                  @if (aperta() === d.id) {
                    <ul class="movimenti" data-testid="receipts">
                      @for (r of d.receipts; track r.id) {
                        <li [class.storno]="r.amount < 0" [class.stornato]="stornato(d, r)">
                          <span class="importo">{{ euro(r.amount) }}</span>
                          <span>
                            {{ giorno(r.receivedOn) }} · {{ metodo(r.method) }}
                            @if (r.invoiceRef) {
                              · fattura {{ r.invoiceRef }}
                            }
                            @if (r.amount < 0) {
                              · storno: {{ r.notes }}
                            } @else if (stornato(d, r)) {
                              · stornato
                            }
                          </span>
                          <span class="muted">{{ r.createdByName }}</span>
                          @if (r.amount > 0 && !stornato(d, r)) {
                            <button
                              mat-button
                              (click)="reverse(d, r)"
                              [disabled]="busy()"
                              data-testid="reverse"
                            >
                              Storna
                            </button>
                          }
                        </li>
                      }
                    </ul>
                  }
                </td>
              </ng-container>
              <tr mat-header-row *matHeaderRowDef="columns"></tr>
              <tr mat-row *matRowDef="let row; columns: columns"></tr>
              <tr
                mat-row
                *matRowDef="let row; columns: ['detail']"
                class="riga-dettaglio"
                [class.chiusa]="aperta() !== row.id"
              ></tr>
            </table>
          }
        </mat-card-content>
      </mat-card>
    } @else if (!busy()) {
      <p class="vuoto">Dati economici non disponibili.</p>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    .banner {
      display: flex;
      gap: 12px;
      align-items: flex-start;
      padding: 12px 16px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
      font: var(--mat-sys-body-medium);
    }
    .saldo {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
      overflow: hidden;
    }
    .cifra {
      display: flex;
      flex-direction: column;
      gap: 2px;
      padding: 16px 20px;
    }
    .cifra + .cifra {
      border-left: 1px solid var(--mat-sys-outline-variant);
    }
    .etichetta {
      font: var(--mat-sys-label-large);
      color: var(--mat-sys-on-surface-variant);
    }
    .valore {
      font: var(--mat-sys-headline-small);
      font-variant-numeric: tabular-nums;
    }
    .nota {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .allarme {
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
    .allarme .etichetta {
      color: inherit;
    }
    .colonne {
      display: grid;
      grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
      gap: 16px;
      align-items: start;
    }
    .mensile {
      margin: 8px 0 12px;
      font: var(--mat-sys-headline-medium);
      font-variant-numeric: tabular-nums;
    }
    .mensile span {
      font: var(--mat-sys-body-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .listino {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: 6px 24px;
      margin: 0 0 12px;
      font: var(--mat-sys-body-medium);
    }
    .listino dt {
      color: var(--mat-sys-on-surface-variant);
    }
    .listino dd {
      margin: 0;
    }
    .azioni {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 8px;
    }
    .storico {
      margin: 12px 0 0;
      padding-left: 18px;
      font: var(--mat-sys-body-medium);
    }
    .storico li + li {
      margin-top: 4px;
    }
    .giorni {
      display: block;
      margin-top: 16px;
      max-width: 220px;
    }
    .full-width {
      width: 100%;
    }
    .num {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    .mese {
      text-transform: capitalize;
    }
    .incassi {
      font-variant-numeric: tabular-nums;
    }
    .riga-dettaglio {
      height: 0;
    }
    .riga-dettaglio.chiusa .dettaglio {
      border-bottom-width: 0;
      padding: 0;
    }
    .movimenti {
      list-style: none;
      margin: 0;
      padding: 8px 0 12px;
    }
    .movimenti li {
      display: grid;
      grid-template-columns: 120px 1fr auto auto;
      gap: 16px;
      align-items: center;
      padding: 4px 0;
      font: var(--mat-sys-body-medium);
    }
    .movimenti .importo {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    .movimenti .storno .importo {
      color: var(--mat-sys-error);
    }
    .movimenti .stornato .importo {
      text-decoration: line-through;
    }
    .muted {
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-small);
    }
    .vuoto {
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-medium);
    }
    @media (max-width: 900px) {
      .colonne,
      .saldo {
        grid-template-columns: minmax(0, 1fr);
      }
      .cifra + .cifra {
        border-left: 0;
        border-top: 1px solid var(--mat-sys-outline-variant);
      }
    }
  `,
})
export class EconomiaTenantComponent {
  readonly tenantId = input.required<string>();
  /** Stato dell'azienda: per l'avviso di sospensione automatica. */
  readonly status = input<ConsoleStatus | null>(null);

  private readonly api = inject(ConsoleApiService);
  private readonly dialog = inject(MatDialog);
  private readonly snack = inject(MatSnackBar);

  readonly columns = ['month', 'dueOn', 'users', 'gross', 'received', 'state', 'actions'];
  readonly data = signal<EconomiaAzienda | null>(null);
  readonly busy = signal(false);
  readonly storico = signal(false);
  readonly aperta = signal<string | null>(null);
  readonly euro = euro;
  readonly mese = monthLabel;
  readonly giorno = dayLabel;

  sogliaAttiva = true;
  sogliaGiorni: number | null = 30;
  private readonly soglia = computed(() => this.data()?.billing.autoSuspendDays ?? null);

  constructor() {
    effect(() => {
      const id = this.tenantId();
      void this.run(() => this.api.economics(id));
    });
  }

  mensile(c: CondizioneEconomica, users: number | null): number {
    return Math.round(c.unitFee * (users ?? 0) * (100 - c.discountPercent)) / 100;
  }

  metodo(m: string): string {
    return PAYMENT_METHOD_LABELS[m] ?? m;
  }

  toggle(d: Scadenza): void {
    this.aperta.set(this.aperta() === d.id ? null : d.id);
  }

  /** Un incasso positivo già annullato da uno storno. */
  stornato(d: Scadenza, r: Incasso): boolean {
    return r.amount > 0 && d.receipts.some((x) => x.reversesId === r.id);
  }

  sogliaValida(): boolean {
    return (
      !this.sogliaAttiva ||
      (!!this.sogliaGiorni && this.sogliaGiorni >= 1 && this.sogliaGiorni <= 365)
    );
  }

  sogliaCambiata(): boolean {
    const nuova = this.sogliaAttiva ? this.sogliaGiorni : null;
    return nuova !== this.soglia();
  }

  async newPricing(): Promise<void> {
    const e = this.data();
    const input = await firstValueFrom(
      this.dialog
        .open(CondizioneDialog, {
          data: { current: e?.current ?? null, usersPurchased: e?.usersPurchased ?? null },
        })
        .afterClosed(),
    );
    if (input) {
      await this.run(() => this.api.savePricing(this.tenantId(), input), 'Condizione registrata');
    }
  }

  async editDue(due: Scadenza): Promise<void> {
    const input = await firstValueFrom(
      this.dialog.open(ScadenzaDialog, { data: { due } }).afterClosed(),
    );
    if (input) {
      await this.run(() => this.api.saveDue(this.tenantId(), due.id, input), 'Scadenza salvata');
    }
  }

  async addReceipt(due: Scadenza): Promise<void> {
    const input = await firstValueFrom(
      this.dialog.open(IncassoDialog, { data: { due } }).afterClosed(),
    );
    if (input) {
      await this.run(
        () => this.api.addReceipt(this.tenantId(), due.id, input),
        'Incasso registrato',
      );
      this.aperta.set(due.id);
    }
  }

  async reverse(due: Scadenza, receipt: Incasso): Promise<void> {
    const input = await firstValueFrom(
      this.dialog.open(StornoDialog, { data: { receipt } }).afterClosed(),
    );
    if (input) {
      await this.run(
        () => this.api.reverseReceipt(this.tenantId(), due.id, receipt.id, input),
        'Incasso stornato',
      );
    }
  }

  async saveThreshold(): Promise<void> {
    await this.run(
      () => this.api.saveBilling(this.tenantId(), this.sogliaAttiva ? this.sogliaGiorni : null),
      'Soglia salvata',
    );
  }

  /** Ogni operazione restituisce la scheda aggiornata: nessuna seconda lettura. */
  private async run(action: () => Promise<EconomiaAzienda>, done?: string): Promise<void> {
    this.busy.set(true);
    try {
      const e = await action();
      this.data.set(e);
      this.sogliaAttiva = e.billing.autoSuspendDays != null;
      this.sogliaGiorni = e.billing.autoSuspendDays ?? 30;
      if (done) {
        this.snack.open(done, undefined, { duration: 2500 });
      }
    } catch (err) {
      this.snack.open((err as Error).message, 'OK');
    } finally {
      this.busy.set(false);
    }
  }
}
