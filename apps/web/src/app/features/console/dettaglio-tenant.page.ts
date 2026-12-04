import { DatePipe } from '@angular/common';
import { Component, computed, inject, input, signal } from '@angular/core';
import { Clipboard } from '@angular/cdk/clipboard';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { provideNativeDateAdapter } from '@angular/material/core';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTableModule } from '@angular/material/table';
import { MatTabsModule } from '@angular/material/tabs';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import {
  VoceAudit,
  Catalog,
  ConsoleApiService,
  ConsoleTenant,
  SchedaTenant,
  ConsoleUser,
  RapportoBackfill,
  RapportoRiconciliazione,
  RuoloAzienda,
} from './console-api.service';
import {
  ACTION_LABELS,
  FEATURE_LABELS,
  STATUS_LABELS,
  endOfDayIso,
  roleLabel,
  rolesLabel,
  normalizeRoles,
} from './console-labels';
import { openConfirm } from '../../shared/dialogo-conferma';
import { NuovoUtenteDialog, PasswordDialog, RuoloDialog } from './dialogs';
import { AnagraficaTenantComponent } from './anagrafica-tenant.component';
import { ContrattiTenantComponent } from './contratti-tenant.component';
import { EliminaAziendaDialog } from './anagrafica-dialogs';
import { PERMISSION_LABELS } from '../../core/profilo/profilo.service';
import { CONSOLE_BASE } from './console-base';

