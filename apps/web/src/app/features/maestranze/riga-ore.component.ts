import {
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatTooltipModule } from '@angular/material/tooltip';
import { FotoDialog } from '../rapportini/foto.dialog';
import { METEO, Meteo } from '../rapportini/rapportini.service';
import { ContaoreComponent, formatoOre, motivoMancante, oltreLaGiornata } from './ore-comandi';
import {
  CambioCapocantiere,
  inviateInBreve,
  partenzaCapocantiere,
  statoOre,
  testoStato,
} from './ore-squadre.model';
import { DatiOperaio, MOTIVI_CIG, MotivoCig, RigaOre } from './ore.service';

/** Chi guarda la riga: il capocantiere, chi scrive le ore come operaio (anche il caposquadra), o solo il nome. */
export type ModoRiga = 'capocantiere' | 'operaio' | 'nome';

export interface PersonaRiga {
  id: string;
  firstName: string;
  lastName: string;
  qualification: string | null;
}

/** Attesa prima di salvare le ore cambiate dal capocantiere con − e +: un salvataggio solo per più clic. */
const ATTESA_SALVATAGGIO = 700;

/**
 * Una persona di una squadra in «Gestione squadre» (voci 1.12r, 1.12t e 1.12u), come un accordion: da chiuso nome
 * con lo stato a parole, ore lavorate, cassa integrazione con il motivo, meteo e una sola azione; aperto, la
 * lavorazione eseguita e le foto della giornata.
 * - `capocantiere`: vede le ore inviate, parte da quelle, le modifica (salvate subito, in giallo se diverse) e le
 *   conferma; dopo la conferma «Modifica» le riapre.
 * - `operaio`: scrive ore, cassa integrazione con il motivo e lavorazione, poi «Invia al capocantiere»; dopo la
 *   conferma la riga è in sola lettura.
 * - `nome`: un compagno di squadra, solo il nome.
 * La riga non salva da sé: emette `inviaOre` o `correggi` e la pagina passa dalla outbox.
 */
