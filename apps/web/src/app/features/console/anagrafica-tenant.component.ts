import { Component, effect, inject, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTableModule } from '@angular/material/table';
import { MatTooltipModule } from '@angular/material/tooltip';
import { firstValueFrom } from 'rxjs';
import { openConfirm } from '../../shared/dialogo-conferma';
import { uuidv7 } from '../../shared/uuid';
import { ConsoleApiService, ProfiloAzienda, Referente, SchedaTenant } from './console-api.service';
import { ReferenteDialog } from './anagrafica-dialogs';

const VUOTO: ProfiloAzienda = {
  vatNumber: '',
  taxCode: null,
  email: '',
  sdiCode: null,
  pec: null,
  street: '',
  postalCode: '',
  city: '',
  province: '',
  country: 'IT',
  notes: null,
};

/** Anagrafica fiscale e referenti di un'azienda (voce 1.2, docs/moduli/anagrafica-azienda.md). */
@Component({
  selector: 'app-console-anagrafica',
  imports: [
    FormsModule,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatTableModule,
    MatTooltipModule,
  ],
  template: `
    <div class="grid-2 anagrafica">
      <mat-card appearance="outlined" data-testid="profile-card">
        <mat-card-header><mat-card-title>Anagrafica</mat-card-title></mat-card-header>
        <mat-card-content class="form">
          <div class="row">
            <mat-form-field>
              <mat-label>Partita IVA</mat-label>
              <input
                matInput
                inputmode="numeric"
                autocomplete="off"
                name="vat"
                [(ngModel)]="p.vatNumber"
                maxlength="11"
              />
            </mat-form-field>
            <mat-form-field>
              <mat-label>Codice fiscale</mat-label>
              <input matInput name="taxCode" [(ngModel)]="taxCode" maxlength="16" />
            </mat-form-field>
          </div>
          <mat-form-field>
            <mat-label>Email dell'azienda</mat-label>
            <input
              matInput
              autocomplete="off"
              spellcheck="false"
              type="email"
              name="email"
              [(ngModel)]="p.email"
              maxlength="255"
            />
          </mat-form-field>
          <div class="row">
            <mat-form-field>
              <mat-label>Codice SDI</mat-label>
              <input matInput name="sdi" [(ngModel)]="sdiCode" maxlength="7" />
            </mat-form-field>
            <mat-form-field>
              <mat-label>PEC</mat-label>
              <input
                matInput
                autocomplete="off"
                spellcheck="false"
                type="email"
                name="pec"
                [(ngModel)]="pecValue"
                maxlength="255"
              />
            </mat-form-field>
          </div>
          <mat-form-field>
            <mat-label>Via e numero civico</mat-label>
            <input matInput name="street" [(ngModel)]="p.street" maxlength="200" />
          </mat-form-field>
          <div class="row">
            <mat-form-field>
              <mat-label>CAP</mat-label>
              <input matInput name="postalCode" [(ngModel)]="p.postalCode" maxlength="5" />
            </mat-form-field>
            <mat-form-field>
              <mat-label>Città</mat-label>
              <input matInput name="city" [(ngModel)]="p.city" maxlength="100" />
            </mat-form-field>
            <mat-form-field class="small">
              <mat-label>Prov.</mat-label>
              <input matInput name="province" [(ngModel)]="p.province" maxlength="2" />
            </mat-form-field>
            <mat-form-field class="small">
              <mat-label>Paese</mat-label>
              <input matInput name="country" [(ngModel)]="p.country" maxlength="2" />
            </mat-form-field>
          </div>
          <mat-form-field>
            <mat-label>Note</mat-label>
            <textarea
              matInput
              name="notes"
              [(ngModel)]="notes"
              rows="2"
              maxlength="2000"
            ></textarea>
          </mat-form-field>
        </mat-card-content>
        <mat-card-actions align="end">
          <button
            mat-flat-button
            (click)="saveProfile()"
            [disabled]="!profileValid()"
            data-testid="save-profile"
          >
            Salva anagrafica
          </button>
        </mat-card-actions>
      </mat-card>

      <mat-card appearance="outlined" data-testid="contacts-card">
        <mat-card-header>
          <mat-card-title>Referenti</mat-card-title>
          <mat-card-subtitle>Persone di riferimento: uno solo è il principale</mat-card-subtitle>
        </mat-card-header>
        <mat-card-content>
          <div class="actions">
            <button mat-flat-button (click)="editContact(null)" data-testid="new-contact">
              <mat-icon>person_add</mat-icon>Nuovo referente
            </button>
          </div>
          <table mat-table [dataSource]="tenant().contacts" class="full-width">
            <ng-container matColumnDef="name">
              <th mat-header-cell *matHeaderCellDef>Nome</th>
              <td mat-cell *matCellDef="let c">
                {{ c.firstName }} {{ c.lastName }}
                @if (c.primary) {
                  <span class="chip" data-testid="primary-chip">Principale</span>
                }
                <div class="muted">{{ c.jobRole ?? '' }}</div>
              </td>
            </ng-container>
            <ng-container matColumnDef="contact">
              <th mat-header-cell *matHeaderCellDef>Contatti</th>
              <td mat-cell *matCellDef="let c">
                {{ c.email }}
                <div class="muted">{{ c.phone ?? '' }}</div>
              </td>
            </ng-container>
            <ng-container matColumnDef="actions">
              <th mat-header-cell *matHeaderCellDef></th>
              <td mat-cell *matCellDef="let c">
                <button
                  mat-icon-button
                  (click)="editContact(c)"
                  matTooltip="Modifica"
                  aria-label="Modifica referente"
                >
                  <mat-icon>edit</mat-icon>
                </button>
                <span [matTooltip]="deleteHint(c)">
                  <button
                    mat-icon-button
                    (click)="deleteContact(c)"
                    [disabled]="!!deleteHint(c)"
                    aria-label="Elimina referente"
                  >
                    <mat-icon>delete</mat-icon>
                  </button>
                </span>
              </td>
            </ng-container>
            <tr mat-header-row *matHeaderRowDef="columns"></tr>
            <tr mat-row *matRowDef="let row; columns: columns"></tr>
          </table>
        </mat-card-content>
      </mat-card>
    </div>
  `,
  styles: `
    /* Colonna dei dati abbastanza larga da non tagliare codice fiscale, email e CAP. */
    .grid-2.anagrafica {
      grid-template-columns: minmax(380px, 460px) minmax(0, 1fr);
    }
    .form mat-form-field {
      width: 100%;
    }
    .row {
      display: flex;
      gap: 12px;
    }
    .row mat-form-field {
      flex: 1;
      min-width: 0;
    }
    .row .small {
      flex: 0 0 72px;
    }
    @media (max-width: 900px) {
      .grid-2.anagrafica {
        grid-template-columns: minmax(0, 1fr);
      }
    }
    .chip {
      margin-left: 8px;
      padding: 2px 10px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
      font: var(--mat-sys-label-small);
    }
  `,
})
export class AnagraficaTenantComponent {
  readonly tenant = input.required<SchedaTenant>();
  /** Emesso dopo ogni modifica: la pagina ricarica scheda e registro. */
  readonly changed = output<void>();