/** Dettaglio di un'azienda: dati, licenza, utenti e registro delle operazioni. */
@Component({
  selector: 'app-console-tenant',
  imports: [
    AnagraficaTenantComponent,
    DatePipe,
    FormsModule,
    MatButtonModule,
    MatCardModule,
    MatCheckboxModule,
    MatDatepickerModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatMenuModule,
    MatProgressSpinnerModule,
    MatSelectModule,
    MatSlideToggleModule,
    MatTableModule,
    MatTabsModule,
    ContrattiTenantComponent,
    MatTooltipModule,
    RouterLink,
  ],
  providers: [provideNativeDateAdapter()],
  template: `
    <div class="page">
      <a mat-button [routerLink]="base"><mat-icon>arrow_back</mat-icon>Aziende</a>
      @if (error()) {
        <div class="banner error" role="alert">{{ error() }}</div>
      }
      @if (tenant(); as t) {
        <div class="page-header head">
          <h1 data-testid="tenant-name">{{ t.name }}</h1>
          <span class="chip" [class.off]="t.status !== 'active'" data-testid="tenant-status">{{
            statusLabel(t.status)
          }}</span>
          <span class="spacer"></span>
          <button mat-stroked-button [matMenuTriggerFor]="actions" data-testid="actions-menu">
            <mat-icon>more_horiz</mat-icon>Azioni
          </button>
          <mat-menu #actions="matMenu" xPosition="before">
            @if (t.status === 'active') {
              <button mat-menu-item (click)="setStatus('suspended')" data-testid="suspend">
                <mat-icon>block</mat-icon>Sospendi
              </button>
            } @else {
              <button mat-menu-item (click)="setStatus('active')" data-testid="activate">
                <mat-icon>check_circle</mat-icon>Riattiva
              </button>
            }
            @if (t.status === 'archived') {
              <button
                mat-menu-item
                class="danger"
                (click)="deleteTenant()"
                data-testid="delete-tenant"
              >
                <mat-icon>delete_forever</mat-icon>Elimina definitivamente
              </button>
            } @else {
              <button mat-menu-item (click)="setStatus('archived')" data-testid="archive">
                <mat-icon>inventory_2</mat-icon>Archivia
              </button>
            }
          </mat-menu>
        </div>
        <p class="meta muted">
          {{ t.slug }}
          @if (t.profile?.vatNumber; as vat) {
            · P.IVA {{ vat }}
          }
          · creata il {{ t.createdAt | date: 'd MMM y' }}
        </p>

        <mat-tab-group animationDuration="0ms" mat-stretch-tabs="false" data-testid="tabs">
          <mat-tab label="Azienda">
            <div class="tab-body">
              <div class="grid-2">
                <mat-card appearance="outlined">
                  <mat-card-header
                    ><mat-card-title>Dati dell'azienda</mat-card-title></mat-card-header
                  >
                  <mat-card-content class="form">
                    <mat-form-field>
                      <mat-label>Ragione sociale</mat-label>
                      <input matInput [(ngModel)]="name" maxlength="200" />
                    </mat-form-field>
                    <div class="field">
                      <span class="muted">Sigla</span><span>{{ t.slug }}</span>
                    </div>
                    <div class="field">
                      <span class="muted">Identificativo (tenant_id)</span>
                      <span class="id">
                        <code>{{ t.id }}</code>
                        <button
                          mat-icon-button
                          (click)="copy(t.id)"
                          matTooltip="Copia"
                          aria-label="Copia identificativo"
                        >
                          <mat-icon>content_copy</mat-icon>
                        </button>
                      </span>
                    </div>
                    <div class="field">
                      <span class="muted">Creata il</span
                      ><span>{{ t.createdAt | date: 'd MMMM y, HH:mm' }}</span>
                    </div>
                  </mat-card-content>
                  <mat-card-actions align="end">
                    <button
                      mat-button
                      (click)="saveName()"
                      [disabled]="!name.trim() || name.trim() === t.name"
                    >
                      Salva
                    </button>
                  </mat-card-actions>
                </mat-card>

                <mat-card appearance="outlined">
                  <mat-card-header><mat-card-title>Licenza</mat-card-title></mat-card-header>
                  <mat-card-content class="form">
                    <div class="row">
                      <mat-form-field>
                        <mat-label>Piano</mat-label>
                        <input matInput [(ngModel)]="plan" maxlength="40" />
                      </mat-form-field>
                      <mat-form-field>
                        <mat-label>Utenti acquistati</mat-label>
                        <input
                          matInput
                          type="number"
                          [(ngModel)]="maxUsers"
                          [min]="users().length || 1"
                          data-testid="max-users"
                        />
                        <mat-hint>Utenti esistenti: {{ users().length }}</mat-hint>
                      </mat-form-field>
                    </div>
                    <mat-form-field>
                      <mat-label>Scadenza</mat-label>
                      <input matInput [matDatepicker]="picker" [(ngModel)]="validUntil" />
                      <mat-datepicker-toggle matIconSuffix [for]="picker" />
                      <mat-datepicker #picker />
                      <mat-hint>Vuoto = senza scadenza</mat-hint>
                    </mat-form-field>
                    @for (feature of catalog()?.features ?? []; track feature) {
                      <mat-checkbox
                        [checked]="features.has(feature)"
                        (change)="toggle(feature, $event.checked)"
                      >
                        {{ featureLabel(feature) }}
                      </mat-checkbox>
                    }
                    @if (features.has('aiAssistant')) {
                      <mat-form-field>
                        <mat-label>Richieste AI al mese</mat-label>
                        <input matInput type="number" [(ngModel)]="aiQuotaMonthly" min="0" />
                      </mat-form-field>
                    }
                  </mat-card-content>
                  <mat-card-actions align="end">
                    <button
                      mat-flat-button
                      (click)="saveLicense()"
                      [disabled]="!plan.trim() || maxUsers < Math.max(1, users().length)"
                      data-testid="save-license"
                    >
                      Salva licenza
                    </button>
                  </mat-card-actions>
                </mat-card>
              </div>
            </div>
          </mat-tab>
          <mat-tab label="Anagrafica">
            <div class="tab-body">
              <app-console-anagrafica [tenant]="t" (changed)="reload()" />
            </div>
          </mat-tab>
          <mat-tab label="Contratti">
            <div class="tab-body">
              <app-console-contratti [tenantId]="t.id" />
            </div>
          </mat-tab>
          <mat-tab [label]="'Utenti (' + users().length + ')'">
            <div class="tab-body">
              <mat-card appearance="outlined">
                <mat-card-header>
                  <mat-card-title>Utenti</mat-card-title>
                  <mat-card-subtitle
                    >{{ users().length }} su {{ t.license?.maxUsers ?? 0 }} consentiti dalla
                    licenza</mat-card-subtitle
                  >
                </mat-card-header>
                <mat-card-content>
                  <div class="actions">
                    <button mat-flat-button (click)="newUser()" data-testid="new-user">
                      <mat-icon>person_add</mat-icon>Nuovo utente
                    </button>
                  </div>
                  @if (usersError()) {
                    <div class="banner error" role="alert">{{ usersError() }}</div>
                  }
                  <table mat-table [dataSource]="users()" class="full-width">
                    <ng-container matColumnDef="user">
                      <th mat-header-cell *matHeaderCellDef>Utente</th>
                      <td mat-cell *matCellDef="let u">
                        <strong>{{ u.firstName }} {{ u.lastName }}</strong>
                        <div class="muted">{{ u.username }} · {{ u.email }}</div>
                      </td>
                    </ng-container>
                    <ng-container matColumnDef="role">
                      <th mat-header-cell *matHeaderCellDef>Ruoli</th>
                      <td mat-cell *matCellDef="let u">
                        <mat-select
                          multiple
                          [value]="u.roles"
                          (selectionChange)="setRoles(u, $event.value)"
                          class="role"
                          aria-label="Ruoli"
                        >
                          @for (role of roleOptions(); track role) {
                            <mat-option [value]="role">{{ roleLabel(role) }}</mat-option>
                          }
                        </mat-select>
                      </td>
                    </ng-container>
                    <ng-container matColumnDef="enabled">
                      <th mat-header-cell *matHeaderCellDef>Attivo</th>
                      <td mat-cell *matCellDef="let u">
                        <mat-slide-toggle
                          [checked]="u.enabled"
                          (change)="setEnabled(u, $event.checked)"
                          aria-label="Attivo"
                        />
                      </td>
                    </ng-container>
                    <ng-container matColumnDef="actions">
                      <th mat-header-cell *matHeaderCellDef></th>
                      <td mat-cell *matCellDef="let u">
                        <button
                          mat-icon-button
                          (click)="resetPassword(u)"
                          matTooltip="Nuova password provvisoria"
                          aria-label="Nuova password provvisoria"
                        >
                          <mat-icon>key</mat-icon>
                        </button>
                        @if (!eTitolare(u.id)) {
                          <button
                            mat-icon-button
                            (click)="rimedioTitolare(u)"
                            matTooltip="Rimedio di emergenza: rendi titolare del ruolo di sistema"
                            aria-label="Rimedio di emergenza: ruolo di sistema"
                            data-testid="emergency-owner"
                          >
                            <mat-icon>admin_panel_settings</mat-icon>
                          </button>
                        }
                      </td>
                    </ng-container>
                    <tr mat-header-row *matHeaderRowDef="userColumns"></tr>
                    <tr mat-row *matRowDef="let row; columns: userColumns"></tr>
                    <tr class="mat-row" *matNoDataRow>
                      <td class="mat-cell muted" [attr.colspan]="userColumns.length">
                        Nessun utente.
                      </td>
                    </tr>
                  </table>
                </mat-card-content>
              </mat-card>
            </div>
          </mat-tab>
          <mat-tab label="Ruoli">
            <div class="tab-body">
              <mat-card appearance="outlined" data-testid="roles-section">
                <mat-card-header>
                  <mat-card-title>Ruoli</mat-card-title>
                  <mat-card-subtitle
                    >Ruoli propri dell'azienda: combinazioni di permessi che si aggiungono al ruolo
                    base dell'utente</mat-card-subtitle
                  >
                </mat-card-header>
                <mat-card-content>
                  <div class="actions">
                    <button mat-flat-button (click)="editRole(null)" data-testid="new-role">
                      <mat-icon>add</mat-icon>Nuovo ruolo
                    </button>
                  </div>
                  @if (rolesError()) {
                    <div class="banner error" role="alert">{{ rolesError() }}</div>
                  }
                  @if (roles().length === 0) {
                    <p class="muted">Nessun ruolo personalizzato.</p>
                  } @else {
                    <table mat-table [dataSource]="roles()" class="full-width">
                      <ng-container matColumnDef="name">
                        <th mat-header-cell *matHeaderCellDef>Ruolo</th>
                        <td mat-cell *matCellDef="let r">
                          <strong>{{ r.name }}</strong>
                        </td>
                      </ng-container>
                      <ng-container matColumnDef="permissions">
                        <th mat-header-cell *matHeaderCellDef>Permessi</th>
                        <td mat-cell *matCellDef="let r">
                          <span class="muted">{{ permissionsSummary(r) }}</span>
                        </td>
                      </ng-container>
                      <ng-container matColumnDef="actions">
                        <th mat-header-cell *matHeaderCellDef></th>
                        <td mat-cell *matCellDef="let r">
                          <button mat-icon-button (click)="editRole(r)" aria-label="Modifica ruolo">
                            <mat-icon>edit</mat-icon>
                          </button>
                          <button
                            mat-icon-button
                            (click)="deleteRole(r)"
                            aria-label="Elimina ruolo"
                          >
                            <mat-icon>delete</mat-icon>
                          </button>
                        </td>
                      </ng-container>
                      <tr mat-header-row *matHeaderRowDef="roleColumns"></tr>
                      <tr mat-row *matRowDef="let row; columns: roleColumns"></tr>
                    </table>
                  }
                </mat-card-content>
              </mat-card>
              <mat-card appearance="outlined" data-testid="backfill-section">
                <mat-card-header>
                  <mat-card-title>Allineamento dei ruoli al database</mat-card-title>
                  <mat-card-subtitle
                    >Copia nel database i ruoli e le assegnazioni letti dal provider di identità. Prima l'anteprima,
                    poi l'applicazione: non cancella nulla e non modifica il provider.</mat-card-subtitle
                  >
                </mat-card-header>
                <mat-card-content>
                  <div class="actions">
                    <button
                      mat-stroked-button
                      (click)="anteprimaBackfill()"
                      [disabled]="backfillBusy()"
                      data-testid="backfill-preview"
                    >
                      <mat-icon>visibility</mat-icon>Anteprima
                    </button>
                    <button
                      mat-flat-button
                      (click)="applicaBackfill()"
                      [disabled]="backfillBusy()"
                      data-testid="backfill-apply"
                    >
                      <mat-icon>sync</mat-icon>Applica
                    </button>
                  </div>
                  @if (backfillError()) {
                    <div class="banner error" role="alert">{{ backfillError() }}</div>
                  }
                  @if (backfill(); as b) {
                    <div role="status" data-testid="backfill-report">
                      <p>
                        <strong>{{ b.applicato ? 'Applicato' : 'Anteprima (nessuna scrittura)' }}</strong>
                      </p>
                      <ul>
                        <li>Ruoli nuovi: {{ b.ruoliNuovi }}, aggiornati: {{ b.ruoliAggiornati }}, invariati: {{ b.ruoliInvariati }}</li>
                        <li>
                          Assegnazioni nuove: {{ b.assegnazioniNuove }}, già presenti: {{ b.assegnazioniInvariate }}
                        </li>
                        <li>Assegnazioni solo nel database (non cancellate): {{ b.assegnazioniSoloDatabase }}</li>
                      </ul>
                      @if (b.conflitti.length) {
                        <p class="muted">Conflitti di nome (non importati): {{ b.conflitti.join(' · ') }}</p>
                      }
                      @if (b.permessiSconosciuti.length) {
                        <p class="muted">Permessi sconosciuti (scartati): {{ b.permessiSconosciuti.join(' · ') }}</p>
                      }
                      @if (b.ruoliMancanti.length) {
                        <p class="muted">Ruoli assegnati ma assenti nel database: {{ b.ruoliMancanti.join(' · ') }}</p>
                      }
                    </div>
                  }
                </mat-card-content>
              </mat-card>
              <mat-card appearance="outlined" data-testid="reconcile-section">
                <mat-card-header>
                  <mat-card-title>Modelli di ruolo</mat-card-title>
                  <mat-card-subtitle
                    >Porta i ruoli standard non personalizzati all'ultima versione del modello e segnala quelli
                    personalizzati all'amministratore dell'azienda, che decide. Parte anche a ogni avvio del
                    server.</mat-card-subtitle
                  >
                </mat-card-header>
                <mat-card-content>
                  <div class="actions">
                    <button
                      mat-stroked-button
                      (click)="anteprimaRiconciliazione()"
                      [disabled]="riconciliazioneBusy()"
                      data-testid="reconcile-preview"
                    >
                      <mat-icon>visibility</mat-icon>Anteprima
                    </button>
                    <button
                      mat-flat-button
                      (click)="applicaRiconciliazione()"
                      [disabled]="riconciliazioneBusy()"
                      data-testid="reconcile-apply"
                    >
                      <mat-icon>sync</mat-icon>Applica
                    </button>
                  </div>
                  @if (riconciliazioneError()) {
                    <div class="banner error" role="alert">{{ riconciliazioneError() }}</div>
                  }
                  @if (riconciliazione(); as r) {
                    <div role="status" data-testid="reconcile-report">
                      <p>
                        <strong>{{ r.applicato ? 'Applicato' : 'Anteprima (nessuna scrittura)' }}</strong>
                      </p>
                      <ul>
                        <li>Ruoli aggiunti: {{ r.ruoliAggiunti.length ? r.ruoliAggiunti.join(', ') : 'nessuno' }}</li>
                        <li>Ruoli aggiornati: {{ r.ruoliAggiornati.length ? r.ruoliAggiornati.join(', ') : 'nessuno' }}</li>
                        <li>
                          Ruoli personalizzati segnalati: {{ r.ruoliSegnalati.length ? r.ruoliSegnalati.join(', ') : 'nessuno' }}
                        </li>
                        <li>Permessi non più nel catalogo tolti dai ruoli: {{ r.permessiRimossi }}</li>
                      </ul>
                    </div>
                  }
                </mat-card-content>
              </mat-card>
            </div>
          </mat-tab>
          <mat-tab label="Registro">
            <div class="tab-body">
              <mat-card appearance="outlined">
                <mat-card-header
                  ><mat-card-title>Registro delle operazioni</mat-card-title></mat-card-header
                >
                <mat-card-content>
                  @for (entry of audit(); track entry.id) {
                    <div class="audit">
                      <span class="muted">{{ entry.createdAt | date: 'd MMM y, HH:mm' }}</span>
                      <strong>{{ actionLabel(entry.action) }}</strong>
                      <span>{{ summary(entry) }}</span>
                      <span class="muted">· {{ entry.actorName }}</span>
                    </div>
                  } @empty {
                    <p class="muted">Nessuna operazione registrata.</p>
                  }
                </mat-card-content>
              </mat-card>
            </div>
          </mat-tab>
        </mat-tab-group>
      } @else if (!error()) {
        <mat-spinner diameter="32" />
      }
    </div>
  `,
  styles: `
    .danger {
      --mat-menu-item-label-text-color: var(--mat-sys-error);
      --mat-menu-item-icon-color: var(--mat-sys-error);
    }
    .meta {
      margin: -4px 0 12px;
      font: var(--mat-sys-body-medium);
    }
    .chip {
      padding: 2px 10px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
      font: var(--mat-sys-label-large);
    }
    .chip.off {
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
    .form {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .row {
      display: flex;
      gap: 12px;
    }
    .row mat-form-field {
      flex: 1;
    }
    .field {
      display: flex;
      flex-direction: column;
      margin-bottom: 12px;
    }
    .id {
      display: flex;
      align-items: center;
      gap: 4px;
    }
    code {
      font: var(--mat-sys-body-medium);
      overflow-wrap: anywhere;
    }
    .section {
      margin-top: 16px;
    }
    .actions {
      display: flex;
      justify-content: flex-end;
      margin-bottom: 8px;
    }
    .role {
      width: 160px;
    }
    .audit {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      padding: 6px 0;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
  `,
})
export class DettaglioTenantPage {
  readonly base = inject(CONSOLE_BASE);
  /** Id dell'azienda (parametro di rotta). */
  readonly id = input.required<string>();

