import { firstValueFrom } from 'rxjs';
import { Component, OnInit, inject, input, model, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import {
  MAT_DIALOG_DATA,
  MatDialog,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTableModule } from '@angular/material/table';
import { MatTooltipModule } from '@angular/material/tooltip';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { openConfirm } from '../../shared/dialogo-conferma';
import { ImportaUtentiDialog } from './importa-utenti.dialog';
import { EsitoInvito, RuoloDisponibile, UtenteAzienda, UtentiService } from './utenti.service';

/** Etichetta di un ruolo dal suo codice; un codice che l'azienda non ha più si mostra com'è. */
export function etichettaRuolo(code: string, ruoli: readonly RuoloDisponibile[]): string {
  return ruoli.find((r) => r.code === code)?.label ?? code;
}

/** Ruoli di un utente per l'elenco: più ruoli si sommano (i permessi sono l'unione). */
export function etichetteRuoli(
  codes: readonly string[] | null | undefined,
  ruoli: readonly RuoloDisponibile[],
): string {
  return codes && codes.length ? codes.map((c) => etichettaRuolo(c, ruoli)).join(' + ') : '—';
}

/** Selettore multiplo dei ruoli dell'azienda (dal database): un utente può averne quanti serve. */
@Component({
  selector: 'app-selettore-ruoli',
  imports: [MatFormFieldModule, MatSelectModule],
  template: `
    <mat-form-field>
      <mat-label>Ruoli</mat-label>
      <mat-select
        multiple
        required
        [value]="value()"
        (selectionChange)="value.set($event.value)"
        data-testid="roles"
      >
        @for (role of roles(); track role.code) {
          <mat-option [value]="role.code">{{ role.label }}</mat-option>
        }
      </mat-select>
      <mat-hint
        >Si possono scegliere più ruoli: i permessi dell'utente sono la somma dei loro.</mat-hint
      >
    </mat-form-field>
  `,
  styles: `
    mat-form-field {
      width: 100%;
    }
  `,
})
export class SelettoreRuoli {
  readonly roles = input.required<RuoloDisponibile[]>();
  readonly value = model<string[]>([]);
}

/** Invito di un nuovo utente: riceve per email il link per scegliere la password. */
@Component({
  selector: 'app-invita-utente',
  imports: [
    FormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    SelettoreRuoli,
  ],
  template: `
    <h2 mat-dialog-title>Invita un utente</h2>
    <form #form="ngForm" (ngSubmit)="save()">
      <mat-dialog-content class="form">
        <p class="muted">
          L'utente riceve un'email con un link, valido 72 ore, per scegliere la password.
        </p>
        <div class="row">
          <mat-form-field>
            <mat-label>Nome</mat-label>
            <input
              matInput
              name="firstName"
              [(ngModel)]="user.firstName"
              required
              maxlength="100"
            />
          </mat-form-field>
          <mat-form-field>
            <mat-label>Cognome</mat-label>
            <input matInput name="lastName" [(ngModel)]="user.lastName" required maxlength="100" />
          </mat-form-field>
        </div>
        <mat-form-field>
          <mat-label>Email</mat-label>
          <input
            matInput
            autocomplete="off"
            spellcheck="false"
            type="email"
            name="email"
            [(ngModel)]="user.email"
            required
            email
          />
          <mat-hint>È anche il nome con cui l'utente accede</mat-hint>
        </mat-form-field>
        <app-selettore-ruoli [roles]="data.roles" [(value)]="roles" />
        @if (error()) {
          <div class="banner error" role="alert">{{ error() }}</div>
        }
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close>Annulla</button>
        <button
          mat-flat-button
          type="submit"
          [disabled]="form.invalid || saving() || roles().length === 0"
          data-testid="invite-user"
        >
          Invia invito
        </button>
      </mat-dialog-actions>
    </form>
  `,
  styles: `
    .form {
      display: flex;
      flex-direction: column;
      gap: 4px;
      min-width: min(480px, 80vw);
    }
    .row {
      display: flex;
      gap: 12px;
    }
    .row mat-form-field {
      flex: 1;
    }
    .muted {
      color: var(--mat-sys-on-surface-variant);
    }
  `,
})
export class InvitaUtenteDialog {
  readonly data = inject<{ roles: RuoloDisponibile[] }>(MAT_DIALOG_DATA);
  private readonly service = inject(UtentiService);
  private readonly ref = inject(MatDialogRef<InvitaUtenteDialog, EsitoInvito>);
  readonly user = { email: '', firstName: '', lastName: '' };
  readonly roles = signal<string[]>(
    this.data.roles.some((r) => r.code === 'operator') ? ['operator'] : [],
  );
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);

  async save(): Promise<void> {
    this.saving.set(true);
    this.error.set(null);
    try {
      this.ref.close(await this.service.invite({ ...this.user, roles: this.roles() }));
    } catch (e) {
      this.error.set((e as Error).message);
      this.saving.set(false);
    }
  }
}