  private readonly api = inject(ConsoleApiService);
  private readonly dialog = inject(MatDialog);
  private readonly snack = inject(MatSnackBar);

  readonly columns = ['name', 'contact', 'actions'];
  p: ProfiloAzienda = { ...VUOTO };
  taxCode = '';
  sdiCode = '';
  pecValue = '';
  notes = '';
  private loadedKey = '';

  constructor() {
    effect(() => {
      const { id, profile } = this.tenant();
      // Si reinizializza solo se cambia azienda o il profilo salvato: ricaricare la scheda dopo altre modifiche
      // (referenti, stato, licenza) non deve buttare via ciò che si sta digitando.
      const key = `${id}|${JSON.stringify(profile)}`;
      if (key === this.loadedKey) {
        return;
      }
      this.loadedKey = key;
      this.p = { ...(profile ?? VUOTO) };
      this.taxCode = profile?.taxCode ?? '';
      this.sdiCode = profile?.sdiCode ?? '';
      this.pecValue = profile?.pec ?? '';
      this.notes = profile?.notes ?? '';
    });
  }

  profileValid(): boolean {
    const p = this.p;
    return (
      /^\d{11}$/.test(p.vatNumber.trim()) &&
      !!p.email.trim() &&
      !!p.street.trim() &&
      /^\d{5}$/.test(p.postalCode.trim()) &&
      !!p.city.trim() &&
      /^[A-Za-z]{2}$/.test(p.province.trim()) &&
      /^[A-Za-z]{2}$/.test(p.country.trim()) &&
      (!!this.sdiCode.trim() || !!this.pecValue.trim())
    );
  }

  async saveProfile(): Promise<void> {
    await this.run(
      () =>
        this.api.updateProfile(this.tenant().id, {
          ...this.p,
          vatNumber: this.p.vatNumber.trim(),
          taxCode: this.taxCode.trim() || null,
          sdiCode: this.sdiCode.trim() || null,
          pec: this.pecValue.trim() || null,
          notes: this.notes.trim() || null,
        }),
      'Anagrafica salvata',
    );
  }

  async editContact(contact: Referente | null): Promise<void> {
    const ref = this.dialog.open(ReferenteDialog, { data: { referente: contact } });
    const input = await firstValueFrom(ref.afterClosed());
    if (input) {
      await this.run(
        () => this.api.saveContact(this.tenant().id, contact?.id ?? uuidv7(), input),
        'Referente salvato',
      );
    }
  }

  /** Motivo per cui il referente non si può eliminare (vuoto = si può). */
  deleteHint(contact: Referente): string {
    if (this.tenant().contacts.length <= 1) {
      return "Serve almeno un referente: l'ultimo non si elimina";
    }
    return contact.primary ? 'Indica prima un altro referente come principale' : '';
  }

  async deleteContact(contact: Referente): Promise<void> {
    const ok = await openConfirm(this.dialog, {
      title: 'Eliminare il referente?',
      message: `${contact.firstName} ${contact.lastName} sparisce dai referenti dell'azienda.`,
      confirm: 'Elimina',
    });
    if (ok) {
      await this.run(
        () => this.api.deleteContact(this.tenant().id, contact.id),
        'Referente eliminato',
      );
    }
  }

  private async run(action: () => Promise<unknown>, done: string): Promise<void> {
    try {
      await action();
      this.snack.open(done, undefined, { duration: 2500 });
      this.changed.emit();
    } catch (e) {
      this.snack.open((e as Error).message, 'OK');
    }
  }
}