  private readonly api = inject(ConsoleApiService);
  private readonly dialog = inject(MatDialog);
  private readonly snack = inject(MatSnackBar);
  private readonly clipboard = inject(Clipboard);

  private readonly router = inject(Router);

  readonly tenant = signal<SchedaTenant | null>(null);
  readonly users = signal<ConsoleUser[]>([]);
  readonly audit = signal<VoceAudit[]>([]);
  readonly catalog = signal<Catalog | null>(null);
  readonly error = signal<string | null>(null);
  readonly usersError = signal<string | null>(null);
  readonly roles = signal<RuoloAzienda[]>([]);
  readonly rolesError = signal<string | null>(null);
  readonly backfill = signal<RapportoBackfill | null>(null);
  readonly backfillBusy = signal(false);
  readonly backfillError = signal<string | null>(null);
  readonly riconciliazione = signal<RapportoRiconciliazione | null>(null);
  readonly riconciliazioneBusy = signal(false);
  readonly riconciliazioneError = signal<string | null>(null);
  readonly roleColumns = ['name', 'permissions', 'actions'];
  /** Ruoli assegnabili a un utente: i base e i personalizzati dell'azienda (nome completo `<sigla>.<nome>`). */
  readonly roleOptions = computed(() => [
    ...(this.catalog()?.roles ?? []),
    ...this.roles().map((r) => this.fullRoleName(r.name)),
  ]);
  readonly userColumns = ['user', 'role', 'enabled', 'actions'];
  readonly roleLabel = roleLabel;
  protected readonly Math = Math;

