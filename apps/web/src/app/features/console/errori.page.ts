import { DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CampoDataComponent } from '../../shared/campo-data.component';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatTableModule } from '@angular/material/table';
import { RouterLink } from '@angular/router';
import {
  ConsoleApiService,
  FiltroErrori,
  GruppoErrore,
  RiepilogoTenant,
} from './console-api.service';
import { CONSOLE_BASE } from './console-base';

/** Errori e avvisi dell'API raggruppati per impronta (voce 1.6). Sola lettura, console solo online. */
@Component({
  selector: 'app-console-errori',
  imports: [
    CampoDataComponent,
    DatePipe,
    FormsModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatPaginatorModule,
    MatProgressSpinnerModule,
    MatSelectModule,
    MatTableModule,
    RouterLink,
  ],
  template: `
    <div class="page">
      <div class="page-header"><h1>Errori</h1></div>
      @if (error()) {
        <div class="banner error" role="alert">{{ error() }}</div>
      }
      <div class="filters">
        <app-campo-data
          etichetta="Dal"
          testid="err-from"
          [valore]="from()"
          (valoreChange)="setFilter('from', $event)"
        />
        <app-campo-data
          etichetta="Al (compreso)"
          testid="err-to"
          [valore]="to()"
          (valoreChange)="setFilter('to', $event)"
        />
        <mat-form-field>
          <mat-label>Livello</mat-label>
          <mat-select
            [ngModel]="level()"
            (ngModelChange)="setFilter('level', $event)"
            data-testid="err-level"
          >
            <mat-option value="">Tutti</mat-option>
            <mat-option value="ERROR">Errori</mat-option>
            <mat-option value="WARN">Avvisi</mat-option>
          </mat-select>
        </mat-form-field>
        <mat-form-field>
          <mat-label>Azienda</mat-label>
          <mat-select
            [ngModel]="tenantId()"
            (ngModelChange)="setFilter('tenantId', $event)"
            data-testid="err-tenant"
          >
            <mat-option value="">Tutte</mat-option>
            @for (t of aziende(); track t.id) {
              <mat-option [value]="t.id">{{ t.name }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
        <mat-form-field>
          <mat-label>Identificativo richiesta</mat-label>
          <input
            matInput
            [ngModel]="requestId()"
            (ngModelChange)="setFilter('requestId', $event)"
            data-testid="err-request"
          />
        </mat-form-field>
      </div>
      @if (loading()) {
        <mat-spinner diameter="32" />
      } @else {
        <mat-card appearance="outlined">
          <table mat-table [dataSource]="groups()" class="full-width" data-testid="errors-table">
            <ng-container matColumnDef="level">
              <th mat-header-cell *matHeaderCellDef>Livello</th>
              <td mat-cell *matCellDef="let g">{{ g.level === 'ERROR' ? 'Errore' : 'Avviso' }}</td>
            </ng-container>
            <ng-container matColumnDef="message">
              <th mat-header-cell *matHeaderCellDef>Testo</th>
              <td mat-cell *matCellDef="let g">
                <a [routerLink]="[base, 'errori', g.fingerprint]" data-testid="error-link">{{
                  g.messageTemplate
                }}</a>
                <div class="muted">{{ g.exceptionClass ?? g.logger }}</div>
              </td>
            </ng-container>
            <ng-container matColumnDef="count">
              <th mat-header-cell *matHeaderCellDef>Occorrenze</th>
              <td mat-cell *matCellDef="let g">{{ g.count }}</td>
            </ng-container>
            <ng-container matColumnDef="tenants">
              <th mat-header-cell *matHeaderCellDef>Aziende</th>
              <td mat-cell *matCellDef="let g">{{ g.tenantCount }}</td>
            </ng-container>
            <ng-container matColumnDef="first">
              <th mat-header-cell *matHeaderCellDef>Prima</th>
              <td mat-cell *matCellDef="let g">{{ g.firstAt | date: 'dd/MM/yyyy HH:mm' }}</td>
            </ng-container>
            <ng-container matColumnDef="last">
              <th mat-header-cell *matHeaderCellDef>Ultima</th>
              <td mat-cell *matCellDef="let g">{{ g.lastAt | date: 'dd/MM/yyyy HH:mm' }}</td>
            </ng-container>
            <tr mat-header-row *matHeaderRowDef="columns"></tr>
            <tr mat-row *matRowDef="let row; columns: columns"></tr>
            <tr class="mat-row" *matNoDataRow>
              <td class="mat-cell muted" [attr.colspan]="columns.length">
                Nessun errore con questi filtri.
              </td>
            </tr>
          </table>
          <mat-paginator
            [length]="total()"
            [pageIndex]="page()"
            [pageSize]="size"
            [pageSizeOptions]="[20, 50, 100]"
            (page)="pageChange($event)"
            aria-label="Pagina degli errori"
          />
        </mat-card>
      }
    </div>
  `,
  styles: `
    .filters {
      display: flex;
      flex-wrap: wrap;
      gap: 16px;
      margin-bottom: 8px;
    }
  `,
})
export class ErroriPage {
  readonly base = inject(CONSOLE_BASE);
  private readonly api = inject(ConsoleApiService);

  readonly columns = ['level', 'message', 'count', 'tenants', 'first', 'last'];
  readonly groups = signal<GruppoErrore[]>([]);
  readonly aziende = signal<RiepilogoTenant[]>([]);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly page = signal(0);
  readonly total = signal(0);
  readonly from = signal('');
  readonly to = signal('');
  readonly level = signal('');
  readonly tenantId = signal('');
  readonly requestId = signal('');
  size = 20;
  private requestSeq = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    void this.load();
    void this.api
      .tenants({ page: 0, size: 100, status: '', q: '', sort: 'name,asc' })
      .then((p) => this.aziende.set(p.content))
      .catch(() => undefined);
  }

  filter(): FiltroErrori {
    return {
      page: this.page(),
      size: this.size,
      from: this.from(),
      to: this.to(),
      level: this.level(),
      tenantId: this.tenantId(),
      requestId: this.requestId().trim(),
    };
  }

  async load(): Promise<void> {
    const request = ++this.requestSeq;
    try {
      const r = await this.api.errorGroups(this.filter());
      if (request === this.requestSeq) {
        this.groups.set(r.content);
        this.total.set(r.totalElements);
        this.error.set(null);
      }
    } catch (e) {
      if (request === this.requestSeq) {
        this.error.set((e as Error).message);
      }
    } finally {
      this.loading.set(false);
    }
  }

  setFilter(key: 'from' | 'to' | 'level' | 'tenantId' | 'requestId', value: string): void {
    this[key].set(value ?? '');
    this.page.set(0);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.load(), 300);
  }

  pageChange(event: PageEvent): void {
    this.page.set(event.pageIndex);
    this.size = event.pageSize;
    void this.load();
  }
}
