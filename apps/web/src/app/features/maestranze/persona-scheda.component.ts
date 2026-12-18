import {
  Component,
  ElementRef,
  Injector,
  OnInit,
  afterNextRender,
  booleanAttribute,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatTooltipModule } from '@angular/material/tooltip';
import { CampoDataComponent } from '../../shared/campo-data.component';
import { euro } from '../../shared/euro';
import {
  DatiPersona,
  ETICHETTE_TIPO,
  Persona,
  TipoPersona,
  datiDi,
  nomeCompleto,
  oggiIso,
} from './personale.service';
import { statoImpegno, testoImpegno, testoSquadra } from './personale.filtri';
import { dataItaliana } from './squadre.model';

export interface Opzione {
  id: string;
  etichetta: string;
  /** Fine prevista (cantieri), usata per precompilare «Fino al». */
  fine?: string | null;
}

export interface DatiSchedaPersona {
  /** Assente per una persona nuova. */
  persona?: Persona;
  cantieri: Opzione[];
  /** Utenti dell'azienda collegabili alla scheda; vuoto per chi non gestisce gli utenti. */
  utenti: Opzione[];
  puoModificare: boolean;
}

export type EsitoSchedaPersona = { azione: 'salva'; dati: DatiPersona } | { azione: 'elimina' };

const VUOTA: DatiPersona = {
  kind: 'company',
  firstName: '',
  lastName: '',
  qualification: null,
  companyName: null,
  hourlyCost: 0,
  phone: null,
  email: null,
  active: true,
  siteId: null,
  siteFrom: null,
  siteUntil: null,
  teamLeader: false,
  teamLeaderId: null,
  userId: null,
  notes: null,
};

/**
 * Scheda di una persona: si apre in sola lettura, «Modifica» la rende modificabile (voce 1.12a).
 * La stessa scheda vive nel pannello laterale dell'elenco personale (`pannello`, voce 4.6b) e nella finestra di
 * `PersonaDialog` («Aggiungi persona»). Non salva da sé: emette `esito` e la pagina scrive in outbox.
 */