/** Cambio dei ruoli di un utente: i permessi si applicano al prossimo accesso o rinnovo della sessione. */
@Component({
  selector: 'app-ruoli-utente',
  imports: [MatButtonModule, MatDialogModule, SelettoreRuoli],
  template: `
    <h2 mat-dialog-title>Ruoli di {{ data.user.username }}</h2>
    <mat-dialog-content class="form">
      <app-selettore-ruoli [roles]="data.roles" [(value)]="roles" />
      <p class="muted" data-testid="roles-timing">
        I permessi si applicano all'utente dal suo prossimo accesso o rinnovo della sessione.
        Togliere un ruolo non revoca subito ciò che la sessione già porta: per bloccare una persona,
        disattivala.
      </p>
      @if (error()) {
        <div class="banner error" role="alert">{{ error() }}</div>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button mat-dialog-close>Annulla</button>
      <button
        mat-flat-button
        (click)="save()"
        [disabled]="saving() || roles().length === 0"
        data-testid="save-roles"
      >
        Salva
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .form {
      min-width: min(480px, 80vw);
    }
    .muted {
      color: var(--mat-sys-on-surface-variant);
    }
  `,
})
export class RuoliUtenteDialog {
  readonly data = inject<{ user: UtenteAzienda; roles: RuoloDisponibile[] }>(MAT_DIALOG_DATA);
  private readonly service = inject(UtentiService);
  private readonly ref = inject(MatDialogRef<RuoliUtenteDialog, UtenteAzienda>);
  readonly roles = signal<string[]>([...this.data.user.roles]);
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);

  async save(): Promise<void> {
    this.saving.set(true);
    this.error.set(null);
    try {
      this.ref.close(await this.service.update(this.data.user.id, { roles: this.roles() }));
    } catch (e) {
      this.error.set((e as Error).message);
      this.saving.set(false);
    }
  }
}

/** Utenti dell'azienda: inviti, ruoli e disattivazione. Solo per chi ha `users:manage`. */
@Component({
  selector: 'app-utenti',
  imports: [MatButtonModule, MatCardModule, MatIconModule, MatTableModule, MatTooltipModule],
  template: `
    <div class="page">
      <div class="page-header">
        <h1>Utenti</h1>
        <span class="subtitle">{{ users().length }} nell'azienda</span>
        <span class="spacer"></span>
        <button
          mat-stroked-button
          (click)="importa()"
          [disabled]="!roles() || loading()"
          data-testid="import-users"
        >
          <mat-icon>upload_file</mat-icon>Importa da file
        </button>
        <button mat-flat-button (click)="invite()" [disabled]="!roles()" data-testid="new-user">
          <mat-icon>person_add</mat-icon>Invita utente
        </button>
      </div>

      @if (error()) {
        <div class="banner error" role="alert"><mat-icon>error</mat-icon>{{ error() }}</div>
      }

      <mat-card appearance="outlined">
        <table mat-table [dataSource]="users()">
          <ng-container matColumnDef="name">
            <th mat-header-cell *matHeaderCellDef>Utente</th>
            <td mat-cell *matCellDef="let u">
              <div class="name">{{ fullName(u) }}</div>
              <div class="muted">{{ u.email || u.username }}</div>
            </td>
          </ng-container>
          <ng-container matColumnDef="roles">
            <th mat-header-cell *matHeaderCellDef>Ruoli</th>
            <td mat-cell *matCellDef="let u">{{ ruoliDi(u) }}</td>
          </ng-container>
          <ng-container matColumnDef="status">
            <th mat-header-cell *matHeaderCellDef>Stato</th>
            <td mat-cell *matCellDef="let u">
              <span class="status" [class.todo]="!u.enabled">{{
                u.enabled ? 'Attivo' : 'Disattivato'
              }}</span>
            </td>
          </ng-container>
          <ng-container matColumnDef="actions">
            <th mat-header-cell *matHeaderCellDef></th>
            <td mat-cell *matCellDef="let u" class="actions">
              <button
                mat-icon-button
                matTooltip="Cambia ruoli"
                aria-label="Cambia ruoli"
                (click)="editRoles(u)"
                [disabled]="busy()"
              >
                <mat-icon>badge</mat-icon>
              </button>
              <button
                mat-icon-button
                matTooltip="Reinvia invito"
                aria-label="Reinvia invito"
                (click)="reinvite(u)"
                [disabled]="busy() || !u.enabled"
              >
                <mat-icon>forward_to_inbox</mat-icon>
              </button>
              <button
                mat-icon-button
                [matTooltip]="u.enabled ? 'Disattiva' : 'Riattiva'"
                [attr.aria-label]="u.enabled ? 'Disattiva' : 'Riattiva'"
                (click)="toggle(u)"
                [disabled]="busy() || isMe(u)"
                data-testid="toggle-user"
              >
                <mat-icon>{{ u.enabled ? 'person_off' : 'person' }}</mat-icon>
              </button>
            </td>
          </ng-container>
          <tr mat-header-row *matHeaderRowDef="columns"></tr>
          <tr mat-row *matRowDef="let row; columns: columns"></tr>
        </table>
        @if (!loading() && users().length === 0) {
          <div class="empty">Nessun utente. Usa «Invita utente» per aggiungere il primo.</div>
        }
      </mat-card>
    </div>
  `,
  styles: `
    .name {
      font-weight: 500;
    }
    .muted,
    .empty {
      color: var(--mat-sys-on-surface-variant);
    }
    .empty {
      padding: 16px;
    }
    .actions {
      text-align: right;
      white-space: nowrap;
    }
  `,
})
export class UtentiPage implements OnInit {
  private readonly service = inject(UtentiService);
  private readonly profile = inject(ProfiloService);
  private readonly dialog = inject(MatDialog);
  private readonly snack = inject(MatSnackBar);

