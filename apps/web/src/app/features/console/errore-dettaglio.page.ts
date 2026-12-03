import { DatePipe } from '@angular/common';
import { Component, effect, inject, input, signal, untracked } from '@angular/core';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTableModule } from '@angular/material/table';
import { RouterLink } from '@angular/router';
import { ConsoleApiService, DettaglioGruppoErrore } from './console-api.service';
import { CONSOLE_BASE } from './console-base';

/** Dettaglio di un gruppo di errori: occorrenze (ora, azienda, richiesta) e stack trace (voce 1.6). */
@Component({
  selector: 'app-console-errore-dettaglio',
  imports: [
    DatePipe,
    MatCardModule,
    MatIconModule,
    MatPaginatorModule,
    MatProgressSpinnerModule,
    MatTableModule,
    RouterLink,
  ],
  template: `
    <div class="page">
      <a [routerLink]="[base, 'errori']"><mat-icon>arrow_back</mat-icon> Errori</a>
      @if (error()) {
        <div class="banner error" role="alert">{{ error() }}</div>
      }
      @if (detail(); as d) {
        <div class="page-header">
          <h1 data-testid="error-title">{{ d.group.messageTemplate }}</h1>
        </div>
        <p class="muted" data-testid="error-summary">
          {{ d.group.level === 'ERROR' ? 'Errore' : 'Avviso' }} ·
          {{ d.group.exceptionClass ?? d.group.logger }} · {{ d.group.count }} occorrenze ·
          {{ d.group.tenantCount }} aziende · dal
          {{ d.group.firstAt | date: 'dd/MM/yyyy HH:mm' }} al
          {{ d.group.lastAt | date: 'dd/MM/yyyy HH:mm' }}
        </p>
        @if (d.stackTrace) {
          <mat-card appearance="outlined" class="stack">
            <mat-card-header
              ><mat-card-title>Stack trace (ultima occorrenza)</mat-card-title></mat-card-header
            >
            <mat-card-content>
              <pre data-testid="stack-trace">{{ d.stackTrace }}</pre>
            </mat-card-content>
          </mat-card>
        }
        <mat-card appearance="outlined">
          <table
            mat-table
            [dataSource]="d.occurrences.content"
            class="full-width"
            data-testid="occurrences-table"
          >
            <ng-container matColumnDef="at">
              <th mat-header-cell *matHeaderCellDef>Ora</th>
              <td mat-cell *matCellDef="let o">{{ o.occurredAt | date: 'dd/MM/yyyy HH:mm:ss' }}</td>
            </ng-container>
            <ng-container matColumnDef="tenant">
              <th mat-header-cell *matHeaderCellDef>Azienda</th>
              <td mat-cell *matCellDef="let o">
                @if (o.tenantId) {
                  {{ o.tenantName ?? 'Azienda eliminata' }}
                } @else {
                  —
                }
              </td>
            </ng-container>
            <ng-container matColumnDef="request">
              <th mat-header-cell *matHeaderCellDef>Richiesta</th>
              <td mat-cell *matCellDef="let o">
                <code>{{ o.requestId ?? '—' }}</code>
              </td>
            </ng-container>
            <tr mat-header-row *matHeaderRowDef="columns"></tr>
            <tr mat-row *matRowDef="let row; columns: columns"></tr>
          </table>
          <mat-paginator
            [length]="d.occurrences.totalElements"
            [pageIndex]="page()"
            [pageSize]="size"
            [pageSizeOptions]="[20, 50, 100]"
            (page)="pageChange($event)"
            aria-label="Pagina delle occorrenze"
          />
        </mat-card>
      } @else if (!error()) {
        <mat-spinner diameter="32" />
      }
    </div>
  `,
  styles: `
    .stack {
      margin-bottom: 16px;
    }
    pre {
      overflow-x: auto;
      margin: 0;
      font-size: 12px;
    }
  `,
})
export class ErroreDettaglioPage {
  readonly base = inject(CONSOLE_BASE);
  private readonly api = inject(ConsoleApiService);

  readonly fingerprint = input.required<string>();
  readonly columns = ['at', 'tenant', 'request'];
  readonly detail = signal<DettaglioGruppoErrore | null>(null);
  readonly error = signal<string | null>(null);
  readonly page = signal(0);
  size = 20;

  constructor() {
    effect(() => {
      this.fingerprint();
      untracked(() => void this.load());
    });
  }

  async load(): Promise<void> {
    try {
      this.detail.set(
        await this.api.errorGroup(this.fingerprint(), { page: this.page(), size: this.size }),
      );
      this.error.set(null);
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }

  pageChange(event: PageEvent): void {
    this.page.set(event.pageIndex);
    this.size = event.pageSize;
    void this.load();
  }
}