@Component({
  selector: 'app-persona-scheda',
  host: { '[class.pannello]': 'pannello()', '(keydown.escape)': 'esc($event)' },
  imports: [
    CampoDataComponent,
    FormsModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
    MatSlideToggleModule,
    MatTooltipModule,
    RouterLink,
  ],
  template: `
    <header class="testata">
      <h2 class="titolo" tabindex="-1">
        {{ titolo() }}
        @if (p && !modifica()) {
          <span class="sottotitolo"
            >{{ p.qualification || 'Qualifica non indicata'
            }}{{
              p.kind !== 'company' ? ' · ' + tipi[p.kind] + ' ' + (p.companyName ?? '') : ''
            }}</span
          >
        }
      </h2>
      @if (pannello()) {
        <button
          mat-icon-button
          class="chiudi"
          (click)="chiudi.emit()"
          aria-label="Chiudi il dettaglio (Esc)"
          matTooltip="Chiudi (Esc)"
        >
          <mat-icon>close</mat-icon>
        </button>
      }
    </header>
    <div class="corpo">
      @if (p && !modifica()) {
        @if (p.teamLeader || !p.active || scaduto()) {
          <div class="avvisi" role="status">
            @if (!p.active) {
              <span class="chip spento"
                ><mat-icon aria-hidden="true">person_off</mat-icon>Non attiva</span
              >
            }
            @if (p.teamLeader) {
              <span class="chip"><mat-icon aria-hidden="true">star</mat-icon>Caposquadra</span>
            }
            @if (scaduto()) {
              <span class="chip errore"
                ><mat-icon aria-hidden="true">event_busy</mat-icon>Impegno scaduto</span
              >
            }
          </div>
        }
        <dl class="lettura">
          <dt>Cantiere</dt>
          <dd>
            @if (d.siteId) {
              {{ etichetta(dati().cantieri, d.siteId) || 'Cantiere non visibile' }}
            } @else if (d.active) {
              <span class="libero">Disponibile</span>
            } @else {
              Nessuno
            }
            @if (inSquadra() && d.siteId) {
              <span class="sotto">Quello della squadra</span>
            }
          </dd>
          @if (d.active && d.siteId) {
            <dt>Impegno</dt>
            <dd>{{ impegno() }}</dd>
          }
          <dt>Squadra</dt>
          <dd>{{ testoSquadra() }}</dd>
          <dt>Costo orario</dt>
          <dd class="num">{{ euro(d.hourlyCost) }}/h</dd>
          @if (d.userId) {
            <dt>Utente</dt>
            <dd>{{ etichetta(dati().utenti, d.userId) || 'Collegato' }}</dd>
          }
          <dt>Telefono</dt>
          <dd>
            @if (d.phone) {
              <a [href]="'tel:' + d.phone">{{ d.phone }}</a>
            } @else {
              —
            }
          </dd>
          <dt>Email</dt>
          <dd>
            @if (d.email) {
              <a class="spezza" [href]="'mailto:' + d.email">{{ d.email }}</a>
            } @else {
              —
            }
          </dd>
          @if (d.notes) {
            <dt>Note</dt>
            <dd class="note">{{ d.notes }}</dd>
          }
        </dl>
      } @else {
        <form class="modulo" (ngSubmit)="salva()" id="modulo-persona">
          <mat-button-toggle-group
            class="tipo"
            name="kind"
            aria-label="Tipo di rapporto"
            hideSingleSelectionIndicator
            [(ngModel)]="d.kind"
          >
            @for (t of chiaviTipo; track t) {
              <mat-button-toggle [value]="t">{{ tipi[t] }}</mat-button-toggle>
            }
          </mat-button-toggle-group>
          <div class="due">
            <mat-form-field>
              <mat-label>Nome</mat-label>
              <input
                matInput
                name="firstName"
                [(ngModel)]="d.firstName"
                required
                maxlength="100"
                data-testid="worker-first-name"
              />
            </mat-form-field>
            <mat-form-field>
              <mat-label>Cognome</mat-label>
              <input
                matInput
                name="lastName"
                [(ngModel)]="d.lastName"
                required
                maxlength="100"
                data-testid="worker-last-name"
              />
            </mat-form-field>
          </div>
          @if (d.kind !== 'company') {
            <mat-form-field>
              <mat-label>Ditta</mat-label>
              <input
                matInput
                name="companyName"
                [(ngModel)]="d.companyName"
                required
                maxlength="200"
              />
              <mat-hint>La ditta del subappaltatore o del cottimista</mat-hint>
            </mat-form-field>
          }
          <div class="due">
            <mat-form-field>
              <mat-label>Qualifica</mat-label>
              <input
                matInput
                name="qualification"
                [(ngModel)]="d.qualification"
                maxlength="100"
                placeholder="Es. carpentiere, 3° livello…"
              />
            </mat-form-field>
            <mat-form-field>
              <mat-label>Costo orario</mat-label>
              <input
                matInput
                type="number"
                name="hourlyCost"
                [(ngModel)]="d.hourlyCost"
                min="0"
                max="9999.99"
                step="0.01"
                required
              />
              <span matTextSuffix>€/h</span>
            </mat-form-field>
          </div>
          <div class="due">
            <mat-form-field>
              <mat-label>Telefono</mat-label>
              <input
                matInput
                type="tel"
                name="phone"
                autocomplete="off"
                [(ngModel)]="d.phone"
                maxlength="40"
              />
            </mat-form-field>
            <mat-form-field>
              <mat-label>Email</mat-label>
              <input
                matInput
                type="email"
                name="email"
                autocomplete="off"
                spellcheck="false"
                [(ngModel)]="d.email"
                maxlength="200"
                email
              />
            </mat-form-field>
          </div>
          <mat-slide-toggle name="active" [(ngModel)]="d.active"
            >Attiva (lavora ancora con noi)</mat-slide-toggle
          >
          @if (inSquadra()) {
            <div class="nota-squadra" role="note">
              <mat-icon aria-hidden="true">groups</mat-icon>
              <p>
                {{
                  squadName()
                    ? 'In squadra «' + squadName() + '»'
                    : 'In una squadra di un altro cantiere'
                }}: il cantiere è
                <strong>{{
                  etichetta(dati().cantieri, d.siteId) || 'quello della squadra'
                }}</strong>{{ periodoSquadra() }}. Per cambiarlo sposta la persona dalla pagina
                Gestione squadre.
              </p>
              <a mat-button routerLink="/maestranze/squadre" (click)="!pannello() && chiudi.emit()"
                >Apri Gestione squadre</a
              >
            </div>
          } @else {
            <mat-form-field>
              <mat-label>Cantiere su cui è impegnata</mat-label>
              <mat-select
                name="siteId"
                [ngModel]="d.siteId"
                (ngModelChange)="cambiaCantiere($event)"
                [disabled]="!d.active"
              >
                <mat-option [value]="null">Nessuno (disponibile)</mat-option>
                @for (c of cantieriScelta(); track c.id) {
                  <mat-option [value]="c.id">{{ c.etichetta }}</mat-option>
                }
              </mat-select>
              <mat-hint>{{
                cantiereSalvato()
                  ? d.teamLeader
                    ? 'Per un altro cantiere prima va rilasciata: rilasciando il caposquadra la squadra si scioglie'
                    : 'Per un altro cantiere prima va rilasciata (Nessuno) e salvata'
                  : d.kind === 'company'
                    ? 'Senza squadra il cantiere si indica qui; in squadra vale quello della squadra'
                    : 'Una persona sta su un solo cantiere alla volta'
              }}</mat-hint>
            </mat-form-field>
            @if (d.active && d.siteId) {
              <div class="due">
                <app-campo-data
                  etichetta="In cantiere dal"
                  [valore]="d.siteFrom ?? ''"
                  (valoreChange)="d.siteFrom = $event || null"
                />
                <app-campo-data
                  etichetta="Fino al"
                  [valore]="d.siteUntil ?? ''"
                  (valoreChange)="d.siteUntil = $event || null"
                />
              </div>
            }
          }
          <mat-checkbox name="teamLeader" [(ngModel)]="d.teamLeader">È caposquadra</mat-checkbox>
          @if (dati().utenti.length > 0) {
            <mat-form-field>
              <mat-label>Utente collegato</mat-label>
              <mat-select name="userId" [(ngModel)]="d.userId">
                <mat-option [value]="null">Nessuno</mat-option>
                @for (u of dati().utenti; track u.id) {
                  <mat-option [value]="u.id">{{ u.etichetta }}</mat-option>
                }
              </mat-select>
              <mat-hint>Serve per segnare le ore in «Gestione squadre»</mat-hint>
            </mat-form-field>
          }
          <mat-form-field>
            <mat-label>Note</mat-label>
            <textarea
              matInput
              name="notes"
              [(ngModel)]="d.notes"
              maxlength="2000"
              rows="2"
            ></textarea>
          </mat-form-field>
        </form>
      }
    </div>
    <footer class="azioni">
      @if (modifica()) {
        @if (p) {
          <button mat-button class="elimina" (click)="elimina()">
            <mat-icon>delete</mat-icon>Elimina
          </button>
        }
        <span class="spacer"></span>
        <button mat-button (click)="annulla()">Annulla</button>
        <button
          mat-flat-button
          type="submit"
          form="modulo-persona"
          [disabled]="!valido()"
          data-testid="worker-save"
        >
          Salva
        </button>
      } @else {
        <span class="spacer"></span>
        @if (!pannello()) {
          <button mat-button (click)="chiudi.emit()">Chiudi</button>
        }
        @if (dati().puoModificare) {
          <button mat-flat-button (click)="apriModifica()" data-testid="worker-edit">
            <mat-icon>edit</mat-icon>Modifica
          </button>
        }
      }
    </footer>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      min-height: 0;
      max-height: inherit;
    }
    :host(.pannello) {
      height: 100%;
    }
    .testata {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      padding: 20px 24px 12px;
    }
    :host(.pannello) .testata {
      padding: 16px 12px 12px 24px;
    }
    .titolo {
      flex: 1;
      min-width: 0;
      margin: 0;
      font: var(--mat-sys-headline-small);
      overflow-wrap: anywhere;
    }
    .titolo:focus {
      outline: none;
    }
    .titolo:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 4px;
      border-radius: var(--mat-sys-corner-extra-small);
    }
    .sottotitolo {
      display: block;
      font: var(--mat-sys-body-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .corpo {
      flex: 1;
      min-height: 0;
      overflow: auto;
      overscroll-behavior: contain;
      padding: 4px 24px 16px;
    }
    .azioni {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
      padding: 12px 24px;
      border-top: 1px solid var(--mat-sys-outline-variant);
    }
    .avvisi {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-bottom: 16px;
    }
    .chip {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 10px 2px 6px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-tertiary);
      color: var(--mat-sys-on-tertiary);
      font: var(--mat-sys-label-medium);
    }
    .chip.errore {
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
    .chip.spento {
      background: var(--mat-sys-surface-container-highest);
      color: var(--mat-sys-on-surface-variant);
    }
    .chip mat-icon {
      font-size: 16px;
      width: 16px;
      height: 16px;
    }
    .lettura {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: 10px 24px;
      margin: 0;
    }
    .lettura dt {
      font: var(--mat-sys-label-large);
      color: var(--mat-sys-on-surface-variant);
    }
    .lettura dd {
      margin: 0;
      font: var(--mat-sys-body-large);
      min-width: 0;
    }
    .libero {
      color: var(--mat-sys-primary);
      font-weight: 500;
    }
    .spezza {
      overflow-wrap: anywhere;
    }
    .note {
      white-space: pre-line;
    }
    .num {
      font-variant-numeric: tabular-nums;
    }
    .sotto {
      display: block;
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-small);
    }
    .nota-squadra {
      display: grid;
      grid-template-columns: auto 1fr;
      gap: 4px 12px;
      align-items: start;
      margin-bottom: 16px;
      padding: 12px 16px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .nota-squadra p {
      margin: 0;
      font: var(--mat-sys-body-medium);
    }
    .nota-squadra a {
      grid-column: 2;
      justify-self: start;
    }
    .modulo {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding-top: 4px;
    }
    .tipo {
      width: fit-content;
      margin-bottom: 16px;
    }
    .due {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
      margin-top: 12px;
    }
    mat-slide-toggle,
    mat-checkbox {
      margin: 4px 0 16px;
    }
    .spacer {
      flex: 1;
    }
    .elimina {
      color: var(--mat-sys-error);
    }
    @media (max-width: 600px) {
      .due {
        grid-template-columns: 1fr;
        gap: 0;
      }
      .lettura {
        grid-template-columns: 1fr;
        gap: 2px;
      }
      .lettura dd {
        margin-bottom: 10px;
      }
    }
  `,
})
export class PersonaScheda implements OnInit {
  readonly dati = input.required<DatiSchedaPersona>();
  /** Nel pannello laterale: pulsante di chiusura in testata, «Annulla» torna alla lettura invece di chiudere. */
  readonly pannello = input(false, { transform: booleanAttribute });
  readonly esito = output<EsitoSchedaPersona>();
  readonly chiudi = output<void>();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  protected readonly euro = euro;
  protected readonly tipi = ETICHETTE_TIPO;
  protected readonly chiaviTipo = Object.keys(ETICHETTE_TIPO) as TipoPersona[];