@Component({
  selector: 'app-riga-ore',
  imports: [
    ContaoreComponent,
    FormsModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
    MatTooltipModule,
  ],
  host: { '[class]': "'modo-' + modo()", '[class.aperta]': 'aperta()' },
  template: `
    <div class="persona">
      <span class="avatar" [class.capo]="capo()" aria-hidden="true">{{ iniziali() }}</span>
      <span class="testo">
        <span class="nome">
          {{ persona().lastName }} {{ persona().firstName }}
          @if (tu()) {
            <span class="tu">Tu</span>
          }
        </span>
        <span class="dettaglio">
          {{ capo() ? 'Caposquadra' : persona().qualification || '' }}
          @for (e of etichette(); track e) {
            <span class="etichetta-tipo">{{ e }}</span>
          }
        </span>
        @if (modo() !== 'nome') {
          <span class="chip" [class]="stato()">
            <mat-icon aria-hidden="true">{{ icone[stato()] }}</mat-icon>{{ testo() }}
          </span>
        }
      </span>
    </div>

    @if (modo() !== 'nome') {
      <div class="campo ore" [class.giallo]="giallo()">
        <span class="etichetta">Ore lavorate</span>
        <app-contaore
          [etichetta]="'Ore lavorate di ' + persona().firstName"
          [disabilitato]="bloccata()"
          [valore]="ore()"
          (valoreChange)="cambiaOre($event)"
        />
        @if (giallo()) {
          <span class="nota">L'operaio ne aveva inviate {{ riga()?.workerHours }} h</span>
        }
      </div>

      <div class="campo cig">
        <span class="etichetta">Cassa integrazione</span>
        <app-contaore
          [etichetta]="'Cassa integrazione di ' + persona().firstName"
          [disabilitato]="bloccata()"
          [valore]="cig()"
          (valoreChange)="cambiaCig($event, motivo())"
        />
        @if (cig()) {
          <mat-form-field subscriptSizing="dynamic" class="motivo">
            <mat-label>Motivo</mat-label>
            <mat-select
              [value]="motivo()"
              [disabled]="bloccata()"
              (selectionChange)="cambiaCig(cig(), $event.value)"
            >
              @for (m of motivi; track m.valore) {
                <mat-option [value]="m.valore">{{ m.etichetta }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
        }
        @if (senzaMotivo()) {
          <span class="avviso" role="status">
            <mat-icon aria-hidden="true">error_outline</mat-icon>Scegli il motivo
          </span>
        }
      </div>

      <div class="campo meteo">
        <span class="etichetta" [id]="'meteo-' + persona().id">
          Meteo{{ modo() === 'operaio' && meteoScelto() ? ': ' + meteoScelto()!.etichetta : '' }}
        </span>
        @if (modo() === 'operaio') {
          <mat-button-toggle-group
            [attr.aria-labelledby]="'meteo-' + persona().id"
            [value]="meteo()"
            [disabled]="bloccata()"
            (change)="meteo.set($event.value)"
            hideSingleSelectionIndicator
          >
            @for (m of meteoValori; track m.valore) {
              <mat-button-toggle
                [value]="m.valore"
                [attr.aria-label]="m.etichetta"
                [matTooltip]="m.etichetta"
              >
                <mat-icon>{{ m.icona }}</mat-icon>
              </mat-button-toggle>
            }
          </mat-button-toggle-group>
        } @else {
          <span class="meteo-letto">
            @if (meteoScelto(); as m) {
              <mat-icon aria-hidden="true">{{ m.icona }}</mat-icon>{{ m.etichetta }}
            } @else {
              Non indicato
            }
          </span>
        }
      </div>

      <div class="azione">
        @if (modo() === 'capocantiere' && puoScrivere()) {
          @if (stato() === 'confermate' && !sbloccata()) {
            <button mat-button type="button" (click)="sbloccata.set(true)">Modifica</button>
          } @else if (stato() !== 'confermate') {
            @if (ore() != null) {
              <button mat-flat-button type="button" [disabled]="senzaMotivo()" (click)="conferma()">
                Conferma
              </button>
            }
          } @else {
            <button mat-button type="button" (click)="sbloccata.set(false)">Fatto</button>
          }
        }
        @if (modo() === 'operaio' && stato() !== 'confermate') {
          <button
            mat-flat-button
            type="button"
            [disabled]="senzaMotivo() || troppe() || !modificata()"
            (click)="invia()"
          >
            <mat-icon>send</mat-icon>{{ riga()?.workerSentAt ? 'Reinvia' : 'Invia' }}
          </button>
        }
      </div>

      <button
        mat-icon-button
        type="button"
        class="dettagli"
        (click)="aperta.set(!aperta())"
        [attr.aria-expanded]="aperta()"
        [attr.aria-label]="'Lavorazione e foto di ' + persona().firstName"
        matTooltip="Lavorazione e foto"
      >
        <mat-icon>{{ aperta() ? 'expand_less' : 'expand_more' }}</mat-icon>
      </button>

      @if (aperta()) {
        <div class="sotto">
          @if (modo() === 'operaio') {
            <mat-form-field subscriptSizing="dynamic" class="attivita">
              <mat-label>Lavorazione eseguita</mat-label>
              <textarea
                matInput
                rows="2"
                maxlength="2000"
                [disabled]="bloccata()"
                [ngModel]="attivita()"
                (ngModelChange)="attivita.set($event)"
                placeholder="Es. casseri dei pilastri al piano terra"
              ></textarea>
            </mat-form-field>
          } @else {
            <p class="attivita-testo">
              <span class="etichetta">Lavorazione eseguita</span>
              {{ riga()?.workerActivity || 'Non indicata' }}
            </p>
          }
          <div class="foto">
            <button mat-stroked-button type="button" [disabled]="!riga()" (click)="foto()">
              <mat-icon>photo_library</mat-icon>Foto della lavorazione
            </button>
            @if (!riga()) {
              <span class="nota">Le foto si aggiungono dopo aver salvato le ore.</span>
            }
          </div>
        </div>
      }
    }
    <span class="azioni"><ng-content /></span>
  `,
  styles: `
    :host {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-start;
      gap: 8px 16px;
      padding: 10px 8px 10px 16px;
      border-top: 1px solid var(--mat-sys-outline-variant);
    }
    :host(.modo-nome) {
      padding-block: 8px;
    }
    .persona {
      display: flex;
      flex: 1 1 180px;
      align-items: center;
      gap: 12px;
      min-width: 0;
    }
    .testo {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 2px;
      min-width: 0;
    }
    .nome {
      display: flex;
      align-items: center;
      gap: 8px;
      max-width: 100%;
      font: var(--mat-sys-body-large);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .campo {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 4px;
    }
    /* Larghezze fisse: le colonne restano allineate da una riga all'altra. */
    .ore {
      width: 140px;
    }
    .cig {
      width: 150px;
    }
    :host(.modo-capocantiere) .meteo {
      width: 130px;
    }
    .azione {
      display: flex;
      justify-content: flex-end;
      min-width: 120px;
      white-space: nowrap;
    }
    /* I campi hanno l'etichetta sopra: persona, azione e freccia si centrano sui comandi. */
    .persona,
    .azione,
    .dettagli,
    .azioni {
      align-self: center;
    }
    .azioni {
      display: flex;
      justify-content: flex-end;
    }
    .azioni:empty {
      display: none;
    }
    .etichetta-tipo {
      margin-left: 6px;
      padding: 0 8px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-surface-container-highest);
      font: var(--mat-sys-label-small);
    }
    .tu {
      padding: 0 8px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-primary);
      color: var(--mat-sys-on-primary);
      font: var(--mat-sys-label-small);
    }
    .dettaglio,
    .etichetta,
    .nota {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .avatar {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex: none;
      width: 36px;
      height: 36px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
      font: var(--mat-sys-label-large);
    }
    .avatar.capo {
      background: var(--mat-sys-tertiary);
      color: var(--mat-sys-on-tertiary);
    }
    /* Ore diverse da quelle inviate: giallo come riempimento, la nota e lo stato lo dicono a parole. */
    .ore.giallo app-contaore {
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
    }
    .motivo {
      width: 150px;
    }
    .avviso {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-error);
    }
    .avviso mat-icon {
      font-size: 16px;
      width: 16px;
      height: 16px;
    }
    .meteo mat-button-toggle-group {
      --mat-button-toggle-height: 40px;
    }
    .meteo mat-button-toggle mat-icon {
      vertical-align: middle;
    }
    .meteo-letto {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-height: 40px;
      font: var(--mat-sys-body-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .chip {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 10px 2px 6px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-surface-container-highest);
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-label-medium);
    }
    .chip mat-icon {
      flex: none;
      font-size: 16px;
      width: 16px;
      height: 16px;
    }
    .chip.inviate {
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .chip.diverse {
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
    }
    .chip.confermate {
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
    }
    .sotto {
      display: flex;
      flex: 1 1 100%;
      flex-wrap: wrap;
      align-items: flex-start;
      gap: 16px 24px;
      margin: 4px 0 6px 48px;
      padding: 12px 16px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface-container);
    }
    .attivita,
    .attivita-testo {
      flex: 1 1 320px;
    }
    .attivita-testo {
      display: flex;
      flex-direction: column;
      margin: 0;
      font: var(--mat-sys-body-medium);
      white-space: pre-line;
    }
    .foto {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    /* Telefono e finestre strette: persona e freccia, poi ore e cassa integrazione, poi meteo e azione. */
    @media (max-width: 760px) {
      :host(:not(.modo-nome)) {
        gap: 12px;
        padding: 12px 8px 14px 12px;
      }
      :host(:not(.modo-nome)) .persona {
        flex-basis: calc(100% - 60px);
      }
      .dettagli {
        order: -1;
      }
      .persona {
        order: -2;
      }
      .ore,
      .cig,
      :host(.modo-capocantiere) .meteo {
        flex: 1 1 140px;
        width: auto;
      }
      .meteo,
      .azione {
        flex: 1 1 100%;
        width: auto;
      }
      .meteo mat-button-toggle-group {
        display: flex;
        width: 100%;
        --mat-button-toggle-height: 44px;
      }
      .meteo mat-button-toggle {
        flex: 1;
      }
      .azione button {
        flex: 1;
        min-height: 48px;
      }
      .sotto {
        margin-left: 0;
      }
    }
  `,
})
export class RigaOreComponent {
  private readonly dialog = inject(MatDialog);

