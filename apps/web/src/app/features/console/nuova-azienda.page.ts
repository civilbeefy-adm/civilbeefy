import { Component, inject, signal } from '@angular/core';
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
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { Router, RouterLink } from '@angular/router';
import { uuidv7 } from '../../shared/uuid';
import { Catalog, ConsoleApiService } from './console-api.service';
import { PasswordDialog } from './dialogs';
import { FEATURE_LABELS, endOfDayIso, slugify } from './console-labels';
import { CONSOLE_BASE } from './console-base';

/** Nuova azienda: una pagina con sezioni (azienda, dati fiscali, indirizzo, referente, licenza). */
@Component({
  selector: 'app-console-nuova-azienda',
  imports: [
    FormsModule,
    MatButtonModule,
    MatCardModule,
    MatCheckboxModule,
    MatDatepickerModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressSpinnerModule,
    RouterLink,
  ],
  providers: [provideNativeDateAdapter()],
  template: `
    <div class="page">
      <a mat-button [routerLink]="base"><mat-icon>arrow_back</mat-icon>Aziende</a>
      <div class="page-header">
        <h1>Nuova azienda</h1>
      </div>
      @if (!catalog()) {
        @if (error()) {
          <div class="banner error" role="alert">{{ error() }}</div>
        } @else {
          <mat-spinner diameter="32" />
        }
      } @else {
        <form (ngSubmit)="save()" #form="ngForm">
          <div class="columns">
            <div class="column">
              <mat-card appearance="outlined">
                <mat-card-header><mat-card-title>Azienda</mat-card-title></mat-card-header>
                <mat-card-content class="fields">
                  <mat-form-field class="c4">
                    <mat-label>Ragione sociale</mat-label>
                    <input
                      matInput
                      name="name"
                      [(ngModel)]="name"
                      (ngModelChange)="nameChanged()"
                      required
                      maxlength="200"
                      data-testid="new-name"
                    />
                  </mat-form-field>
                  <mat-form-field class="c2">
                    <mat-label>Sigla</mat-label>
                    <input
                      matInput
                      name="slug"
                      [(ngModel)]="slug"
                      (ngModelChange)="slugTouched = true"
                      required
                      pattern="[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?"
                    />
                    <mat-hint>Unica</mat-hint>
                  </mat-form-field>
                </mat-card-content>
              </mat-card>

              <mat-card appearance="outlined">
                <mat-card-header><mat-card-title>Dati fiscali</mat-card-title></mat-card-header>
                <mat-card-content class="fields">
                  <mat-form-field class="c3">
                    <mat-label>Partita IVA</mat-label>
                    <input
                      matInput
                      inputmode="numeric"
                      autocomplete="off"
                      name="vat"
                      [(ngModel)]="vatNumber"
                      required
                      maxlength="11"
                      pattern="[0-9]{11}"
                    />
                  </mat-form-field>
                  <mat-form-field class="c3">
                    <mat-label>Codice fiscale</mat-label>
                    <input matInput name="taxCode" [(ngModel)]="taxCode" maxlength="16" />
                  </mat-form-field>
                  <mat-form-field>
                    <mat-label>Email dell'azienda</mat-label>
                    <input
                      matInput
                      autocomplete="off"
                      spellcheck="false"
                      type="email"
                      name="email"
                      [(ngModel)]="email"
                      required
                      maxlength="255"
                    />
                  </mat-form-field>
                  <mat-form-field class="c2">
                    <mat-label>Codice SDI</mat-label>
                    <input matInput name="sdi" [(ngModel)]="sdiCode" maxlength="7" />
                  </mat-form-field>
                  <mat-form-field class="c4">
                    <mat-label>PEC</mat-label>
                    <input
                      matInput
                      autocomplete="off"
                      spellcheck="false"
                      type="email"
                      name="pec"
                      [(ngModel)]="pec"
                      maxlength="255"
                    />
                    <mat-hint>Almeno uno tra codice SDI e PEC</mat-hint>
                  </mat-form-field>
                </mat-card-content>
              </mat-card>

              <mat-card appearance="outlined">
                <mat-card-header><mat-card-title>Indirizzo</mat-card-title></mat-card-header>
                <mat-card-content class="fields">
                  <mat-form-field>
                    <mat-label>Via e numero civico</mat-label>
                    <input matInput name="street" [(ngModel)]="street" required maxlength="200" />
                  </mat-form-field>
                  <mat-form-field class="c2">
                    <mat-label>CAP</mat-label>
                    <input
                      matInput
                      name="postalCode"
                      [(ngModel)]="postalCode"
                      required
                      pattern="[0-9]{5}"
                      maxlength="5"
                    />
                  </mat-form-field>
                  <mat-form-field class="c4">
                    <mat-label>Città</mat-label>
                    <input matInput name="city" [(ngModel)]="city" required maxlength="100" />
                  </mat-form-field>
                  <mat-form-field class="c3">
                    <mat-label>Provincia</mat-label>
                    <input
                      matInput
                      name="province"
                      [(ngModel)]="province"
                      required
                      pattern="[A-Za-z]{2}"
                      maxlength="2"
                    />
                  </mat-form-field>
                  <mat-form-field class="c3">
                    <mat-label>Paese</mat-label>
                    <input
                      matInput
                      name="country"
                      [(ngModel)]="country"
                      required
                      pattern="[A-Za-z]{2}"
                      maxlength="2"
                    />
                  </mat-form-field>
                </mat-card-content>
              </mat-card>
            </div>

            <div class="column">
              <mat-card appearance="outlined">
                <mat-card-header>
                  <mat-card-title>Referente principale</mat-card-title>
                  <mat-card-subtitle
                    >Con i suoi dati si crea l'account amministratore (sigla.admin). Altri referenti
                    si aggiungono dalla scheda.</mat-card-subtitle
                  >
                </mat-card-header>
                <mat-card-content class="fields">
                  <mat-form-field class="c3">
                    <mat-label>Nome</mat-label>
                    <input
                      matInput
                      name="firstName"
                      [(ngModel)]="firstName"
                      required
                      maxlength="100"
                    />
                  </mat-form-field>
                  <mat-form-field class="c3">
                    <mat-label>Cognome</mat-label>
                    <input
                      matInput
                      name="lastName"
                      [(ngModel)]="lastName"
                      required
                      maxlength="100"
                    />
                  </mat-form-field>
                  <mat-form-field>
                    <mat-label>Email</mat-label>
                    <input
                      matInput
                      autocomplete="off"
                      spellcheck="false"
                      type="email"
                      name="contactEmail"
                      [(ngModel)]="contactEmail"
                      required
                      maxlength="255"
                    />
                  </mat-form-field>
                  <mat-form-field class="c3">
                    <mat-label>Telefono</mat-label>
                    <input
                      matInput
                      type="tel"
                      autocomplete="off"
                      name="phone"
                      [(ngModel)]="phone"
                      maxlength="40"
                    />
                  </mat-form-field>
                  <mat-form-field class="c3">
                    <mat-label>Ruolo in azienda</mat-label>
                    <input matInput name="jobRole" [(ngModel)]="jobRole" maxlength="100" />
                  </mat-form-field>
                </mat-card-content>
              </mat-card>

              <mat-card appearance="outlined">
                <mat-card-header><mat-card-title>Licenza</mat-card-title></mat-card-header>
                <mat-card-content class="fields">
                  <mat-form-field class="c3">
                    <mat-label>Piano</mat-label>
                    <input matInput name="plan" [(ngModel)]="plan" required maxlength="40" />
                  </mat-form-field>
                  <mat-form-field class="c3">
                    <mat-label>Utenti acquistati</mat-label>
                    <input
                      matInput
                      type="number"
                      name="maxUsers"
                      [(ngModel)]="maxUsers"
                      required
                      min="1"
                    />
                    <mat-hint>Include l'account admin</mat-hint>
                  </mat-form-field>
                  <mat-form-field>
                    <mat-label>Scadenza</mat-label>
                    <input
                      matInput
                      name="validUntil"
                      [matDatepicker]="picker"
                      [(ngModel)]="validUntil"
                      [min]="tomorrow"
                    />
                    <mat-datepicker-toggle matIconSuffix [for]="picker" />
                    <mat-datepicker #picker />
                    <mat-hint>Vuoto = senza scadenza</mat-hint>
                  </mat-form-field>
                  <div class="features">
                    @for (feature of catalog()!.features; track feature) {
                      <mat-checkbox
                        [checked]="features.has(feature)"
                        (change)="toggle(feature, $event.checked)"
                      >
                        {{ featureLabel(feature) }}
                      </mat-checkbox>
                    }
                  </div>
                  @if (features.has('aiAssistant')) {
                    <mat-form-field class="c3">
                      <mat-label>Richieste AI al mese</mat-label>
                      <input
                        matInput
                        type="number"
                        name="aiQuota"
                        [(ngModel)]="aiQuotaMonthly"
                        min="0"
                      />
                    </mat-form-field>
                  }
                </mat-card-content>
              </mat-card>
            </div>
          </div>

          @if (error()) {
            <div class="banner error" role="alert">{{ error() }}</div>
          }
          <div class="bar">
            <a mat-button [routerLink]="base">Annulla</a>
            <button
              mat-flat-button
              type="submit"
              [disabled]="form.invalid || saving()"
              data-testid="create-tenant"
            >
              Crea azienda
            </button>
          </div>
        </form>
      }
    </div>
  `,
  styles: `
    .columns {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 16px;
      align-items: start;
    }
    .column {
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    .features {
      grid-column: span 6;
      display: flex;
      flex-wrap: wrap;
      gap: 0 16px;
    }
    .bar {
      position: sticky;
      bottom: 0;
      display: flex;
      justify-content: flex-end;
      gap: 8px;
      margin-top: 16px;
      padding: 12px 0;
      background: var(--mat-sys-surface);
      border-top: 1px solid var(--mat-sys-outline-variant);
    }
    @media (max-width: 900px) {
      .columns {
        grid-template-columns: 1fr;
      }
    }
  `,
})
export class NuovaAziendaPage {
  readonly base = inject(CONSOLE_BASE);
  private readonly api = inject(ConsoleApiService);
  private readonly router = inject(Router);
  private readonly dialog = inject(MatDialog);