  protected p: Persona | undefined;
  protected d!: DatiPersona;
  protected readonly modifica = signal(false);

  ngOnInit(): void {
    this.inizializza();
  }

  /** Vero con il modulo aperto su una persona esistente: chiudere o cambiare riga perderebbe le modifiche. */
  inModifica(): boolean {
    return this.modifica() && !!this.p;
  }

  private inizializza(): void {
    this.p = this.dati().persona;
    this.d = this.p ? datiDi(this.p) : { ...VUOTA };
    this.modifica.set(!this.p);
  }

  protected apriModifica(): void {
    this.modifica.set(true);
    afterNextRender(
      () => this.host.nativeElement.querySelector<HTMLElement>('.modulo input')?.focus(),
      { injector: this.injector },
    );
  }

  /** «Annulla» nel modulo: nella finestra chiude; nel pannello scarta le modifiche e torna alla lettura. */
  protected annulla(): void {
    if (this.pannello() && this.p) {
      this.inizializza();
      afterNextRender(
        () => this.host.nativeElement.querySelector<HTMLElement>('.titolo')?.focus(),
        { injector: this.injector },
      );
      return;
    }
    this.chiudi.emit();
  }

  /** Esc nel pannello: durante la modifica annulla il modulo, senza chiudere il dettaglio. */
  protected esc(e: Event): void {
    if (!this.pannello() || !this.modifica() || !this.p) return;
    e.stopPropagation();
    this.annulla();
  }

