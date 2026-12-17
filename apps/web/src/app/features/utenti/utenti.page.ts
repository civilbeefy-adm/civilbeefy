import { firstValueFrom } from 'rxjs';
import { Component, OnInit, computed, inject, input, model, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatCheckboxModule } from '@angular/material/checkbox';
import {
  MAT_DIALOG_DATA,
  MatDialog,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorIntl, MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTableModule } from '@angular/material/table';
import { MatTabsModule } from '@angular/material/tabs';
import { MatTooltipModule } from '@angular/material/tooltip';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { openConfirm } from '../../shared/dialogo-conferma';
import { paginatoreItaliano } from '../../shared/paginator-it';
import { ImportaUtentiDialog } from './importa-utenti.dialog';
import { StoricoImportazioni } from './storico-importazioni.component';
import {
  etichetteRuoli,
  filtraUtenti,
  nomeCompleto,
  ordinaPerGerarchia,
  testoInvito,
} from './utenti.logica';
import { EsitoInvito, RuoloDisponibile, UtenteAzienda, UtentiService } from './utenti.service';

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
    MatCheckboxModule,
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
          L'utente riceve un'email con un link, valido 72 ore, per scegliere la password. Puoi anche
          crearlo ora e mandare l'invito più tardi dall'elenco.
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
        <mat-checkbox name="sendInvite" [(ngModel)]="sendInvite" data-testid="send-invite">
          Manda subito l'email d'invito
        </mat-checkbox>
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
          {{ sendInvite ? 'Invia invito' : 'Crea utente' }}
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
  sendInvite = true;
  readonly roles = signal<string[]>(
    this.data.roles.some((r) => r.code === 'operator') ? ['operator'] : [],
  );
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);

  async save(): Promise<void> {
    this.saving.set(true);
    this.error.set(null);
    try {
      this.ref.close(
        await this.service.invite({
          ...this.user,
          roles: this.roles(),
          sendInvite: this.sendInvite,
        }),
      );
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

/** Posti per pagina proposti; la scelta si ricorda nel browser. */
const DIMENSIONI_PAGINA = [20, 50, 100];
const CHIAVE_DIMENSIONE = 'civil-beefy.utenti.pagina';
/** Inviti mandati insieme nell'invio multiplo. */
const INVITI_PARALLELI = 4;

function dimensioneSalvata(): number {
  const n = Number(globalThis.localStorage?.getItem(CHIAVE_DIMENSIONE));
  return DIMENSIONI_PAGINA.includes(n) ? n : DIMENSIONI_PAGINA[0];
}

/**
 * Utenti dell'azienda: inviti, ruoli e disattivazione, con ricerca, ordine per gerarchia e paginazione; nella scheda
 * «Importazioni» lo storico delle importazioni da file. Solo per chi ha `users:manage`.
 */
@Component({
  selector: 'app-utenti',
  imports: [
    FormsModule,
    MatButtonModule,
    MatCardModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatPaginatorModule,
    MatTableModule,
    MatTabsModule,
    MatTooltipModule,
    StoricoImportazioni,
  ],
  providers: [{ provide: MatPaginatorIntl, useFactory: paginatoreItaliano }],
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

      <mat-tab-group
        [(selectedIndex)]="scheda"
        (selectedIndexChange)="cambiaScheda($event)"
        animationDuration="0ms"
      >
        <mat-tab label="Utenti">
          <div class="strumenti">
            <mat-form-field class="ricerca" subscriptSizing="dynamic">
              <mat-icon matPrefix>search</mat-icon>
              <mat-label>Cerca</mat-label>
              <input
                matInput
                [ngModel]="ricerca()"
                (ngModelChange)="cerca($event)"
                placeholder="Nome, email, ruolo, stato, invito…"
                data-testid="search-users"
              />
              @if (ricerca()) {
                <button
                  matSuffix
                  mat-icon-button
                  aria-label="Svuota la ricerca"
                  (click)="cerca('')"
                >
                  <mat-icon>close</mat-icon>
                </button>
              }
            </mat-form-field>
            <span class="spacer"></span>
            @if (daInvitare().length > 0) {
              <button
                mat-button
                type="button"
                (click)="selezionaDaInvitare()"
                data-testid="select-not-invited"
              >
                Seleziona chi non ha l'invito ({{ daInvitare().length }})
              </button>
            }
            <button
              mat-stroked-button
              type="button"
              (click)="invitaSelezionati()"
              [disabled]="busy() || selezionati().length === 0"
              data-testid="invite-selected"
            >
              <mat-icon>forward_to_inbox</mat-icon>Invia invito ({{ selezionati().length }})
            </button>
          </div>

          <mat-card appearance="outlined">
            <table mat-table [dataSource]="pagina()">
              <ng-container matColumnDef="select">
                <th mat-header-cell *matHeaderCellDef>
                  <mat-checkbox
                    [checked]="tuttiSelezionati()"
                    [indeterminate]="selezionati().length > 0 && !tuttiSelezionati()"
                    (change)="selezionaTutti($event.checked)"
                    aria-label="Seleziona tutti gli utenti trovati"
                  />
                </th>
                <td mat-cell *matCellDef="let u">
                  <mat-checkbox
                    [checked]="selezione().has(u.id)"
                    [disabled]="!u.enabled"
                    (change)="seleziona(u, $event.checked)"
                    [attr.aria-label]="'Seleziona ' + fullName(u)"
                  />
                </td>
              </ng-container>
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
              <ng-container matColumnDef="invite">
                <th mat-header-cell *matHeaderCellDef>Invito</th>
                <td mat-cell *matCellDef="let u">
                  <span [class.muted]="!!u.invitedAt" [class.da-inviare]="!u.invitedAt">{{
                    invitoDi(u)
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
                    [matTooltip]="u.invitedAt ? 'Reinvia invito' : 'Invia invito'"
                    [attr.aria-label]="u.invitedAt ? 'Reinvia invito' : 'Invia invito'"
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
            } @else if (!loading() && trovati().length === 0) {
              <div class="empty">Nessun utente corrisponde alla ricerca.</div>
            }
            <mat-paginator
              [length]="trovati().length"
              [pageIndex]="indicePagina()"
              [pageSize]="dimensionePagina()"
              [pageSizeOptions]="dimensioni"
              (page)="cambiaPagina($event)"
              showFirstLastButtons
            />
          </mat-card>
        </mat-tab>
        <mat-tab label="Importazioni">
          <ng-template matTabContent>
            <app-storico-importazioni [ruoli]="roles() ?? []" (terminata)="reload()" />
          </ng-template>
        </mat-tab>
      </mat-tab-group>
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
    .da-inviare {
      color: var(--mat-sys-error);
    }
    .empty {
      padding: 16px;
    }
    .actions {
      text-align: right;
      white-space: nowrap;
    }
    .strumenti {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 12px;
      margin: 16px 0 12px;
    }
    .ricerca {
      width: min(420px, 100%);
    }
    .spacer {
      flex: 1;
    }
    app-storico-importazioni {
      display: block;
      margin-top: 16px;
    }
  `,
})
export class UtentiPage implements OnInit {
  private readonly service = inject(UtentiService);
  private readonly profile = inject(ProfiloService);
  private readonly dialog = inject(MatDialog);
  private readonly snack = inject(MatSnackBar);

  readonly columns = ['select', 'name', 'roles', 'status', 'invite', 'actions'];
  readonly dimensioni = DIMENSIONI_PAGINA;
  readonly users = signal<UtenteAzienda[]>([]);
  readonly roles = signal<RuoloDisponibile[] | null>(null);
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  scheda = 0;

  readonly ricerca = signal('');
  readonly indicePagina = signal(0);
  readonly dimensionePagina = signal(dimensioneSalvata());
  readonly selezione = signal<ReadonlySet<string>>(new Set());

  /** Utenti trovati dalla ricerca, dal ruolo più alto al più basso. */
  readonly trovati = computed(() =>
    ordinaPerGerarchia(filtraUtenti(this.users(), this.ricerca(), this.roles() ?? [])),
  );
  readonly pagina = computed(() => {
    const da = this.indicePagina() * this.dimensionePagina();
    return this.trovati().slice(da, da + this.dimensionePagina());
  });
  /** Utenti attivi tra quelli trovati: solo a loro si può mandare l'invito. */
  private readonly selezionabili = computed(() => this.trovati().filter((u) => u.enabled));
  readonly selezionati = computed(() => this.users().filter((u) => this.selezione().has(u.id)));
  readonly tuttiSelezionati = computed(
    () =>
      this.selezionabili().length > 0 &&
      this.selezionabili().every((u) => this.selezione().has(u.id)),
  );
  readonly daInvitare = computed(() => this.selezionabili().filter((u) => !u.invitedAt));

  async ngOnInit(): Promise<void> {
    await this.reload();
  }

  ruoliDi(u: UtenteAzienda): string {
    return etichetteRuoli(u.roles, this.roles() ?? []);
  }

  invitoDi(u: UtenteAzienda): string {
    return testoInvito(u);
  }

  fullName(u: UtenteAzienda): string {
    return nomeCompleto(u);
  }

  isMe(u: UtenteAzienda): boolean {
    return u.id === this.profile.me()?.userId;
  }

  /**
   * Tornando su «Utenti» l'elenco si rilegge sempre (un'importazione può aver creato utenti nel frattempo);
   * «Importazioni» si rilegge da sola a ogni apertura.
   */
  cambiaScheda(indice: number): void {
    if (indice === 0) {
      void this.reload();
    }
  }

  cerca(testo: string): void {
    this.ricerca.set(testo);
    this.indicePagina.set(0);
  }

  cambiaPagina(evento: PageEvent): void {
    this.indicePagina.set(evento.pageIndex);
    this.dimensionePagina.set(evento.pageSize);
    globalThis.localStorage?.setItem(CHIAVE_DIMENSIONE, String(evento.pageSize));
  }

  seleziona(u: UtenteAzienda, scelto: boolean): void {
    const s = new Set(this.selezione());
    if (scelto) {
      s.add(u.id);
    } else {
      s.delete(u.id);
    }
    this.selezione.set(s);
  }

  /** Seleziona (o deseleziona) tutti gli utenti attivi trovati dalla ricerca, su tutte le pagine. */
  selezionaTutti(scelto: boolean): void {
    this.selezione.set(scelto ? new Set(this.selezionabili().map((u) => u.id)) : new Set());
  }

  selezionaDaInvitare(): void {
    this.selezione.set(new Set(this.daInvitare().map((u) => u.id)));
  }

  /** Manda l'invito agli utenti selezionati, pochi alla volta; alla fine dice quanti sono partiti e quanti no. */
  async invitaSelezionati(): Promise<void> {
    const coda = [...this.selezionati()];
    if (coda.length === 0) {
      return;
    }
    const falliti: string[] = [];
    let inviati = 0;
    await this.run(async () => {
      const lavoratore = async () => {
        for (let u = coda.shift(); u; u = coda.shift()) {
          try {
            await this.service.reinvite(u.id);
            inviati++;
          } catch (e) {
            falliti.push(`${this.fullName(u)}: ${(e as Error).message}`);
          }
        }
      };
      await Promise.all(Array.from({ length: INVITI_PARALLELI }, lavoratore));
      this.selezione.set(new Set());
      await this.reload();
    });
    if (falliti.length > 0) {
      this.error.set(`Inviti non inviati (${falliti.length}): ${falliti.join('; ')}`);
    }
    this.snack.open(
      `Inviti inviati: ${inviati}` + (falliti.length ? `, non inviati: ${falliti.length}` : ''),
      'Chiudi',
      { duration: 6000 },
    );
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
        : created.errore
          ? `Utente creato ma invito non inviato (${created.errore}): usa «Invia invito»`
          : `Utente creato: manda l'invito dall'elenco quando vuoi`;
      this.snack.open(message, 'Chiudi', { duration: created.errore ? 12000 : 5000 });
      await this.reload();
    }
  }

  async importa(): Promise<void> {
    const roles = this.roles();
    if (!roles) {
      return;
    }
    const avviata = await firstValueFrom(
      this.dialog
        .open(ImportaUtentiDialog, {
          data: { roles, users: this.users() },
          width: 'min(1100px, 96vw)',
          maxWidth: '96vw',
        })
        .afterClosed(),
    );
    if (avviata) {
      // Gli utenti si creano in background: si apre lo storico, che si aggiorna da solo fino alla fine.
      this.scheda = 1;
      this.snack.open(
        `Importazione avviata: ${avviata.total} utenti, senza email d'invito. Segui l'esito in «Importazioni».`,
        'Chiudi',
        { duration: 6000 },
      );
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
      this.snack.open(`Invito inviato a ${user.email}`, 'Chiudi', { duration: 5000 });
      await this.reload();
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

  async reload(): Promise<void> {
    this.loading.set(true);
    try {
      const [users, roles] = await Promise.all([this.service.list(), this.service.roles()]);
      this.users.set(users);
      this.roles.set(roles);
      // Una pagina oltre la fine (utenti spariti o ricerca cambiata) torna all'ultima utile.
      const ultima = Math.max(0, Math.ceil(this.trovati().length / this.dimensionePagina()) - 1);
      this.indicePagina.update((i) => Math.min(i, ultima));
      this.error.set(null);
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.loading.set(false);
    }
  }
}
