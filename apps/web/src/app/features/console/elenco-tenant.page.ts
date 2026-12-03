import { FormsModule } from '@angular/forms';
import { Component, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCardModule } from '@angular/material/card';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTableModule } from '@angular/material/table';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { Catalog, ConsoleApiService, RiepilogoTenant } from './console-api.service';
import { STATUS_LABELS } from './console-labels';
import { NuovoTenantDialog, PasswordDialog } from './dialogs';

/** Elenco delle aziende con licenza e stato. */
@Component({
  selector: 'app-console-tenants',
  imports: [
    FormsModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatFormFieldModule,
    MatInputModule,
    MatPaginatorModule,
    MatCardModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MatTableModule,
    RouterLink,
  ],
  template: `
    <div class="page">
      <div class="page-header">
        <h1>Aziende</h1>
        <span class="spacer"></span>
        <button mat-flat-button (click)="create()" [disabled]="!catalog()" data-testid="new-tenant">
          <mat-icon>add_business</mat-icon>Nuova azienda
        </button>
      </div>
      @if (error()) {
        <div class="banner error" role="alert">{{ error() }}</div>
      }
      <div class="filters">
        <mat-form-field class="search">
          <mat-label>Cerca</mat-label>
          <input
            matInput
            [ngModel]="q()"
            (ngModelChange)="search($event)"
            placeholder="Ragione sociale, sigla o P.IVA"
            data-testid="search"
          />
        </mat-form-field>
        <mat-button-toggle-group
          [value]="status()"
          (change)="setStatus($event.value)"
          aria-label="Filtra per stato"
          data-testid="status-filter"
        >
          <mat-button-toggle value="">Attive e sospese</mat-button-toggle>
          <mat-button-toggle value="archived">Archiviate</mat-button-toggle>
          <mat-button-toggle value="all">Tutte</mat-button-toggle>
        </mat-button-toggle-group>
      </div>
      @if (loading()) {
        <mat-spinner diameter="32" />
      } @else {
        <mat-card appearance="outlined">
          <table mat-table [dataSource]="tenants()" class="full-width">
            <ng-container matColumnDef="name">
              <th mat-header-cell *matHeaderCellDef>Ragione sociale</th>
              <td mat-cell *matCellDef="let t">
                <a
                  [routerLink]="['/console/aziende', t.id]"
                  class="link"
                  data-testid="tenant-link"
                  >{{ t.name }}</a
                >
                <div class="muted">{{ t.slug }}</div>
              </td>
            </ng-container>
            <ng-container matColumnDef="vat">
              <th mat-header-cell *matHeaderCellDef>P.IVA</th>
              <td mat-cell *matCellDef="let t">{{ t.vatNumber ?? '—' }}</td>
            </ng-container>
            <ng-container matColumnDef="status">
              <th mat-header-cell *matHeaderCellDef>Stato</th>
              <td mat-cell *matCellDef="let t">
                <span class="chip" [class.off]="t.status !== 'active'">{{
                  statusLabel(t.status)
                }}</span>
              </td>
            </ng-container>
            <ng-container matColumnDef="users">
              <th mat-header-cell *matHeaderCellDef>Utenti usati / acquistati</th>
              <td mat-cell *matCellDef="let t" data-testid="users-cell">
                {{ t.usedUsers < 0 ? '—' : t.usedUsers }} / {{ t.maxUsers ?? '—' }}
              </td>
            </ng-container>
            <tr mat-header-row *matHeaderRowDef="columns"></tr>
            <tr mat-row *matRowDef="let row; columns: columns"></tr>
            <tr class="mat-row" *matNoDataRow>
              <td class="mat-cell muted" [attr.colspan]="columns.length">
                Nessuna azienda con questi filtri.
              </td>
            </tr>
          </table>
          <mat-paginator
            [length]="total()"
            [pageIndex]="page()"
            [pageSize]="size"
            [pageSizeOptions]="[10, 20, 50]"
            (page)="pageChange($event)"
            aria-label="Pagina delle aziende"
          />
        </mat-card>
      }
    </div>
  `,
  styles: `
    .link {
      color: var(--mat-sys-primary);
      font: var(--mat-sys-title-small);
    }
    .chip {
      padding: 2px 10px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
      font: var(--mat-sys-label-medium);
    }
    .chip.off {
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
    .filters {
      display: flex;
      flex-wrap: wrap;
      gap: 16px;
      align-items: center;
      margin-bottom: 8px;
    }
    .search {
      min-width: 320px;
    }
  `,
})
export class ElencoTenantPage {
  private readonly api = inject(ConsoleApiService);
  private readonly dialog = inject(MatDialog);
  private readonly router = inject(Router);

  readonly columns = ['name', 'vat', 'status', 'users'];
  readonly tenants = signal<RiepilogoTenant[]>([]);
  readonly catalog = signal<Catalog | null>(null);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly q = signal('');
  readonly status = signal('');
  readonly page = signal(0);
  readonly total = signal(0);
  size = 20;
  private searchTimer: ReturnType<typeof setTimeout> | undefined;
  private requestId = 0;

  constructor() {
    void this.api
      .catalog()
      .then((c) => this.catalog.set(c))
      .catch((e: Error) => this.error.set(e.message));
    void this.load();
  }

  async load(): Promise<void> {
    const request = ++this.requestId;
    try {
      const result = await this.api.tenants({
        page: this.page(),
        size: this.size,
        q: this.q().trim(),
        status: this.status(),
        sort: 'name,asc',
      });
      if (request !== this.requestId) {
        return; // risposta superata da una richiesta più recente
      }
      this.tenants.set(result.content);
      this.total.set(result.totalElements);
      this.error.set(null);
    } catch (e) {
      if (request === this.requestId) {
        this.error.set((e as Error).message);
      }
    } finally {
      this.loading.set(false);
    }
  }

  search(value: string): void {
    this.q.set(value);
    this.page.set(0);
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => void this.load(), 300);
  }

  setStatus(value: string): void {
    this.status.set(value);
    this.page.set(0);
    void this.load();
  }

  pageChange(event: PageEvent): void {
    this.page.set(event.pageIndex);
    this.size = event.pageSize;
    void this.load();
  }

  async create(): Promise<void> {
    const ref = this.dialog.open(NuovoTenantDialog, { data: { catalog: this.catalog() } });
    const created = await firstValueFrom(ref.afterClosed());
    if (created) {
      // La password dell'account amministratore si vede una sola volta, subito dopo la creazione.
      this.dialog.open(PasswordDialog, {
        data: {
          username: created.admin.user.username,
          password: created.admin.temporaryPassword,
        },
        disableClose: true,
      });
      await this.router.navigate(['/console/aziende', created.tenant.id]);
    }
  }

  statusLabel(status: string): string {
    return STATUS_LABELS[status] ?? status;
  }
}