  protected titolo(): string {
    return this.p ? nomeCompleto(this.p) : 'Aggiungi persona';
  }

  protected scaduto(): boolean {
    return !!this.p && statoImpegno(this.p, oggiIso()) === 'scaduto';
  }

  /** Il nome della squadra in cui sta oggi, se ci sta. */
  protected squadName(): string | null {
    return this.p?.squadName ?? null;
  }

  /**
   * Nella squadra di un caposquadra, anche se il nome non è visibile (squadra di un cantiere fuori dall'ambito). Il
   * caposquadra no: il suo cantiere si cambia da qui e la squadra lo segue (ADR 0066).
   */
  protected inSquadra(): boolean {
    const p = this.p;
    return !!p?.squadId && p.squadId !== p.id;
  }

  protected testoSquadra(): string {
    return testoSquadra({
      kind: this.d.kind,
      teamLeader: this.d.teamLeader,
      squadId: this.p?.squadId ?? null,
      squadName: this.squadName(),
    });
  }

  /** « dal 01/12/2026 al 31/12/2026» del periodo in squadra, se la squadra lo indica. */
  protected periodoSquadra(): string {
    const d = this.d;
    return d.siteFrom
      ? ` dal ${dataItaliana(d.siteFrom)}${d.siteUntil ? ` al ${dataItaliana(d.siteUntil)}` : ''}`
      : '';
  }

