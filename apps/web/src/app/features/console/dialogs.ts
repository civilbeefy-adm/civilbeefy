import { Component, inject, signal } from '@angular/core';
import { Clipboard } from '@angular/cdk/clipboard';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { provideNativeDateAdapter } from '@angular/material/core';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { uuidv7 } from '../../shared/uuid';
import { PERMISSION_LABELS } from '../../core/profilo/profilo.service';
import {
  Catalog,
  ConsoleApiService,
  NuovoUtenteInput,
  TenantCreato,
  RuoloAzienda,
} from './console-api.service';
import { FEATURE_LABELS, endOfDayIso, normalizeRoles, roleLabel, slugify } from './console-labels';

/** Password provvisoria: mostrata una sola volta, da consegnare all'utente. */
@Component({
  selector: 'app-console-password',
  imports: [MatDialogModule, MatButtonModule, MatIconModule],
  template: `
    <h2 mat-dialog-title>Password provvisoria</h2>
    <mat-dialog-content>
      <p>
        Consegna a <strong>{{ data.username }}</strong> questa password in modo riservato (non per
        email insieme al nome utente). Al primo accesso dovrà sceglierne una nuova.
      </p>
      <div class="secret">
        <code data-testid="temporary-password">{{ data.password }}</code>
        <button mat-stroked-button (click)="copy()">
          <mat-icon>{{ copied() ? 'check' : 'content_copy' }}</mat-icon>{{
            copied() ? 'Copiata' : 'Copia'
          }}
        </button>
      </div>
      <p class="muted">Indirizzo per accedere: {{ loginUrl }}</p>
      <p class="muted">
        Non viene salvata da nessuna parte: chiudendo questa finestra non sarà più visibile.
      </p>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-flat-button mat-dialog-close>Fatto</button>
    </mat-dialog-actions>
  `,
  styles: `
    .secret {
      display: flex;
      align-items: center;
      gap: 12px;
      margin: 16px 0;
    }
    code {
      font: var(--mat-sys-title-medium);
      letter-spacing: 1px;
      padding: 8px 12px;
      border-radius: var(--mat-sys-corner-small);
      background: var(--mat-sys-surface-container-high);
    }
  `,
})
export class PasswordDialog {
  readonly data = inject<{ username: string; password: string }>(MAT_DIALOG_DATA);
  private readonly clipboard = inject(Clipboard);
  readonly copied = signal(false);
  readonly loginUrl = new URL('.', document.baseURI).href;

  copy(): void {
    this.copied.set(this.clipboard.copy(this.data.password));
  }
}

/** Nuovo utente di un'azienda. */
@Component({
  selector: 'app-console-new-user',
  imports: [
    FormsModule,
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
  ],
  template: `
    <h2 mat-dialog-title>Nuovo utente · {{ data.tenantName }}</h2>
    <form (ngSubmit)="save()" #form="ngForm">
      <mat-dialog-content class="form">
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
          <input matInput autocomplete="off" spellcheck="false" type="email" name="email" [(ngModel)]="user.email" required email />
        </mat-form-field>
        <mat-form-field>
          <mat-label>Nome utente</mat-label>
          <input
            matInput
            name="username"
            [(ngModel)]="user.username"
            required
            pattern="[a-zA-Z0-9._@-]{3,60}"
          />
          <mat-hint>Es. mario.rossi: senza spazi</mat-hint>
        </mat-form-field>
        <mat-form-field>
          <mat-label>Ruoli</mat-label>
          <mat-select
            name="roles"
            multiple
            [ngModel]="user.roles"
            (ngModelChange)="setRoles($event)"
            required
          >
            @for (role of data.roles; track role) {
              <mat-option [value]="role">{{ roleLabel(role) }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
        @if (error()) {
          <div class="banner error" role="alert">{{ error() }}</div>
        }
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close>Annulla</button>
        <button
          mat-flat-button
          type="submit"
          [disabled]="form.invalid || saving()"
          data-testid="create-user"
        >
          Crea utente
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
  `,
})
export class NuovoUtenteDialog {
  readonly data = inject<{ tenantId: string; tenantName: string; roles: string[] }>(
    MAT_DIALOG_DATA,
  );
  private readonly api = inject(ConsoleApiService);
  private readonly ref = inject(
    MatDialogRef<NuovoUtenteDialog, { username: string; password: string }>,
  );
  readonly user: NuovoUtenteInput = {
    username: '',
    email: '',
    firstName: '',
    lastName: '',
    roles: ['operator'],
  };
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);
  readonly roleLabel = roleLabel;

  /** Un ruolo d'account e uno di settore al massimo: scegliendone uno, l'altro dello stesso gruppo si toglie. */
  setRoles(selected: string[]): void {
    this.user.roles = normalizeRoles(selected, this.user.roles);
  }

  async save(): Promise<void> {
    this.saving.set(true);
    this.error.set(null);
    try {
      const created = await this.api.createUser(this.data.tenantId, { ...this.user });
      this.ref.close({ username: created.user.username, password: created.temporaryPassword });
    } catch (e) {
      this.error.set((e as Error).message);
      this.saving.set(false);
    }
  }
}

