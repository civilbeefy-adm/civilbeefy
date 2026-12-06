import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatTableModule } from '@angular/material/table';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { euro } from '../../shared/euro';
import { Cantiere, CantieriService, DatiCantiere, ETICHETTE_STATO, StatoCantiere } from './cantieri.service';
import { SemaforoBadge } from './semaforo-badge.component';
import { calcolaSemaforo } from './semaforo';

const ORDINE_GRAVITA = { critico: 0, attenzione: 1, ok: 2, chiuso: 3 } as const;

/** Elenco dei cantieri con semaforo, ricerca e filtro per stato (voce 1.9). */
@Component({
  selector: 'app-cantieri',
  imports: [
    FormsModule,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
    MatTableModule,
    SemaforoBadge,
  ],
  template: `
    <div class="page">
      <div class="page-header">
        <h1>Cantieri</h1>
        <span class="subtitle">{{ visibili().length }} di {{ righe().length }}</span>
        <span class="spacer"></span>
        @if (puoCreare()) {
          <button mat-flat-button (click)="nuovo()" [disabled]="creando()" data-testid="new-site">
            <mat-icon>add</mat-icon>Nuovo cantiere
          </button>
        }
      </div>

      <div class="filtri">
        <mat-form-field subscriptSizing="dynamic">
          <mat-label>Cerca per codice, nome o committente</mat-label>
          <input matInput [ngModel]="ricerca()" (ngModelChange)="ricerca.set($event)" data-testid="site-search" />
          <mat-icon matSuffix aria-hidden="true">search</mat-icon>
        </mat-form-field>
        <mat-form-field subscriptSizing="dynamic">
          <mat-label>Stato</mat-label>
          <mat-select [ngModel]="stato()" (ngModelChange)="stato.set($event)">
            <mat-option value="">Tutti</mat-option>
            @for (s of stati; track s.chiave) {
              <mat-option [value]="s.chiave">{{ s.etichetta }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
      </div>

      <mat-card appearance="outlined">
        <table mat-table [dataSource]="visibili()">
          <ng-container matColumnDef="semaforo">
            <th mat-header-cell *matHeaderCellDef>Semaforo</th>
            <td mat-cell *matCellDef="let r">
              <app-semaforo-badge [livello]="r.esito.complessivo" />
            </td>
          </ng-container>
          <ng-container matColumnDef="cantiere">
            <th mat-header-cell *matHeaderCellDef>Cantiere</th>
            <td mat-cell *matCellDef="let r">
              <div class="codice">{{ r.c.code }} · {{ r.c.name }}</div>
              <div class="muted">{{ r.c.client || 'Committente non indicato' }}</div>
            </td>
          </ng-container>
          <ng-container matColumnDef="avanzamento">
            <th mat-header-cell *matHeaderCellDef>Avanzamento</th>
            <td mat-cell *matCellDef="let r">{{ r.c.progress }}%</td>
          </ng-container>
          <ng-container matColumnDef="importo">
            <th mat-header-cell *matHeaderCellDef>Importo</th>
            <td mat-cell *matCellDef="let r">{{ euro(r.c.amount) }}</td>
          </ng-container>
          <ng-container matColumnDef="stato">
            <th mat-header-cell *matHeaderCellDef>Stato</th>
            <td mat-cell *matCellDef="let r">{{ etichettaStato(r.c.status) }}</td>
          </ng-container>
          <tr mat-header-row *matHeaderRowDef="colonne"></tr>
          <tr
            mat-row
            *matRowDef="let row; columns: colonne"
            class="riga"
            tabindex="0"
            role="link"
            (click)="apri(row.c)"
            (keydown.enter)="apri(row.c)"
          ></tr>
        </table>
        @if (!caricamento() && visibili().length === 0) {
          <div class="muted vuoto">
            {{ righe().length === 0 ? 'Nessun cantiere visibile.' : 'Nessun cantiere corrisponde ai filtri.' }}
          </div>
        }
      </mat-card>
    </div>
  `,
  styles: `
    .filtri {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      margin-bottom: 16px;
    }
    .filtri mat-form-field:first-child {
      flex: 1 1 280px;
    }
    .filtri mat-form-field:last-child {
      width: 180px;
    }
    .codice {
      font-weight: 500;
    }
    .muted,
    .vuoto {
      color: var(--mat-sys-on-surface-variant);
    }
    .vuoto {
      padding: 16px;
    }
    .riga {
      cursor: pointer;
    }
    .riga:hover,
    .riga:focus-visible {
      background: var(--mat-sys-surface-container);
      outline: none;
    }
  `,
})
export class CantieriPage implements OnInit {
  private readonly service = inject(CantieriService);
  private readonly profile = inject(ProfiloService);
  private readonly router = inject(Router);

  readonly euro = euro;
  readonly colonne = ['semaforo', 'cantiere', 'avanzamento', 'importo', 'stato'];
  readonly stati = (Object.keys(ETICHETTE_STATO) as StatoCantiere[]).map((chiave) => ({
    chiave,
    etichetta: ETICHETTE_STATO[chiave],
  }));

  readonly ricerca = signal('');
  readonly stato = signal('');
  readonly caricamento = signal(true);
  readonly creando = signal(false);
  private readonly cantieri = signal<Cantiere[]>([]);

  /** Ogni cantiere con il suo semaforo, dai più critici ai più sereni, poi per codice. */
  readonly righe = computed(() =>
    this.cantieri()
      .map((c) => ({ c, esito: calcolaSemaforo(c) }))
      .sort(
        (a, b) =>
          ORDINE_GRAVITA[a.esito.complessivo] - ORDINE_GRAVITA[b.esito.complessivo] || a.c.code.localeCompare(b.c.code),
      ),
  );

  readonly visibili = computed(() => {
    const q = this.ricerca().trim().toLowerCase();
    const s = this.stato();
    return this.righe().filter(
      ({ c }) =>
        (!s || c.status === s) && (!q || [c.code, c.name, c.client ?? ''].some((v) => v.toLowerCase().includes(q))),
    );
  });

  puoCreare(): boolean {
    return this.profile.hasPermission('cantieri-elenco:edit');
  }

  etichettaStato(s: StatoCantiere): string {
    return ETICHETTE_STATO[s] ?? s;
  }

  async ngOnInit(): Promise<void> {
    try {
      this.cantieri.set(await this.service.load());
    } finally {
      this.caricamento.set(false);
    }
  }

  apri(c: Cantiere): void {
    void this.router.navigate(['/cantieri', c.id]);
  }

  /** Crea una bozza con un codice provvisorio e apre la scheda per completarla. */
  async nuovo(): Promise<void> {
    this.creando.set(true);
    try {
      const n = this.cantieri().length + 1;
      const dati: DatiCantiere = {
        code: `C-${String(n).padStart(3, '0')}`,
        name: 'Nuovo cantiere',
        client: null,
        cig: null,
        cup: null,
        address: null,
        amount: 0,
        bidCost: 0,
        deliveryDate: null,
        endDate: null,
        status: 'running',
        progress: 0,
        managerId: null,
        costsManual: 0,
        invoicedManual: 0,
        collectedManual: 0,
        thresholds: {},
      };
      const creato = await this.service.create(dati);
      await this.router.navigate(['/cantieri', creato.id]);
    } finally {
      this.creando.set(false);
    }
  }
}