  readonly persona = input.required<PersonaRiga>();
  readonly riga = input<RigaOre | undefined>(undefined);
  /** Il giorno della pagina: cambiandolo la bozza riparte anche se la riga resta vuota. */
  readonly giorno = input.required<string>();
  readonly modo = input.required<ModoRiga>();
  readonly capo = input(false);
  readonly tu = input(false);
  /** Brevi etichette accanto alla qualifica (es. «Subappalto», «Disponibile»). */
  readonly etichette = input<readonly string[]>([]);
  /** Per il capocantiere: può correggere e confermare (`maestranze-personale:edit`). */
  readonly puoScrivere = input(true);

  readonly inviaOre = output<DatiOperaio>();
  readonly correggi = output<CambioCapocantiere>();

  protected readonly icone = {
    'da-segnare': 'schedule',
    'non-inviate': 'edit_note',
    inviate: 'mark_email_unread',
    diverse: 'difference',
    confermate: 'verified',
  } as const;
  protected readonly motivi = MOTIVI_CIG;
  protected readonly meteoValori = METEO;

  protected readonly ore = signal<number | null>(null);
  protected readonly cig = signal<number | null>(null);
  protected readonly motivo = signal<MotivoCig | null>(null);
  protected readonly attivita = signal('');
  /** Meteo della giornata, scelto dall'operaio (voce 1.12u); il capocantiere lo legge. */
  protected readonly meteo = signal<Meteo | null>(null);
  protected readonly meteoScelto = computed(() => METEO.find((m) => m.valore === this.meteo()));
  protected readonly aperta = signal(false);
  /** Il capocantiere ha riaperto con «Modifica» una riga già confermata. */
  protected readonly sbloccata = signal(false);
  private attesa: ReturnType<typeof setTimeout> | undefined;
  /** Cosa il capocantiere ha cambiato e non è ancora salvato. */
  private readonly toccati = new Set<'ore' | 'cig'>();

