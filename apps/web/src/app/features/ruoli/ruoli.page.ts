import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatListModule } from '@angular/material/list';
import { MatSnackBar } from '@angular/material/snack-bar';
import { openConfirm } from '../../shared/dialogo-conferma';
import { EditorPermessi } from './editor-permessi.component';
import { GerarchiaRuoli } from './gerarchia-ruoli.component';
import { PermessoConcedibile, Ruolo, RuoliService } from './ruoli.service';

/** Codice breve (a-z, 0-9, trattino) proposto a partire dal nome del ruolo. */
export function codiceDa(etichetta: string): string {
  return etichetta
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');
}

export const ORIGINE: Record<Ruolo['kind'], string> = {
  system: 'Di sistema',
  standard: 'Standard',
  custom: 'Personalizzato',
};

/**
 * Ruoli dell'azienda (voce 2.7, ADR 0035): elenco e editor dei permessi per modulo e livello. Solo per chi ha
 * `roles:manage`. Le regole vere (nessuna escalation, ruolo di sistema in sola lettura, ruolo assegnato che non si
 * elimina) sono nel backend: qui si mostrano le conseguenze e i messaggi dell'API.
 */
@Component({
  selector: 'app-ruoli',
  imports: [
    FormsModule,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatListModule,
    EditorPermessi,
    GerarchiaRuoli,
  ],
  template: `
    <div class="page">
      <div class="page-header">
        <h1>Permessi per ruolo</h1>
        <span class="subtitle">{{ ruoli().length }} ruoli nell'azienda</span>
        <span class="spacer"></span>
        <button
          mat-flat-button
          (click)="nuovo()"
          [disabled]="loading() || busy()"
          data-testid="new-role"
        >
          <mat-icon>add</mat-icon>Nuovo ruolo
        </button>
      </div>

      <p class="muted nota-tempi" data-testid="timing-note">
        Le modifiche valgono per gli utenti dal loro prossimo accesso o rinnovo della sessione.
        Durante la transizione il sistema applica ancora i permessi dei ruoli base del provider di
        identità: gli altri diventano effettivi con il passaggio completo ai ruoli dell'azienda.
      </p>

      @if (error()) {
        <div class="banner error" role="alert"><mat-icon>error</mat-icon>{{ error() }}</div>
      }

      @if (!loading() || ruoli().length > 0) {
        <app-gerarchia-ruoli
          [ruoli]="ruoli()"
          [selezionato]="nuovoRuolo() ? null : (selezionato()?.code ?? null)"
          [occupato]="busy()"
          (selezione)="sceltaDalloSchema($event)"
          (salva)="salvaGerarchia($event)"
        />
      }

      <div class="grid-2">
        <mat-card appearance="outlined">
          <mat-action-list aria-label="Ruoli dell'azienda">
            @for (r of elenco(); track r.code) {
              <button
                mat-list-item
                (click)="seleziona(r)"
                [class.attivo]="!nuovoRuolo() && selezionato()?.code === r.code"
                [attr.aria-current]="
                  !nuovoRuolo() && selezionato()?.code === r.code ? 'true' : null
                "
                [attr.data-testid]="'role-' + r.code"
              >
                <span matListItemTitle>{{ r.label }}</span>
                <span matListItemLine>
                  {{ origine[r.kind]
                  }}{{ r.kind === 'standard' && r.customized ? ' (personalizzato)' : '' }} ·
                  {{ r.userCount }} {{ r.userCount === 1 ? 'utente' : 'utenti'
                  }}{{ r.templateUpdate ? ' · nuova versione del modello' : '' }}
                </span>
              </button>
            }
          </mat-action-list>
          @if (!loading() && ruoli().length === 0) {
            <div class="empty muted">Nessun ruolo.</div>
          }
        </mat-card>

        @if (bozza(); as b) {
          <mat-card appearance="outlined">
            <mat-card-content>
              <form #form="ngForm" (ngSubmit)="salva()" class="form">
                <h2>{{ nuovoRuolo() ? 'Nuovo ruolo' : b.label }}</h2>
                @if (soloLettura()) {
                  <p class="muted" data-testid="readonly-note">
                    Il ruolo di sistema ha tutti i permessi e non si modifica. Chi lo ha può gestire
                    anche i ruoli.
                  </p>
                }
                @if (selezionato()?.templateUpdate; as agg) {
                  <section
                    class="aggiornamento"
                    role="region"
                    aria-label="Nuova versione del modello"
                    data-testid="template-update"
                  >
                    <h3>Nuova versione del modello «{{ agg.label }}»</h3>
                    <p>
                      Hai personalizzato questo ruolo: non lo modifichiamo da soli. Applicando il
                      modello il ruolo torna alla versione {{ agg.version }}; ignorando, la tua
                      configurazione resta e questa versione non ti viene riproposta.
                    </p>
                    <p data-testid="template-added">
                      <strong>Riceverebbe:</strong>
                      {{ agg.added.length ? nomiPermessi(agg.added) : 'nessun permesso nuovo' }}
                    </p>
                    <p data-testid="template-removed">
                      <strong>Perderebbe:</strong>
                      {{ agg.removed.length ? nomiPermessi(agg.removed) : 'nessun permesso' }}
                    </p>
                    <div class="actions">
                      <span class="spacer"></span>
                      <button
                        mat-button
                        type="button"
                        (click)="decidi('ignore')"
                        [disabled]="busy()"
                        data-testid="template-ignore"
                      >
                        Ignora questa versione
                      </button>
                      <button
                        mat-flat-button
                        type="button"
                        (click)="decidi('apply')"
                        [disabled]="busy()"
                        data-testid="template-apply"
                      >
                        Applica il modello
                      </button>
                    </div>
                  </section>
                }
                <mat-form-field>
                  <mat-label>Nome del ruolo</mat-label>
                  <input
                    matInput
                    name="label"
                    [(ngModel)]="b.label"
                    (ngModelChange)="proponiCodice()"
                    required
                    maxlength="60"
                    [disabled]="soloLettura()"
                    data-testid="role-label"
                  />
                </mat-form-field>
                @if (nuovoRuolo()) {
                  <mat-form-field>
                    <mat-label>Codice</mat-label>
                    <input
                      matInput
                      autocomplete="off"
                      spellcheck="false"
                      name="code"
                      [(ngModel)]="b.code"
                      (ngModelChange)="codiceModificato = true"
                      required
                      pattern="[a-z0-9\\-]{2,40}"
                      data-testid="role-code"
                    />
                    <mat-hint
                      >Da 2 a 40 caratteri: lettere minuscole, cifre e trattino. Non si cambia
                      più.</mat-hint
                    >
                  </mat-form-field>
                }

                <h3 class="titolo-permessi">Permessi</h3>
                <app-editor-permessi
                  [permessi]="permessi()"
                  [(value)]="permessiScelti"
                  [soloLettura]="soloLettura()"
                />

                <div class="actions">
                  @if (puoEliminare()) {
                    <button
                      mat-button
                      type="button"
                      (click)="elimina()"
                      [disabled]="busy()"
                      data-testid="delete-role"
                    >
                      <mat-icon>delete</mat-icon>Elimina
                    </button>
                  } @else if (!nuovoRuolo()) {
                    <span class="muted" data-testid="delete-note">{{ motivoNoElimina() }}</span>
                  }
                  <span class="spacer"></span>
                  @if (nuovoRuolo()) {
                    <button mat-button type="button" (click)="annulla()" [disabled]="busy()">
                      Annulla
                    </button>
                  }
                  @if (!soloLettura()) {
                    <button
                      mat-flat-button
                      type="submit"
                      [disabled]="form.invalid || busy()"
                      data-testid="save-role"
                    >
                      Salva
                    </button>
                  }
                </div>
              </form>
            </mat-card-content>
          </mat-card>
        }
      </div>
    </div>
  `,
  styles: `
    .nota-tempi {
      margin: -8px 0 16px;
      max-width: 80ch;
    }
    .form {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    h2 {
      margin: 0 0 8px;
      font: var(--mat-sys-title-large);
    }
    .titolo-permessi {
      margin: 12px 0 0;
      font: var(--mat-sys-title-medium);
    }
    .actions {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-top: 16px;
    }
    .actions .spacer {
      flex: 1;
    }
    .aggiornamento {
      margin-bottom: 12px;
      padding: 12px 16px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
    }
    .aggiornamento h3 {
      margin: 0 0 8px;
      font: var(--mat-sys-title-medium);
    }
    .aggiornamento p {
      margin: 4px 0;
    }
    .empty {
      padding: 16px;
    }
    .muted {
      color: var(--mat-sys-on-surface-variant);
    }
    button.attivo {
      background: var(--mat-sys-secondary-container);
    }
  `,
})
export class RuoliPage implements OnInit {
  private readonly service = inject(RuoliService);
  private readonly dialog = inject(MatDialog);
  private readonly snack = inject(MatSnackBar);

