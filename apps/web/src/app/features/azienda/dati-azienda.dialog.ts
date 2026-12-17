import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSnackBar } from '@angular/material/snack-bar';
import {
  AnagraficaAzienda,
  DIMENSIONE_MASSIMA_LOGO,
  FORMATI_LOGO,
  ProfiloAziendaService,
  TipoLogo,
} from './profilo-azienda.service';

const VUOTO: AnagraficaAzienda = {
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

/** Popup «Dati dell'azienda»: si apre dal nome dell'azienda in alto. Chi ha `company:manage` li modifica. */
@Component({
  selector: 'app-dati-azienda-dialog',
  imports: [
    FormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressBarModule,
  ],
  template: `
    <h2 mat-dialog-title>Dati dell'azienda</h2>
    @if (caricamento()) {
      <mat-progress-bar mode="indeterminate" aria-label="Caricamento dei dati dell'azienda" />
    }
    <form (ngSubmit)="salva()" #form="ngForm">
      <mat-dialog-content class="form">
        @if (errore(); as e) {
          <p class="errore" role="alert" data-testid="dati-azienda-errore">{{ e }}</p>
        }
        <p class="ragione-sociale" data-testid="dati-azienda-nome">{{ nome() }}</p>
        <p class="muted">
          La ragione sociale la gestisce l'assistenza. Quando salvi, l'assistenza riceve subito una
          notifica con i campi modificati.
        </p>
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
              required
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
            type="email"
            autocomplete="off"
            spellcheck="false"
            name="email"
            [(ngModel)]="p.email"
            maxlength="255"
            required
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
              type="email"
              autocomplete="off"
              spellcheck="false"
              name="pec"
              [(ngModel)]="pecValue"
              maxlength="255"
            />
          </mat-form-field>
        </div>
        <mat-form-field>
          <mat-label>Via e numero civico</mat-label>
          <input matInput name="street" [(ngModel)]="p.street" maxlength="200" required />
        </mat-form-field>
        <div class="row">
          <mat-form-field class="cap">
            <mat-label>CAP</mat-label>
            <input
              matInput
              inputmode="numeric"
              name="cap"
              [(ngModel)]="p.postalCode"
              maxlength="5"
              required
            />
          </mat-form-field>
          <mat-form-field>
            <mat-label>Città</mat-label>
            <input matInput name="city" [(ngModel)]="p.city" maxlength="100" required />
          </mat-form-field>
          <mat-form-field class="sigla">
            <mat-label>Prov.</mat-label>
            <input matInput name="province" [(ngModel)]="p.province" maxlength="2" required />
          </mat-form-field>
          <mat-form-field class="sigla">
            <mat-label>Paese</mat-label>
            <input matInput name="country" [(ngModel)]="p.country" maxlength="2" required />
          </mat-form-field>
        </div>
        <mat-form-field>
          <mat-label>Note</mat-label>
          <textarea matInput rows="2" name="notes" [(ngModel)]="notes" maxlength="2000"></textarea>
        </mat-form-field>
        <p class="muted">Serve almeno uno tra codice SDI e PEC.</p>

        <h3 class="sezione">Loghi dell'azienda</h3>
        <p class="muted">
          PNG, JPEG o WebP, al massimo 2 MB. Si salvano subito, senza premere Salva.
        </p>
        <div class="loghi">
          @for (l of tipiLogo; track l.tipo) {
            <figure class="logo" [class.orizzontale]="l.tipo === 'horizontal'">
              <figcaption>{{ l.etichetta }}</figcaption>
              <div class="anteprima" [attr.data-testid]="'logo-' + l.tipo">
                @if (loghi()[l.tipo]; as url) {
                  <img [src]="url" [alt]="l.etichetta + ' dell’azienda'" />
                } @else {
                  <span class="vuoto">
                    <mat-icon aria-hidden="true">image</mat-icon>
                    Nessun logo
                  </span>
                }
              </div>
              <div class="azioni-logo">
                <input
                  #file
                  type="file"
                  hidden
                  [accept]="formati"
                  (change)="caricaLogo(l.tipo, file)"
                  [attr.data-testid]="'logo-file-' + l.tipo"
                />
                <button
                  mat-stroked-button
                  type="button"
                  [disabled]="caricamento() || logoInCorso() !== null"
                  (click)="file.click()"
                >
                  <mat-icon aria-hidden="true">upload</mat-icon>
                  {{ loghi()[l.tipo] ? 'Sostituisci' : 'Carica' }}
                </button>
                @if (loghi()[l.tipo]) {
                  <button
                    mat-button
                    type="button"
                    [disabled]="logoInCorso() !== null"
                    (click)="rimuoviLogo(l.tipo)"
                    [attr.aria-label]="'Rimuovi ' + l.etichetta.toLowerCase()"
                  >
                    Rimuovi
                  </button>
                }
              </div>
              @if (logoInCorso() === l.tipo) {
                <mat-progress-bar
                  mode="indeterminate"
                  [attr.aria-label]="'Salvataggio ' + l.etichetta.toLowerCase()"
                />
              }
            </figure>
          }
        </div>
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close>Annulla</button>
        <button
          mat-flat-button
          type="submit"
          [disabled]="caricamento() || salvataggio() || !valido()"
          data-testid="dati-azienda-salva"
        >
          Salva
        </button>
      </mat-dialog-actions>
    </form>
  `,
  styles: `
    .form {
      display: flex;
      flex-direction: column;
      gap: 4px;
      min-width: min(560px, 85vw);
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
    .row .cap {
      flex: 0 0 96px;
    }
    .row .sigla {
      flex: 0 0 76px;
    }
    .ragione-sociale {
      margin: 0;
      font: var(--mat-sys-title-medium);
    }
    .muted {
      margin: 0 0 8px;
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .sezione {
      margin: 16px 0 0;
      font: var(--mat-sys-title-small);
    }
    .loghi {
      display: grid;
      grid-template-columns: 1fr 2fr;
      gap: 16px;
    }
    .logo {
      margin: 0;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .logo figcaption {
      font: var(--mat-sys-label-large);
      color: var(--mat-sys-on-surface-variant);
    }
    .anteprima {
      display: flex;
      align-items: center;
      justify-content: center;
      height: 140px;
      padding: 8px;
      border: 1px dashed var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface-container-low);
    }
    .anteprima img {
      max-width: 100%;
      max-height: 100%;
      object-fit: contain;
    }
    .vuoto {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 4px;
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .azioni-logo {
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
    }
    .errore {
      margin: 0 0 8px;
      padding: 8px 12px;
      border-radius: var(--mat-sys-corner-small);
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
    @media (max-width: 599.98px) {
      .row {
        flex-wrap: wrap;
      }
      .loghi {
        grid-template-columns: 1fr;
      }
    }
  `,
})
export class DatiAziendaDialog {
  private readonly service = inject(ProfiloAziendaService);
  private readonly ref = inject(MatDialogRef<DatiAziendaDialog>);
  private readonly snack = inject(MatSnackBar);

  readonly nome = signal('');
  readonly caricamento = signal(true);
  readonly salvataggio = signal(false);
  readonly errore = signal<string | null>(null);
  readonly loghi = signal<Record<TipoLogo, string | null>>({ vertical: null, horizontal: null });
  /** Logo in caricamento o in rimozione (uno alla volta). */
  readonly logoInCorso = signal<TipoLogo | null>(null);
  readonly formati = FORMATI_LOGO.join(',');
  readonly tipiLogo: { tipo: TipoLogo; etichetta: string }[] = [
    { tipo: 'vertical', etichetta: 'Logo verticale' },
    { tipo: 'horizontal', etichetta: 'Logo orizzontale' },
  ];

  p: AnagraficaAzienda = { ...VUOTO };
  taxCode = '';
  sdiCode = '';
  pecValue = '';
  notes = '';

  constructor() {
    void this.carica();
  }

  private async carica(): Promise<void> {
    try {
      const dati = await this.service.load();
      this.nome.set(dati.name);
      this.loghi.set(dati.logos ?? { vertical: null, horizontal: null });
      this.p = { ...dati.profile };
      this.taxCode = dati.profile.taxCode ?? '';
      this.sdiCode = dati.profile.sdiCode ?? '';
      this.pecValue = dati.profile.pec ?? '';
      this.notes = dati.profile.notes ?? '';
    } catch (e) {
      this.errore.set((e as Error).message);
    } finally {
      this.caricamento.set(false);
    }
  }

  /** Stesse regole formali della console; i controlli fiscali (cifra di controllo) li fa il server. */
  valido(): boolean {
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

  async salva(): Promise<void> {
    if (!this.valido() || this.salvataggio()) {
      return;
    }
    this.salvataggio.set(true);
    this.errore.set(null);
    try {
      await this.service.save({
        ...this.p,
        vatNumber: this.p.vatNumber.trim(),
        taxCode: this.taxCode.trim() || null,
        sdiCode: this.sdiCode.trim() || null,
        pec: this.pecValue.trim() || null,
        notes: this.notes.trim() || null,
      });
      this.snack.open("Dati dell'azienda salvati. L'assistenza è stata avvisata.", undefined, {
        duration: 4000,
      });
      this.ref.close(true);
    } catch (e) {
      this.errore.set((e as Error).message);
    } finally {
      this.salvataggio.set(false);
    }
  }

  async caricaLogo(tipo: TipoLogo, input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    input.value = '';
    if (!file) {
      return;
    }
    if (!FORMATI_LOGO.includes(file.type)) {
      this.errore.set('Formato del logo non ammesso: usa PNG, JPEG o WebP.');
      return;
    }
    if (file.size > DIMENSIONE_MASSIMA_LOGO) {
      this.errore.set('Logo troppo grande: il massimo è 2 MB.');
      return;
    }
    await this.aggiornaLogo(tipo, () => this.service.uploadLogo(tipo, file), 'Logo salvato.');
  }

  async rimuoviLogo(tipo: TipoLogo): Promise<void> {
    await this.aggiornaLogo(tipo, () => this.service.removeLogo(tipo), 'Logo rimosso.');
  }

  private async aggiornaLogo(
    tipo: TipoLogo,
    azione: () => ReturnType<ProfiloAziendaService['load']>,
    messaggio: string,
  ): Promise<void> {
    this.logoInCorso.set(tipo);
    this.errore.set(null);
    try {
      const dati = await azione();
      this.loghi.set(dati.logos ?? { vertical: null, horizontal: null });
      this.snack.open(`${messaggio} L'assistenza è stata avvisata.`, undefined, { duration: 4000 });
    } catch (e) {
      this.errore.set((e as Error).message);
    } finally {
      this.logoInCorso.set(null);
    }
  }
}
