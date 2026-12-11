import { DatePipe } from '@angular/common';
import { Component, effect, inject, input, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTableModule } from '@angular/material/table';
import { MatTooltipModule } from '@angular/material/tooltip';
import { firstValueFrom } from 'rxjs';
import { uuidv7 } from '../../shared/uuid';
import { Contratto, ConsoleApiService, VersioneContratto } from './console-api.service';
import { ContrattoDialog, VersioniContrattoDialog } from './contratti-dialogs';

/** Contratti di un'azienda (voce 1.3, docs/moduli/contratto.md): solo per gli amministratori della piattaforma. */
@Component({
  selector: 'app-console-contratti',
  imports: [
    DatePipe,
    MatButtonModule,
    MatCardModule,
    MatIconModule,
    MatProgressBarModule,
    MatTableModule,
    MatTooltipModule,
  ],
  template: `
    <mat-card appearance="outlined" data-testid="contracts-card">
      <mat-card-header>
        <mat-card-title>Contratti</mat-card-title>
        <mat-card-subtitle>
          Visibili solo alla piattaforma. File di qualunque tipo, fino a 50 MB; non si cancellano:
          un file sbagliato si corregge con una nuova versione.
        </mat-card-subtitle>
      </mat-card-header>
      <mat-card-content>
        @if (busy()) {
          <mat-progress-bar mode="indeterminate" />
        }
        <div class="toolbar">
          <button
            mat-flat-button
            (click)="edit(null)"
            [disabled]="busy()"
            data-testid="new-contract"
          >
            <mat-icon>add</mat-icon> Nuovo contratto
          </button>
        </div>
        @if (contracts().length === 0 && loaded()) {
          <p class="muted" data-testid="no-contracts">Nessun contratto.</p>
        } @else {
          <table mat-table [dataSource]="contracts()" class="full-width">
            <ng-container matColumnDef="title">
              <th mat-header-cell *matHeaderCellDef>Titolo</th>
              <td mat-cell *matCellDef="let c">{{ c.title }}</td>
            </ng-container>
            <ng-container matColumnDef="signedOn">
              <th mat-header-cell *matHeaderCellDef>Firma</th>
              <td mat-cell *matCellDef="let c">
                {{ c.signedOn ? (c.signedOn | date: 'd MMM y') : '—' }}
              </td>
            </ng-container>
            <ng-container matColumnDef="startsOn">
              <th mat-header-cell *matHeaderCellDef>Decorrenza</th>
              <td mat-cell *matCellDef="let c">
                {{ c.startsOn ? (c.startsOn | date: 'd MMM y') : '—' }}
              </td>
            </ng-container>
            <ng-container matColumnDef="endsOn">
              <th mat-header-cell *matHeaderCellDef>Scadenza</th>
              <td mat-cell *matCellDef="let c">
                {{ c.endsOn ? (c.endsOn | date: 'd MMM y') : 'Tempo indeterminato' }}
              </td>
            </ng-container>
            <ng-container matColumnDef="file">
              <th mat-header-cell *matHeaderCellDef>Ultima versione</th>
              <td mat-cell *matCellDef="let c">
                @if (c.currentFile; as f) {
                  {{ f.fileName }}
                  <span class="muted"
                    >· {{ f.uploadedAt | date: 'd MMM y' }} · v{{ c.fileVersions }}</span
                  >
                } @else {
                  <span class="muted">Nessun file</span>
                }
              </td>
            </ng-container>
            <ng-container matColumnDef="actions">
              <th mat-header-cell *matHeaderCellDef></th>
              <td mat-cell *matCellDef="let c">
                <button
                  mat-icon-button
                  matTooltip="Scarica l'ultima versione"
                  aria-label="Scarica l'ultima versione"
                  [disabled]="busy() || !c.currentFile"
                  (click)="download(c, c.currentFile)"
                  data-testid="download"
                >
                  <mat-icon>download</mat-icon>
                </button>
                <button
                  mat-icon-button
                  [matTooltip]="c.currentFile ? 'Nuova versione del file' : 'Carica il file'"
                  [attr.aria-label]="c.currentFile ? 'Nuova versione del file' : 'Carica il file'"
                  [disabled]="busy()"
                  (click)="picker.click()"
                  data-testid="upload"
                >
                  <mat-icon>upload_file</mat-icon>
                </button>
                <input #picker type="file" hidden (change)="upload(c, picker)" />
                <button
                  mat-icon-button
                  matTooltip="Storico delle versioni"
                  aria-label="Storico delle versioni"
                  [disabled]="busy() || !c.currentFile"
                  (click)="history(c)"
                  data-testid="history"
                >
                  <mat-icon>history</mat-icon>
                </button>
                <button
                  mat-icon-button
                  matTooltip="Modifica i dati"
                  aria-label="Modifica i dati"
                  [disabled]="busy()"
                  (click)="edit(c)"
                  data-testid="edit"
                >
                  <mat-icon>edit</mat-icon>
                </button>
              </td>
            </ng-container>
            <tr mat-header-row *matHeaderRowDef="columns"></tr>
            <tr mat-row *matRowDef="let row; columns: columns"></tr>
          </table>
        }
      </mat-card-content>
    </mat-card>
  `,
  styles: `
    .toolbar {
      display: flex;
      justify-content: flex-end;
      margin-bottom: 12px;
    }
    .full-width {
      width: 100%;
    }
    .muted {
      color: var(--mat-sys-on-surface-variant);
    }
  `,
})
export class ContrattiTenantComponent {
  readonly tenantId = input.required<string>();

