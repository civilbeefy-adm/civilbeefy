import { DatePipe } from '@angular/common';
import { Component, OnDestroy, OnInit, inject, input, output, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatTableModule } from '@angular/material/table';
import { csvErrori } from './importa-utenti.logica';
import { etichetteRuoli } from './utenti.logica';
import {
  DettaglioImportazione,
  Importazione,
  RuoloDisponibile,
  UtentiService,
} from './utenti.service';

/** Ogni quanto si rilegge lo storico mentre un'importazione è in corso. */
const INTERVALLO_MS = 2000;

/**
 * Storico delle importazioni di utenti da file (voce 2.11c): avanzamento delle importazioni in corso e, aprendo una
 * riga, l'esito di ogni persona (creata o perché no), con il CSV delle righe da correggere e reimportare.
 */
@Component({
  selector: 'app-storico-importazioni',
  imports: [
    DatePipe,
    MatButtonModule,
    MatCardModule,
    MatIconModule,
    MatProgressBarModule,
    MatTableModule,
  ],
  template: `
    @if (errore()) {
      <div class="banner error" role="alert"><mat-icon>error</mat-icon>{{ errore() }}</div>
    }
    <mat-card appearance="outlined">
      <table mat-table [dataSource]="importazioni()" data-testid="storico-importazioni">
        <ng-container matColumnDef="quando">
          <th mat-header-cell *matHeaderCellDef>Avviata</th>
          <td mat-cell *matCellDef="let i">
            <div>{{ i.createdAt | date: 'dd/MM/yyyy HH:mm' }}</div>
            <div class="muted">{{ i.createdByName }}</div>
          </td>
        </ng-container>
        <ng-container matColumnDef="file">
          <th mat-header-cell *matHeaderCellDef>File</th>
          <td mat-cell *matCellDef="let i">{{ i.fileName || '—' }}</td>
        </ng-container>
        <ng-container matColumnDef="stato">
          <th mat-header-cell *matHeaderCellDef>Esito</th>
          <td mat-cell *matCellDef="let i" class="esito">
            @if (i.status === 'running') {
              <span>In corso: {{ i.total - i.pending }} di {{ i.total }}</span>
              <mat-progress-bar
                mode="determinate"
                [value]="((i.total - i.pending) / i.total) * 100"
                aria-label="Avanzamento"
              />
            } @else {
              <span class="ok"
                ><strong>{{ i.created }}</strong> creati</span
              >
              @if (i.errors > 0) {
                <span class="ko"
                  ><strong>{{ i.errors }}</strong> non creati</span
                >
              }
            }
          </td>
        </ng-container>
        <ng-container matColumnDef="apri">
          <th mat-header-cell *matHeaderCellDef></th>
          <td mat-cell *matCellDef="let i" class="azioni">
            <mat-icon>{{
              aperta()?.importazione?.id === i.id ? 'expand_less' : 'expand_more'
            }}</mat-icon>
          </td>
        </ng-container>
        <tr mat-header-row *matHeaderRowDef="colonne"></tr>
        <tr
          mat-row
          *matRowDef="let row; columns: colonne"
          class="cliccabile"
          (click)="apri(row)"
          [class.selezionata]="aperta()?.importazione?.id === row.id"
        ></tr>
      </table>
      @if (!caricamento() && importazioni().length === 0) {
        <div class="empty">
          Nessuna importazione. Usa «Importa da file» per caricare gli utenti.
        </div>
      }
    </mat-card>

    @if (aperta(); as d) {
      <mat-card appearance="outlined" class="dettaglio" data-testid="dettaglio-importazione">
        <div class="intestazione">
          <h2>{{ d.importazione.fileName || 'Importazione' }}: esito per persona</h2>
          <span class="spacer"></span>
          @if (d.importazione.errors > 0) {
            <button mat-stroked-button type="button" (click)="scaricaErrori(d)">
              <mat-icon>download</mat-icon>Righe non importate (CSV)
            </button>
          }
        </div>
        <table mat-table [dataSource]="d.rows">
          <ng-container matColumnDef="persona">
            <th mat-header-cell *matHeaderCellDef>Persona</th>
            <td mat-cell *matCellDef="let r">
              <div>{{ r.firstName }} {{ r.lastName }}</div>
              <div class="muted">{{ r.email }}</div>
            </td>
          </ng-container>
          <ng-container matColumnDef="ruoli">
            <th mat-header-cell *matHeaderCellDef>Ruoli</th>
            <td mat-cell *matCellDef="let r">{{ etichette(r.roles) }}</td>
          </ng-container>
          <ng-container matColumnDef="esito">
            <th mat-header-cell *matHeaderCellDef>Esito</th>
            <td mat-cell *matCellDef="let r">
              @switch (r.status) {
                @case ('created') {
                  <span class="stato ok"
                    ><mat-icon aria-hidden="true">check_circle</mat-icon>Creato, invito da
                    inviare</span
                  >
                }
                @case ('error') {
                  <span class="stato ko"
                    ><mat-icon aria-hidden="true">error</mat-icon>{{ r.error }}</span
                  >
                }
                @default {
                  <span class="stato muted"
                    ><mat-icon aria-hidden="true">schedule</mat-icon>In attesa</span
                  >
                }
              }
            </td>
          </ng-container>
          <tr mat-header-row *matHeaderRowDef="colonneRighe"></tr>
          <tr mat-row *matRowDef="let row; columns: colonneRighe"></tr>
        </table>
      </mat-card>
    }
  `,
  styles: `
    .muted,
    .empty {
      color: var(--mat-sys-on-surface-variant);
    }
    .empty {
      padding: 16px;
    }
    .esito {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding-top: 8px;
      padding-bottom: 8px;
      min-width: 180px;
    }
    .ok {
      color: var(--mat-sys-primary);
    }
    .ko {
      color: var(--mat-sys-error);
    }
    .azioni {
      text-align: right;
    }
    .cliccabile {
      cursor: pointer;
    }
    .selezionata {
      background: var(--mat-sys-surface-container);
    }
    .dettaglio {
      margin-top: 16px;
    }
    .intestazione {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 12px 16px 0;
    }
    .intestazione h2 {
      margin: 0;
      font: var(--mat-sys-title-medium);
    }
    .spacer {
      flex: 1;
    }
    .stato {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .stato mat-icon {
      flex: none;
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
  `,
})
export class StoricoImportazioni implements OnInit, OnDestroy {
  private readonly service = inject(UtentiService);