  /** Il cantiere su cui la persona è impegnata ora (salvato), se c'è. */
  protected cantiereSalvato(): string | null {
    return this.p?.active ? this.p.siteId : null;
  }

  /**
   * Cantieri tra cui scegliere: chi è già impegnato vede solo il suo, perché un altro cantiere richiede prima il
   * rilascio (voce 1.12w); gli altri tutti.
   */
  protected cantieriScelta(): Opzione[] {
    const salvato = this.cantiereSalvato();
    const cantieri = this.dati().cantieri;
    return salvato ? cantieri.filter((c) => c.id === salvato) : cantieri;
  }

  protected etichetta(opzioni: Opzione[], id: string | null): string {
    return opzioni.find((o) => o.id === id)?.etichetta ?? '';
  }

  protected valido(): boolean {
    const d = this.d;
    return (
      !!d.firstName.trim() &&
      !!d.lastName.trim() &&
      d.hourlyCost !== null &&
      d.hourlyCost >= 0 &&
      (d.kind === 'company' || !!d.companyName?.trim())
    );
  }

  protected impegno(): string {
    return testoImpegno(
      { ...this.d, id: '', version: 0, squadId: null, squadName: null },
      oggiIso(),
    );
  }

  /** Cambiando cantiere «Dal» è oggi e «Fino al» la fine prevista del cantiere (modificabili). */
  protected cambiaCantiere(siteId: string | null): void {
    this.d.siteId = siteId;
    this.d.siteFrom = siteId ? oggiIso() : null;
    this.d.siteUntil = siteId
      ? (this.dati().cantieri.find((c) => c.id === siteId)?.fine ?? null)
      : null;
  }

  protected salva(): void {
    if (!this.valido()) return;
    const d = this.d;
    this.esito.emit({
      azione: 'salva',
      dati: {
        ...d,
        companyName: d.kind === 'company' ? null : d.companyName,
        siteId: d.active ? d.siteId : null,
        siteFrom: d.active && d.siteId ? d.siteFrom : null,
        siteUntil: d.active && d.siteId ? d.siteUntil : null,
        teamLeaderId: d.teamLeader ? null : d.teamLeaderId,
        hourlyCost: Number(d.hourlyCost),
      },
    });
  }

  protected elimina(): void {
    this.esito.emit({ azione: 'elimina' });
  }
}
