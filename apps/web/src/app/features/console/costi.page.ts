import { DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatTableModule } from '@angular/material/table';
import { CampoDataComponent } from '../../shared/campo-data.component';
import { euro } from '../../shared/euro';
import { uuidv7 } from '../../shared/uuid';
import { Costo, ConsoleApiService, RiepilogoTenant } from './console-api.service';

/** Data di oggi nel fuso del browser (`toISOString` darebbe quella UTC: ieri, dopo mezzanotte in Italia). */
function oggiLocale(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Costi dell'attività inseriti a mano: generali o attribuiti a un'azienda. Console solo online. */
@Component({
  selector: 'app-console-costi',
  imports: [
    DatePipe,
    FormsModule,
    MatButtonModule,
    CampoDataComponent,
    MatAutocompleteModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatPaginatorModule,
    MatProgressSpinnerModule,
    MatSelectModule,
    MatTableModule,
  ],
  template: `
    <div class="page">
      <div class="page-header"><h1>Costi</h1></div>
      @if (error()) {
        <div class="banner error" role="alert">{{ error() }}</div>
      }
      <mat-card appearance="outlined" class="form">
        <mat-card-header>
          <mat-card-title>{{ editingId() ? 'Modifica costo' : 'Nuovo costo' }}</mat-card-title>
        </mat-card-header>
        <mat-card-content class="row">
          <app-campo-data
            etichetta="Data"
            testid="cost-date"
            [valore]="form.incurredOn"
            (valoreChange)="form.incurredOn = $event"
          />
          <mat-form-field>
            <mat-label>Importo (EUR)</mat-label>
            <input
              matInput
              type="number"
              min="0.01"
              step="0.01"
              [(ngModel)]="form.amountEur"
              data-testid="cost-amount"
            />
          </mat-form-field>
          <mat-form-field>
            <mat-label>Categoria</mat-label>
            <input
              matInput
              [matAutocomplete]="categorie"
              [(ngModel)]="form.category"
              placeholder="server, servizi, AI…"
              data-testid="cost-category"
            />
            <mat-autocomplete #categorie="matAutocomplete">
              @for (c of categorieNote; track c) {
                <mat-option [value]="c">{{ c }}</mat-option>
              }
            </mat-autocomplete>
          </mat-form-field>
          <mat-form-field class="wide">
            <mat-label>Descrizione</mat-label>
            <input
              matInput
              [(ngModel)]="form.description"
              maxlength="500"
              data-testid="cost-description"
            />
          </mat-form-field>
          <mat-form-field>
            <mat-label>Azienda</mat-label>
            <mat-select [(ngModel)]="form.tenantId" data-testid="cost-tenant">
              <mat-option [value]="null">Costo generale</mat-option>
              @for (t of aziende(); track t.id) {
                <mat-option [value]="t.id">{{ t.name }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
        </mat-card-content>
        <mat-card-actions>
          <button mat-flat-button (click)="save()" [disabled]="!valid()" data-testid="cost-save">
            <mat-icon>save</mat-icon>Salva
          </button>
          @if (editingId()) {
            <button mat-button (click)="reset()">Annulla</button>
          }
        </mat-card-actions>
      </mat-card>

      <div class="filters">
        <app-campo-data
          etichetta="Dal"
          [valore]="from()"
          (valoreChange)="setFilter('from', $event)"
        />
        <app-campo-data
          etichetta="Al (escluso)"
          [valore]="to()"
          (valoreChange)="setFilter('to', $event)"
        />
        <mat-form-field>
          <mat-label>Cerca</mat-label>
          <input
            matInput
            [ngModel]="q()"
            (ngModelChange)="setFilter('q', $event)"
            data-testid="cost-search"
          />
        </mat-form-field>
      </div>
      @if (loading()) {
        <mat-spinner diameter="32" />
      } @else {
        <mat-card appearance="outlined">
          <table mat-table [dataSource]="costs()" class="full-width" data-testid="costs-table">
            <ng-container matColumnDef="date">
              <th mat-header-cell *matHeaderCellDef>Data</th>
              <td mat-cell *matCellDef="let c">{{ c.incurredOn | date: 'dd/MM/yyyy' }}</td>
            </ng-container>
            <ng-container matColumnDef="amount">
              <th mat-header-cell *matHeaderCellDef>Importo</th>
              <td mat-cell *matCellDef="let c">{{ euro(c.amountEur) }}</td>
            </ng-container>
            <ng-container matColumnDef="category">
              <th mat-header-cell *matHeaderCellDef>Categoria</th>
              <td mat-cell *matCellDef="let c">{{ c.category }}</td>
            </ng-container>
            <ng-container matColumnDef="description">
              <th mat-header-cell *matHeaderCellDef>Descrizione</th>
              <td mat-cell *matCellDef="let c">{{ c.description ?? '' }}</td>
            </ng-container>
            <ng-container matColumnDef="tenant">
              <th mat-header-cell *matHeaderCellDef>Azienda</th>
              <td mat-cell *matCellDef="let c">{{ c.tenantName ?? 'Generale' }}</td>
            </ng-container>
            <ng-container matColumnDef="actions">
              <th mat-header-cell *matHeaderCellDef></th>
              <td mat-cell *matCellDef="let c">
                @if (confirmId() === c.id) {
                  <button mat-button (click)="remove(c)" data-testid="cost-delete-confirm">
                    Elimina
                  </button>
                  <button mat-button (click)="confirmId.set(null)">Annulla</button>
                } @else {
                  <button mat-icon-button (click)="edit(c)" aria-label="Modifica">
                    <mat-icon>edit</mat-icon>
                  </button>
                  <button
                    mat-icon-button
                    (click)="confirmId.set(c.id)"
                    aria-label="Elimina"
                    data-testid="cost-delete"
                  >
                    <mat-icon>delete</mat-icon>
                  </button>
                }
              </td>
            </ng-container>
            <tr mat-header-row *matHeaderRowDef="columns"></tr>
            <tr mat-row *matRowDef="let row; columns: columns"></tr>
            <tr class="mat-row" *matNoDataRow>
              <td class="mat-cell muted" [attr.colspan]="columns.length">
                Nessun costo con questi filtri.
              </td>
            </tr>
          </table>
          <mat-paginator
            [length]="total()"
            [pageIndex]="page()"
            [pageSize]="size"
            [pageSizeOptions]="[20, 50, 100]"
            (page)="pageChange($event)"
            aria-label="Pagina dei costi"
          />
        </mat-card>
      }
    </div>
  `,
  styles: `
    .form {
      margin-bottom: 16px;
    }
    .row,
    .filters {
      display: flex;
      flex-wrap: wrap;
      gap: 16px;
    }
    .wide {
      flex: 1;
      min-width: 240px;
    }
    .filters {
      margin-bottom: 8px;
    }
  `,
})
export class CostiPage {
  private readonly api = inject(ConsoleApiService);

  readonly euro = euro;
  readonly columns = ['date', 'amount', 'category', 'description', 'tenant', 'actions'];
  readonly costs = signal<Costo[]>([]);
  readonly aziende = signal<RiepilogoTenant[]>([]);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly page = signal(0);
  readonly total = signal(0);
  readonly from = signal('');
  readonly to = signal('');
  readonly q = signal('');
  readonly editingId = signal<string | null>(null);
  readonly confirmId = signal<string | null>(null);
  readonly categorieNote = ['server', 'servizi', 'AI', 'altro'];
  size = 20;
  form = this.emptyForm();
  private requestId = 0;
  private searchTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    void this.load();
    void this.api
      .tenants({ page: 0, size: 100, status: '', q: '', sort: 'name,asc' })
      .then((p) => this.aziende.set(p.content))
      .catch(() => undefined);
  }

  private emptyForm() {
    return {
      incurredOn: oggiLocale(),
      amountEur: null as number | null,
      category: '',
      description: '',
      tenantId: null as string | null,
    };
  }

  valid(): boolean {
    return (
      !!this.form.incurredOn &&
      (this.form.amountEur ?? 0) > 0 &&
      this.form.category.trim().length > 0
    );
  }

  async load(): Promise<void> {
    const request = ++this.requestId;
    try {
      const r = await this.api.costs({
        page: this.page(),
        size: this.size,
        from: this.from(),
        to: this.to(),
        q: this.q().trim(),
      });
      if (request === this.requestId) {
        this.costs.set(r.content);
        this.total.set(r.totalElements);
        this.error.set(null);
      }
    } catch (e) {
      if (request === this.requestId) {
        this.error.set((e as Error).message);
      }
    } finally {
      this.loading.set(false);
    }
  }

  async save(): Promise<void> {
    if (!this.valid()) {
      return;
    }
    try {
      await this.api.saveCost(this.editingId() ?? uuidv7(), {
        incurredOn: this.form.incurredOn,
        amountEur: this.form.amountEur as number,
        category: this.form.category.trim(),
        description: this.form.description.trim() || null,
        tenantId: this.form.tenantId,
      });
      this.reset();
      await this.load();
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }

  edit(c: Costo): void {
    this.editingId.set(c.id);
    this.form = {
      incurredOn: c.incurredOn,
      amountEur: c.amountEur,
      category: c.category,
      description: c.description ?? '',
      tenantId: c.tenantId,
    };
  }

  async remove(c: Costo): Promise<void> {
    try {
      this.confirmId.set(null);
      await this.api.deleteCost(c.id);
      await this.load();
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }

  reset(): void {
    this.editingId.set(null);
    this.form = this.emptyForm();
  }

  setFilter(key: 'from' | 'to' | 'q', value: string): void {
    this[key].set(value ?? '');
    this.page.set(0);
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => void this.load(), 300);
  }

  pageChange(event: PageEvent): void {
    this.page.set(event.pageIndex);
    this.size = event.pageSize;
    void this.load();
  }
}