  name = '';
  plan = '';
  maxUsers = 1;
  validUntil: Date | null = null;
  aiQuotaMonthly = 0;
  features = new Set<string>();

  constructor() {
    queueMicrotask(() => void this.load());
  }

  async load(): Promise<void> {
    try {
      const [tenant, catalog] = await Promise.all([this.api.tenant(this.id()), this.api.catalog()]);
      this.catalog.set(catalog);
      this.apply(tenant);
      await Promise.all([this.loadRoles(), this.loadUsers(), this.loadAudit()]);
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }

  async setStatus(status: 'active' | 'suspended' | 'archived'): Promise<void> {
    const t = this.tenant()!;
    if (status === 'suspended') {
      const ok = await openConfirm(this.dialog, {
        title: 'Sospendere l’azienda?',
        message: `Gli utenti di ${t.name} non potranno più usare l'applicazione finché non la riattivi. I dati restano.`,
        confirm: 'Sospendi',
      });
      if (!ok) {
        return;
      }
    }
    await this.run(
      async () => this.apply(await this.api.updateTenant(t.id, { name: t.name, status })),
      status === 'suspended'
        ? 'Azienda sospesa'
        : status === 'archived'
          ? 'Azienda archiviata'
          : 'Azienda riattivata',
    );
  }

  /** Eliminazione definitiva: solo da archiviata, digitando la ragione sociale. */
  async deleteTenant(): Promise<void> {
    const t = this.tenant()!;
    const ref = this.dialog.open(EliminaAziendaDialog, { data: { name: t.name } });
    if (!(await firstValueFrom(ref.afterClosed()))) {
      return;
    }
    try {
      await this.api.deleteTenant(t.id, t.name);
      this.snack.open('Azienda eliminata definitivamente', undefined, { duration: 3000 });
      await this.router.navigate([this.base]);
    } catch (e) {
      this.snack.open((e as Error).message, 'OK');
    }
  }

  async reload(): Promise<void> {
    try {
      this.apply(await this.api.tenant(this.id()));
      await this.loadAudit();
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }

  async saveName(): Promise<void> {
    const t = this.tenant()!;
    await this.run(
      async () =>
        this.apply(
          await this.api.updateTenant(t.id, {
            name: this.name.trim(),
            status: t.status === 'suspended' || t.status === 'archived' ? t.status : 'active',
          }),
        ),
      'Dati salvati',
    );
  }

  async saveLicense(): Promise<void> {
    await this.run(
      async () =>
        this.apply(
          await this.api.updateLicense(this.id(), {
            plan: this.plan.trim(),
            maxUsers: Number(this.maxUsers),
            features: [...this.features],
            aiQuotaMonthly: this.features.has('aiAssistant') ? Number(this.aiQuotaMonthly) : 0,
            validUntil: endOfDayIso(this.validUntil),
          }),
        ),
      'Licenza salvata',
    );
  }

  async newUser(): Promise<void> {
    const t = this.tenant()!;
    const ref = this.dialog.open(NuovoUtenteDialog, {
      data: { tenantId: t.id, tenantName: t.name, roles: this.roleOptions() },
    });
    const created = await firstValueFrom(ref.afterClosed());
    if (created) {
      this.dialog.open(PasswordDialog, { data: created, disableClose: true });
      await Promise.all([this.loadUsers(), this.loadAudit()]);
    }
  }

  async loadRoles(): Promise<void> {
    try {
      this.roles.set(await this.api.roles(this.id()));
      this.rolesError.set(null);
    } catch (e) {
      this.rolesError.set((e as Error).message);
    }
  }

  async anteprimaBackfill(): Promise<void> {
    await this.eseguiBackfill(false);
  }

  async applicaBackfill(): Promise<void> {
    const ok = await openConfirm(this.dialog, {
      title: 'Applicare l’allineamento dei ruoli?',
      message:
        'Crea nel database i ruoli personalizzati e le assegnazioni letti dal provider di identità. Non cancella nulla e non modifica il provider; si può ripetere.',
      confirm: 'Applica',
    });
    if (ok) {
      await this.eseguiBackfill(true);
    }
  }

  private async eseguiBackfill(apply: boolean): Promise<void> {
    this.backfillBusy.set(true);
    try {
      this.backfill.set(await this.api.backfillRuoli(this.id(), apply));
      this.backfillError.set(null);
      if (apply) {
        await this.loadAudit();
      }
    } catch (e) {
      this.backfillError.set((e as Error).message);
    } finally {
      this.backfillBusy.set(false);
    }
  }

  async anteprimaRiconciliazione(): Promise<void> {
    await this.eseguiRiconciliazione(false);
  }

  async applicaRiconciliazione(): Promise<void> {
    const ok = await openConfirm(this.dialog, {
      title: 'Applicare i modelli di ruolo?',
      message:
        'Aggiorna i ruoli standard non personalizzati dell’azienda all’ultima versione del modello (la cache dei permessi viene rinnovata) e segnala all’amministratore i ruoli personalizzati, che non vengono toccati. Si può ripetere.',
      confirm: 'Applica',
    });
    if (ok) {
      await this.eseguiRiconciliazione(true);
    }
  }

  private async eseguiRiconciliazione(apply: boolean): Promise<void> {
    this.riconciliazioneBusy.set(true);
    try {
      this.riconciliazione.set(await this.api.riconciliaModelli(this.id(), apply));
      this.riconciliazioneError.set(null);
      if (apply) {
        await this.loadAudit();
      }
    } catch (e) {
      this.riconciliazioneError.set((e as Error).message);
    } finally {
      this.riconciliazioneBusy.set(false);
    }
  }

  fullRoleName(name: string): string {
    return `${this.tenant()!.slug}.${name}`;
  }

  permissionsSummary(role: RuoloAzienda): string {
    return role.permissions.map((p) => PERMISSION_LABELS[p] ?? p).join(' · ');
  }

  async editRole(role: RuoloAzienda | null): Promise<void> {
    const t = this.tenant()!;
    const ref = this.dialog.open(RuoloDialog, {
      data: {
        tenantId: t.id,
        tenantName: t.name,
        permissions: this.catalog()?.permissions ?? [],
        role,
      },
    });
    if (await firstValueFrom(ref.afterClosed())) {
      this.snack.open(
        role ? 'Ruolo salvato: gli utenti che lo hanno rientrano' : 'Ruolo creato',
        undefined,
        {
          duration: 2500,
        },
      );
      await Promise.all([this.loadRoles(), this.loadUsers(), this.loadAudit()]);
    }
  }

  async deleteRole(role: RuoloAzienda): Promise<void> {
    const ok = await openConfirm(this.dialog, {
      title: 'Eliminare il ruolo?',
      message: `Il ruolo «${role.name}» sparisce. Se è ancora assegnato a un utente non si può eliminare: toglilo prima dall'utente.`,
      confirm: 'Elimina',
    });
    if (!ok) {
      return;
    }
    try {
      await this.api.deleteRole(this.id(), role.name);
      this.rolesError.set(null);
      await Promise.all([this.loadRoles(), this.loadAudit()]);
    } catch (e) {
      this.rolesError.set((e as Error).message);
    }
  }

  async setRoles(user: ConsoleUser, selected: string[]): Promise<void> {
    // Il selettore restituisce solo i ruoli che ha come opzioni: quelli dell'utente che non sono tra le
    // opzioni (elenco dei ruoli non caricato) si conservano, altrimenti si perderebbero in silenzio.
    const options = this.roleOptions();
    const unlisted = user.roles.filter((r) => !options.includes(r) && !selected.includes(r));
    const roles = normalizeRoles([...selected, ...unlisted], user.roles);
    if (!roles.length) {
      this.usersError.set('Serve almeno un ruolo');
      await this.loadUsers();
      return;
    }
    await this.run(
      () => this.api.updateUser(this.id(), user.id, { roles }),
      `Ruoli di ${user.username}: ${rolesLabel(roles)}`,
    );
    await Promise.all([this.loadUsers(), this.loadAudit()]);
  }

  async setEnabled(user: ConsoleUser, enabled: boolean): Promise<void> {
    await this.run(
      () => this.api.updateUser(this.id(), user.id, { enabled }),
      enabled ? `${user.username} riattivato` : `${user.username} disattivato: sessioni chiuse`,
    );
    await Promise.all([this.loadUsers(), this.loadAudit()]);
  }

  async resetPassword(user: ConsoleUser): Promise<void> {
    const ok = await openConfirm(this.dialog, {
      title: 'Nuova password provvisoria?',
      message: `La password attuale di ${user.username} smette di valere e le sue sessioni vengono chiuse.`,
      confirm: 'Genera',
    });
    if (!ok) {
      return;
    }
    try {
      const { temporaryPassword } = await this.api.resetPassword(this.id(), user.id);
      this.dialog.open(PasswordDialog, {
        data: { username: user.username, password: temporaryPassword },
        disableClose: true,
      });
      await this.loadAudit();
    } catch (e) {
      this.snack.open((e as Error).message, 'OK');
    }
  }

  copy(text: string): void {
    this.clipboard.copy(text);
    this.snack.open('Copiato', undefined, { duration: 1500 });
  }

  toggle(feature: string, on: boolean): void {
    if (on) {
      this.features.add(feature);
    } else {
      this.features.delete(feature);
    }
  }

  statusLabel(status: string): string {
    return STATUS_LABELS[status] ?? status;
  }

  featureLabel(feature: string): string {
    return FEATURE_LABELS[feature] ?? feature;
  }

  actionLabel(action: string): string {
    return ACTION_LABELS[action] ?? action;
  }

  summary(entry: VoceAudit): string {
    const d = entry.details as Record<string, unknown>;
    switch (entry.action) {
      case 'user.create':
        return `${d['username']} (${auditRoles(d)})`;
      case 'user.role':
        return `${d['username']}: ${auditRoles(d)}`;
      case 'user.enable':
      case 'user.disable':
        return String(d['username'] ?? '');
      case 'role.save':
        return `${d['name']}`;
      case 'role.delete':
        return `${d['name']}`;
      case 'role.assign':
      case 'role.unassign':
        return `${d['name']} · utente ${d['userId']}`;
      case 'role.emergency-owner':
        return `utente ${d['userId']}`;
      case 'contact.save':
      case 'contact.delete':
      case 'profile.update':
        return '';
      case 'license.update':
        return `${d['plan']} · ${d['maxUsers']} utenti`;
      default:
        return '';
    }
  }

  /** Aggiorna la scheda: le risposte senza anagrafica (stato, licenza) non perdono profilo e referenti. */
  private apply(tenant: ConsoleTenant | SchedaTenant): void {
    this.tenant.set({ profile: null, contacts: [], ...this.tenant(), ...tenant });
    this.name = tenant.name;
    const l = tenant.license;
    this.plan = l?.plan ?? 'standard';
    this.maxUsers = l?.maxUsers ?? 10;
    this.validUntil = l?.validUntil ? new Date(l.validUntil) : null;
    this.aiQuotaMonthly = l?.aiQuotaMonthly ?? 0;
    this.features = new Set(l?.features ?? []);
  }

  /** Titolari del ruolo di sistema nel database (per nascondere il rimedio a chi lo è già). */
  private readonly titolari = signal<Set<string>>(new Set());

  eTitolare(userId: string): boolean {
    return this.titolari().has(userId);
  }

  async rimedioTitolare(user: ConsoleUser): Promise<void> {
    const ok = await openConfirm(this.dialog, {
      title: 'Rimedio di emergenza: ruolo di sistema?',
      message: `${user.username} diventa titolare del ruolo di sistema: avrà tutti i permessi dell’azienda e potrà gestirne ruoli e utenti. L’operazione è registrata. Usalo solo se l’azienda non ha più nessuno che possa amministrarla.`,
      confirm: 'Assegna',
    });
    if (!ok) {
      return;
    }
    try {
      await this.api.rimedioTitolare(this.id(), user.id);
      this.snack.open(`${user.username}: ruolo di sistema assegnato`, 'OK', { duration: 4000 });
      await Promise.all([this.loadUsers(), this.loadAudit()]);
    } catch (e) {
      this.snack.open((e as Error).message, 'OK');
    }
  }

  private async loadUsers(): Promise<void> {
    try {
      this.users.set(await this.api.users(this.id()));
      const assegnazioni = await this.api.assegnazioniRuoli(this.id()).catch(() => []);
      this.titolari.set(
        new Set(assegnazioni.filter((a) => a.roles.includes('admin')).map((a) => a.userId)),
      );
      this.usersError.set(null);
    } catch (e) {
      this.usersError.set((e as Error).message);
    }
  }

  private async loadAudit(): Promise<void> {
    try {
      this.audit.set(await this.api.audit(this.id()));
    } catch {
      // Il registro è informativo: un errore qui non blocca la pagina.
    }
  }

  private async run(action: () => Promise<unknown>, done: string): Promise<void> {
    try {
      await action();
      this.snack.open(done, undefined, { duration: 2500 });
      await this.loadAudit();
    } catch (e) {
      this.snack.open((e as Error).message, 'OK');
    }
  }
}

/** Ruoli di una voce di registro: `roles` (lista) o, nelle voci precedenti alla 5.12, `role`. */
function auditRoles(details: Record<string, unknown>): string {
  const roles = details['roles'];
  return Array.isArray(roles)
    ? rolesLabel(roles as string[])
    : roleLabel(details['role'] as string);
}