  private readonly api = inject(ConsoleApiService);
  private readonly dialog = inject(MatDialog);
  private readonly snack = inject(MatSnackBar);

  readonly columns = ['title', 'signedOn', 'startsOn', 'endsOn', 'file', 'actions'];
  readonly contracts = signal<Contratto[]>([]);
  readonly loaded = signal(false);
  readonly busy = signal(false);

  constructor() {
    effect(() => {
      const id = this.tenantId();
      void this.reload(id);
    });
  }

  async edit(contract: Contratto | null): Promise<void> {
    const input = await firstValueFrom(
      this.dialog.open(ContrattoDialog, { data: { contratto: contract } }).afterClosed(),
    );
    if (!input) {
      return;
    }
    await this.run(
      () => this.api.saveContract(this.tenantId(), contract?.id ?? uuidv7(), input),
      contract ? 'Contratto aggiornato' : 'Contratto creato: carica ora il file',
    );
  }

  async upload(contract: Contratto, picker: HTMLInputElement): Promise<void> {
    const file = picker.files?.[0];
    picker.value = '';
    if (!file) {
      return;
    }
    await this.run(
      () => this.api.uploadContractFile(this.tenantId(), contract.id, file),
      `${file.name} caricato`,
    );
  }

  async history(contract: Contratto): Promise<void> {
    this.busy.set(true);
    try {
      const versioni = await this.api.contractVersions(this.tenantId(), contract.id);
      this.busy.set(false);
      const choice = await firstValueFrom(
        this.dialog
          .open(VersioniContrattoDialog, { data: { titolo: contract.title, versioni } })
          .afterClosed(),
      );
      if (choice) {
        await this.download(contract, choice as VersioneContratto);
      }
    } catch (e) {
      this.busy.set(false);
      this.snack.open((e as Error).message, 'OK');
    }
  }

  /** Chiede un URL firmato di 10 minuti: il file arriva sempre come allegato, non si apre nel browser. */
  async download(contract: Contratto, version: VersioneContratto): Promise<void> {
    this.busy.set(true);
    try {
      const url = await this.api.contractDownloadUrl(this.tenantId(), contract.id, version.id);
      const link = document.createElement('a');
      link.href = url;
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (e) {
      this.snack.open((e as Error).message, 'OK');
    } finally {
      this.busy.set(false);
    }
  }

  private async reload(tenantId: string): Promise<void> {
    try {
      this.contracts.set(await this.api.contracts(tenantId));
    } catch (e) {
      this.snack.open((e as Error).message, 'OK');
    } finally {
      this.loaded.set(true);
    }
  }

  private async run(action: () => Promise<unknown>, done: string): Promise<void> {
    this.busy.set(true);
    try {
      await action();
      this.snack.open(done, undefined, { duration: 2500 });
      await this.reload(this.tenantId());
    } catch (e) {
      this.snack.open((e as Error).message, 'OK');
    } finally {
      this.busy.set(false);
    }
  }
}