  readonly catalog = signal<Catalog | null>(null);
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);

  name = '';
  slug = '';
  slugTouched = false;
  vatNumber = '';
  taxCode = '';
  email = '';
  sdiCode = '';
  pec = '';
  street = '';
  postalCode = '';
  city = '';
  province = '';
  country = 'IT';
  firstName = '';
  lastName = '';
  contactEmail = '';
  phone = '';
  jobRole = '';
  plan = 'standard';
  maxUsers = 50;
  validUntil: Date | null = null;
  aiQuotaMonthly = 0;
  readonly features = new Set<string>();
  readonly tomorrow = new Date(Date.now() + 86_400_000);

  constructor() {
    this.api
      .catalog()
      .then((c) => this.catalog.set(c))
      .catch((e: Error) => this.error.set(e.message));
  }

  nameChanged(): void {
    if (!this.slugTouched) {
      this.slug = slugify(this.name);
    }
  }

  toggle(feature: string, on: boolean): void {
    if (on) {
      this.features.add(feature);
    } else {
      this.features.delete(feature);
    }
  }

  featureLabel(feature: string): string {
    return FEATURE_LABELS[feature] ?? feature;
  }

  async save(): Promise<void> {
    this.error.set(null);
    if (!this.sdiCode.trim() && !this.pec.trim()) {
      this.error.set('Indica almeno uno tra codice SDI e PEC');
      return;
    }
    this.saving.set(true);
    try {
      const created = await this.api.createTenant({
        id: uuidv7(),
        name: this.name.trim(),
        slug: this.slug,
        license: {
          plan: this.plan.trim(),
          maxUsers: Number(this.maxUsers),
          features: [...this.features],
          aiQuotaMonthly: this.features.has('aiAssistant') ? Number(this.aiQuotaMonthly) : 0,
          validUntil: endOfDayIso(this.validUntil),
        },
        profile: {
          vatNumber: this.vatNumber.trim(),
          taxCode: this.taxCode.trim() || null,
          email: this.email.trim(),
          sdiCode: this.sdiCode.trim() || null,
          pec: this.pec.trim() || null,
          street: this.street.trim(),
          postalCode: this.postalCode.trim(),
          city: this.city.trim(),
          province: this.province.trim(),
          country: this.country.trim(),
          notes: null,
        },
        contacts: [
          {
            firstName: this.firstName.trim(),
            lastName: this.lastName.trim(),
            email: this.contactEmail.trim(),
            phone: this.phone.trim() || null,
            jobRole: this.jobRole.trim() || null,
            primary: true,
          },
        ],
      });
      // La password dell'account amministratore si vede una sola volta, subito dopo la creazione.
      this.dialog.open(PasswordDialog, {
        data: {
          username: created.admin.user.username,
          password: created.admin.temporaryPassword,
        },
        disableClose: true,
      });
      await this.router.navigate([this.base, 'aziende', created.tenant.id]);
    } catch (e) {
      this.error.set((e as Error).message);
      this.saving.set(false);
    }
  }
}