  readonly ruoli = input<RuoloDisponibile[]>([]);
  /** Un'importazione è finita (ha creato utenti): la pagina rilegge l'elenco. */
  readonly terminata = output<void>();

  readonly colonne = ['quando', 'file', 'stato', 'apri'];
  readonly colonneRighe = ['persona', 'ruoli', 'esito'];
  readonly importazioni = signal<Importazione[]>([]);
  readonly aperta = signal<DettaglioImportazione | null>(null);
  readonly caricamento = signal(true);
  readonly errore = signal<string | null>(null);
  private timer: ReturnType<typeof setTimeout> | null = null;
  private distrutto = false;

  async ngOnInit(): Promise<void> {
    await this.aggiorna();
  }

  ngOnDestroy(): void {
    this.distrutto = true;
    if (this.timer) {
      clearTimeout(this.timer);
    }
  }

  etichette(roles: string[]): string {
    return etichetteRuoli(roles, this.ruoli());
  }

  /** Rilegge lo storico (e il dettaglio aperto); continua da sola finché un'importazione è in corso. */
  async aggiorna(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const prima = new Map(this.importazioni().map((i) => [i.id, i.status]));
    try {
      const lista = await this.service.importazioni();
      this.importazioni.set(lista);
      this.errore.set(null);
      const aperta = this.aperta();
      if (aperta) {
        this.aperta.set(await this.service.importazione(aperta.importazione.id));
      }
      if (lista.some((i) => i.status === 'done' && prima.get(i.id) === 'running')) {
        this.terminata.emit();
      }
    } catch (e) {
      this.errore.set((e as Error).message);
    } finally {
      this.caricamento.set(false);
    }
    if (!this.distrutto && this.importazioni().some((i) => i.status === 'running')) {
      this.timer = setTimeout(() => void this.aggiorna(), INTERVALLO_MS);
    }
  }

  async apri(i: Importazione): Promise<void> {
    if (this.aperta()?.importazione.id === i.id) {
      this.aperta.set(null);
      return;
    }
    try {
      this.aperta.set(await this.service.importazione(i.id));
    } catch (e) {
      this.errore.set((e as Error).message);
    }
  }

  scaricaErrori(d: DettaglioImportazione): void {
    const righe = d.rows
      .filter((r) => r.status === 'error')
      .map((r) => ({ ...r, ruoli: this.etichette(r.roles) }));
    const blob = new Blob([csvErrori(righe)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'utenti-non-importati.csv';
    a.click();
    URL.revokeObjectURL(url);
  }
}