  readonly origine = ORIGINE;
  readonly ruoli = signal<Ruolo[]>([]);
  readonly permessi = signal<PermessoConcedibile[]>([]);
  readonly selezionato = signal<Ruolo | null>(null);
  readonly nuovoRuolo = signal(false);
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);

  /** Campi in modifica (il modulo li lega con ngModel, quindi sono un oggetto semplice). */
  readonly bozza = signal<{ code: string; label: string } | null>(null);
  readonly permessiScelti = signal<ReadonlySet<string>>(new Set());
  codiceModificato = false;

  /** L'elenco segue la gerarchia: dal livello più alto al più basso, poi per nome. */
  readonly elenco = computed(() =>
    [...this.ruoli()].sort(
      (a, b) =>
        (a.hierarchyLevel ?? 99) - (b.hierarchyLevel ?? 99) || a.label.localeCompare(b.label, 'it'),
    ),
  );

  readonly soloLettura = computed(
    () => !this.nuovoRuolo() && this.selezionato()?.kind === 'system',
  );
  readonly puoEliminare = computed(() => {
    const r = this.selezionato();
    return !this.nuovoRuolo() && r?.kind === 'custom' && r.userCount === 0;
  });

  async ngOnInit(): Promise<void> {
    await this.carica();
  }

  seleziona(ruolo: Ruolo): void {
    this.nuovoRuolo.set(false);
    this.selezionato.set(ruolo);
    this.bozza.set({ code: ruolo.code, label: ruolo.label });
    this.permessiScelti.set(new Set(ruolo.permissions));
    this.error.set(null);
  }

  sceltaDalloSchema(code: string): void {
    const ruolo = this.ruoli().find((r) => r.code === code);
    if (ruolo) {
      this.seleziona(ruolo);
    }
  }

  async salvaGerarchia(livelli: string[][]): Promise<void> {
    await this.run(async () => {
      await this.service.saveHierarchy(livelli);
      await this.carica(this.selezionato()?.code);
      this.snack.open('Gerarchia salvata', 'Chiudi', { duration: 4000 });
    });
  }

  nuovo(): void {
    this.nuovoRuolo.set(true);
    this.selezionato.set(null);
    this.bozza.set({ code: '', label: '' });
    this.permessiScelti.set(new Set());
    this.codiceModificato = false;
    this.error.set(null);
  }

  annulla(): void {
    this.nuovoRuolo.set(false);
    const primo = this.ruoli()[0];
    if (primo) {
      this.seleziona(primo);
    } else {
      this.bozza.set(null);
    }
  }

  proponiCodice(): void {
    const b = this.bozza();
    if (b && this.nuovoRuolo() && !this.codiceModificato) {
      b.code = codiceDa(b.label);
    }
  }

  motivoNoElimina(): string {
    const r = this.selezionato();
    if (!r) {
      return '';
    }
    if (r.kind === 'system') {
      return 'Il ruolo di sistema non si elimina.';
    }
    if (r.kind === 'standard') {
      return 'I ruoli standard non si eliminano: si possono personalizzare.';
    }
    return r.userCount > 0 ? 'Il ruolo è assegnato a degli utenti: toglilo prima a tutti.' : '';
  }

  async salva(): Promise<void> {
    const b = this.bozza();
    if (!b || this.soloLettura()) {
      return;
    }
    const permissions = [...this.permessiScelti()].sort();
    await this.run(async () => {
      if (this.nuovoRuolo()) {
        const creato = await this.service.create({
          code: b.code,
          label: b.label.trim(),
          permissions,
        });
        await this.carica(creato.code);
        this.snack.open('Ruolo creato', 'Chiudi', { duration: 4000 });
      } else {
        const corrente = this.selezionato()!;
        await this.service.update(corrente.code, {
          label: b.label.trim(),
          permissions,
          version: corrente.version,
        });
        await this.carica(corrente.code);
        this.snack.open('Ruolo salvato', 'Chiudi', { duration: 4000 });
      }
    });
  }

  /** Etichette dei permessi (dal catalogo); un codice sconosciuto si mostra com'è. */
  nomiPermessi(codici: string[]): string {
    const etichette = new Map(this.permessi().map((p) => [p.code, p.label]));
    return codici.map((c) => etichette.get(c) ?? c).join(', ');
  }

  /** Applica o ignora la nuova versione del modello per il ruolo selezionato (voce 2.8). */
  async decidi(azione: 'apply' | 'ignore'): Promise<void> {
    const r = this.selezionato();
    const agg = r?.templateUpdate;
    if (!r || !agg) {
      return;
    }
    if (azione === 'apply') {
      const ok = await openConfirm(this.dialog, {
        title: 'Applicare il modello?',
        message: `Il ruolo «${r.label}» torna alla versione ${agg.version} del modello: perde le tue personalizzazioni. Gli utenti lo vedono dal prossimo accesso.`,
        confirm: 'Applica',
      });
      if (!ok) {
        return;
      }
    }
    await this.run(async () => {
      await this.service.decideTemplateUpdate(r.code, azione, agg.version);
      await this.carica(r.code);
      this.snack.open(azione === 'apply' ? 'Modello applicato' : 'Versione ignorata', 'Chiudi', {
        duration: 4000,
      });
    });
  }

  async elimina(): Promise<void> {
    const r = this.selezionato();
    if (!r || !this.puoEliminare()) {
      return;
    }
    const ok = await openConfirm(this.dialog, {
      title: 'Eliminare il ruolo?',
      message: `Il ruolo «${r.label}» viene eliminato. Nessun utente lo ha.`,
      confirm: 'Elimina',
    });
    if (!ok) {
      return;
    }
    await this.run(async () => {
      await this.service.delete(r.code);
      await this.carica();
      this.snack.open('Ruolo eliminato', 'Chiudi', { duration: 4000 });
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

  /** Ricarica ruoli e catalogo; riseleziona il ruolo indicato (o il primo). */
  private async carica(daSelezionare?: string): Promise<void> {
    this.loading.set(true);
    try {
      const [ruoli, permessi] = await Promise.all([
        this.service.list(),
        this.service.permissions(),
      ]);
      this.ruoli.set(ruoli);
      this.permessi.set(permessi);
      this.nuovoRuolo.set(false);
      const scelto = ruoli.find((r) => r.code === daSelezionare) ?? ruoli[0];
      if (scelto) {
        this.seleziona(scelto);
      } else {
        this.selezionato.set(null);
        this.bozza.set(null);
      }
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.loading.set(false);
    }
  }
}