  protected readonly stato = computed(() => statoOre(this.riga()));
  /** Lo stato a parole; al capocantiere con le ore inviate dentro (voce 1.12t). */
  protected readonly testo = computed(() =>
    testoStato(this.stato(), this.modo() === 'capocantiere' ? inviateInBreve(this.riga()) : null),
  );
  protected readonly senzaMotivo = computed(() => motivoMancante(this.cig(), this.motivo()));
  protected readonly troppe = computed(() => oltreLaGiornata(this.ore(), this.cig()));
  protected readonly iniziali = computed(() =>
    `${this.persona().firstName.charAt(0)}${this.persona().lastName.charAt(0)}`.toUpperCase(),
  );
  protected readonly bloccata = computed(() => {
    const confermata = !!this.riga()?.confirmedAt;
    return this.modo() === 'capocantiere'
      ? !this.puoScrivere() || (confermata && !this.sbloccata())
      : confermata;
  });
  /** Ore del capocantiere diverse da quelle inviate: in giallo. */
  protected readonly giallo = computed(() => {
    const r = this.riga();
    return (
      this.modo() === 'capocantiere' &&
      !!r?.workerSentAt &&
      r.workerHours != null &&
      this.ore() != null &&
      this.ore() !== r.workerHours
    );
  });
  /** Per l'operaio: c'è qualcosa da inviare (mai inviate, o cambiate dopo l'invio). */
  protected readonly modificata = computed(() => {
    const r = this.riga();
    if (!r?.workerSentAt) {
      return true;
    }
    return (
      this.ore() !== r.workerHours ||
      (this.cig() || null) !== r.workerCigHours ||
      (this.cig() ? this.motivo() : null) !== r.workerCigReason ||
      (this.attivita().trim() || null) !== r.workerActivity ||
      this.meteo() !== r.workerWeather
    );
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.attesa));
    // A ogni riga o giorno nuovo (salvataggio, ricarica) la bozza riparte dai valori salvati. Se intanto il
    // capocantiere ha cambiato qualcosa nello stesso giorno, quei valori restano e si salvano subito dopo.
    let giornoPrima: string | null = null;
    effect(() => {
      const r = this.riga();
      const modo = this.modo();
      const giorno = this.giorno();
      untracked(() => {
        clearTimeout(this.attesa);
        const tieni = giorno === giornoPrima ? new Set(this.toccati) : new Set<'ore' | 'cig'>();
        giornoPrima = giorno;
        this.toccati.clear();
        if (modo === 'capocantiere') {
          const p = partenzaCapocantiere(r);
          if (!tieni.has('ore')) {
            this.ore.set(p.ore);
          }
          if (!tieni.has('cig')) {
            this.cig.set(p.cig);
            this.motivo.set(p.motivo);
          }
          tieni.forEach((cosa) => this.salvaDopo(cosa));
        } else {
          this.ore.set(r ? (r.workerHours ?? r.managerHours ?? 0) : 8);
          this.cig.set(r?.workerCigHours ?? null);
          this.motivo.set(r?.workerCigReason ?? null);
          this.attivita.set(r?.workerActivity ?? '');
        }
        this.meteo.set(r?.workerWeather ?? null);
        if (!r?.confirmedAt) {
          this.sbloccata.set(false);
        }
      });
    });
  }

  protected cambiaOre(ore: number | null): void {
    this.ore.set(ore);
    if (this.modo() === 'capocantiere') {
      this.salvaDopo('ore');
    }
  }

  protected cambiaCig(ore: number | null, motivo: MotivoCig | null): void {
    this.cig.set(ore);
    this.motivo.set(motivo);
    if (this.modo() === 'capocantiere') {
      this.salvaDopo('cig');
    }
  }

  protected conferma(): void {
    clearTimeout(this.attesa);
    const r = this.riga();
    // Senza ore inviate le ore del capocantiere vanno salvate insieme alla conferma.
    if (r?.workerHours == null) {
      this.toccati.add('ore');
    }
    this.correggi.emit({ ...this.cambiamenti(), confirmed: true });
    this.toccati.clear();
  }

  protected invia(): void {
    this.inviaOre.emit({
      workerHours: this.ore(),
      workerActivity: this.attivita(),
      workerCigHours: this.cig() || null,
      workerCigReason: this.cig() ? this.motivo() : null,
      workerWeather: this.meteo(),
      send: true,
    });
  }

  protected foto(): void {
    const r = this.riga();
    if (!r) {
      return;
    }
    this.dialog.open(FotoDialog, {
      data: {
        titolo: 'Foto della lavorazione',
        sottotitolo: `${this.persona().lastName} ${this.persona().firstName}, ${formatoOre(
          r.workerHours ?? r.managerHours,
        )} h`,
        entityType: 'work_hours',
        entityId: r.id,
      },
      width: '560px',
      maxWidth: '100vw',
    });
  }

  private salvaDopo(cosa: 'ore' | 'cig'): void {
    this.toccati.add(cosa);
    clearTimeout(this.attesa);
    this.attesa = setTimeout(() => {
      if (!oltreLaGiornata(this.ore(), this.cig()) && !this.senzaMotivo()) {
        this.correggi.emit(this.cambiamenti());
        this.toccati.clear();
      }
    }, ATTESA_SALVATAGGIO);
  }

  /** I valori che il capocantiere ha cambiato; la cassa integrazione solo con il motivo. */
  private cambiamenti(): CambioCapocantiere {
    const cambio: CambioCapocantiere = {};
    if (this.toccati.has('ore')) {
      cambio.managerHours = this.ore();
    }
    if (this.toccati.has('cig') && !this.senzaMotivo()) {
      cambio.cigHours = this.cig() ?? 0;
      cambio.cigReason = this.cig() ? this.motivo() : null;
    }
    return cambio;
  }
}