  readonly columns = ['name', 'roles', 'status', 'actions'];
  readonly users = signal<UtenteAzienda[]>([]);
  readonly roles = signal<RuoloDisponibile[] | null>(null);
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);

  async ngOnInit(): Promise<void> {
    await this.reload();
  }

  ruoliDi(u: UtenteAzienda): string {
    return etichetteRuoli(u.roles, this.roles() ?? []);
  }

  fullName(u: UtenteAzienda): string {
    return [u.firstName, u.lastName].filter(Boolean).join(' ') || u.username;
  }

  isMe(u: UtenteAzienda): boolean {
    return u.id === this.profile.me()?.userId;
  }

  async invite(): Promise<void> {
    const roles = this.roles();
    if (!roles) {
      return;
    }
    const created = await firstValueFrom(
      this.dialog.open(InvitaUtenteDialog, { data: { roles } }).afterClosed(),
    );
    if (created) {
      // L'utente esiste sempre; se la posta non è partita si dice di reinviare l'invito, non di ricrearlo.
      const message = created.invitoInviato
        ? `Invito inviato a ${created.user.email}`
        : `Utente creato ma invito non inviato (${created.errore}): usa «Reinvia invito»`;
      this.snack.open(message, 'Chiudi', { duration: created.invitoInviato ? 5000 : 12000 });
      await this.reload();
    }
  }

  async importa(): Promise<void> {
    const roles = this.roles();
    if (!roles) {
      return;
    }
    const creati = await firstValueFrom(
      this.dialog
        .open(ImportaUtentiDialog, {
          data: { roles, users: this.users() },
          width: 'min(1100px, 96vw)',
          maxWidth: '96vw',
        })
        .afterClosed(),
    );
    if (creati) {
      await this.reload();
    }
  }

  async editRoles(user: UtenteAzienda): Promise<void> {
    const roles = this.roles();
    if (!roles) {
      return;
    }
    const updated = await firstValueFrom(
      this.dialog.open(RuoliUtenteDialog, { data: { user, roles } }).afterClosed(),
    );
    if (updated) {
      await this.reload();
    }
  }

  async reinvite(user: UtenteAzienda): Promise<void> {
    await this.run(async () => {
      await this.service.reinvite(user.id);
      this.snack.open(`Invito reinviato a ${user.email}`, 'Chiudi', { duration: 5000 });
    });
  }

  async toggle(user: UtenteAzienda): Promise<void> {
    if (user.enabled) {
      const ok = await openConfirm(this.dialog, {
        title: "Disattivare l'utente?",
        message: `${this.fullName(user)} non potrà più accedere e le sue sessioni aperte si chiudono. I dati restano.`,
        confirm: 'Disattiva',
      });
      if (!ok) {
        return;
      }
    }
    await this.run(async () => {
      await this.service.update(user.id, { enabled: !user.enabled });
      await this.reload();
    });
  }

  private async run(work: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await work();
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.busy.set(false);
    }
  }

  private async reload(): Promise<void> {
    this.loading.set(true);
    try {
      const [users, roles] = await Promise.all([this.service.list(), this.service.roles()]);
      this.users.set(users);
      this.roles.set(roles);
      this.error.set(null);
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.loading.set(false);
    }
  }
}