/** Crea o modifica un ruolo personalizzato dell'azienda: nome breve e permessi concessi. */
@Component({
  selector: 'app-console-ruolo',
  imports: [
    FormsModule,
    MatButtonModule,
    MatCheckboxModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
  ],
  template: `
    <h2 mat-dialog-title>{{ data.role ? 'Modifica ruolo' : 'Nuovo ruolo' }}</h2>
    <mat-dialog-content>
      <p class="muted">
        Ruolo di <strong>{{ data.tenantName }}</strong
        >. Si aggiunge al ruolo base dell'utente; chi lo ha riceve i permessi scelti. Modificare i
        permessi di un ruolo già assegnato disconnette i suoi utenti.
      </p>
      <form class="form" #f="ngForm">
        <mat-form-field>
          <mat-label>Nome</mat-label>
          <input
            matInput
            name="name"
            [(ngModel)]="name"
            [disabled]="!!data.role"
            required
            pattern="[a-z0-9-]{2,40}"
            data-testid="role-name"
          />
          <mat-hint>2-40 caratteri: minuscole, cifre e trattini (es. contabile)</mat-hint>
        </mat-form-field>
        <div class="permissions" role="group" aria-label="Permessi">
          @for (permission of data.permissions; track permission) {
            <mat-checkbox
              [checked]="selected.has(permission)"
              (change)="toggle(permission, $event.checked)"
              >{{ permissionLabel(permission) }}</mat-checkbox
            >
          }
        </div>
        @if (error()) {
          <div class="banner error" role="alert">{{ error() }}</div>
        }
      </form>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button mat-dialog-close>Annulla</button>
      <button
        mat-flat-button
        (click)="save()"
        [disabled]="saving() || !f.valid || selected.size === 0"
        data-testid="save-role"
      >
        Salva
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .form {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .permissions {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
      max-height: 320px;
      overflow: auto;
    }
    .muted {
      color: var(--mat-sys-on-surface-variant);
    }
  `,
})
export class RuoloDialog {
  readonly data = inject<{
    tenantId: string;
    tenantName: string;
    permissions: string[];
    role: RuoloAzienda | null;
  }>(MAT_DIALOG_DATA);
  private readonly api = inject(ConsoleApiService);
  private readonly ref = inject(MatDialogRef<RuoloDialog, RuoloAzienda>);
  name = this.data.role?.name ?? '';
  readonly selected = new Set<string>(this.data.role?.permissions ?? []);
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);
  readonly permissionLabel = (code: string): string => PERMISSION_LABELS[code] ?? code;

  toggle(permission: string, on: boolean): void {
    if (on) {
      this.selected.add(permission);
    } else {
      this.selected.delete(permission);
    }
  }

  async save(): Promise<void> {
    this.saving.set(true);
    this.error.set(null);
    try {
      // L'ordine è quello del catalogo, non quello dei clic.
      const permissions = this.data.permissions.filter((p) => this.selected.has(p));
      this.ref.close(await this.api.saveRole(this.data.tenantId, this.name.trim(), permissions));
    } catch (e) {
      this.error.set((e as Error).message);
      this.saving.set(false);
    }
  }
}
