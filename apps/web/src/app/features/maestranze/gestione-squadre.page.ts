import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  MatAutocompleteModule,
  MatAutocompleteSelectedEvent,
} from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatMenuModule } from '@angular/material/menu';
import { MatSnackBar } from '@angular/material/snack-bar';
import { CantiereCorrenteService } from '../../core/cantiere-corrente/cantiere-corrente.service';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { openConfirm } from '../../shared/dialogo-conferma';
import { ETICHETTE_TIPO, Persona, PersonaleService, nomeCompleto } from './personale.service';
import {
  SquadraDiCapo,
  assegnabile,
  corrisponde,
  nomeSquadra,
  personeSenzaSquadra,
  squadreDelCantiere,
} from './squadre.model';
import { SquadreService } from './squadre.service';

/** Quanti suggerimenti mostra l'autocompletamento. */
const SUGGERIMENTI = 8;

/**
 * Gestione squadre (voce 1.12q, ADR 0066). Sul cantiere scelto nell'intestazione: in alto le squadre, cioè i
 * caposquadra con le persone assegnate a loro; in basso le persone del cantiere e quelle disponibili che non sono in
 * una squadra, con ricerca. Chi ha `maestranze-elenco:edit` (il capocantiere) nomina e revoca i caposquadra e sposta
 * le persone; gli altri vedono la pagina in sola lettura. Le regole le applica il server.
 */
@Component({
  selector: 'app-gestione-squadre',
  imports: [
    FormsModule,
    MatAutocompleteModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatMenuModule,
  ],
  template: `
    <div class="page">
      <div class="page-header">
        <h1>Gestione squadre</h1>
        @if (cantiere()) {
          <span class="subtitle">
            {{ squadre().length }} {{ squadre().length === 1 ? 'squadra' : 'squadre' }}
          </span>
        }
      </div>

      @if (!cantiere()) {
        <p class="vuoto">Scegli un cantiere in alto per vederne le squadre.</p>
      } @else if (caricamento()) {
        <div class="squadre" aria-busy="true">
          <div class="scheletro"></div>
          <div class="scheletro"></div>
        </div>
      } @else {
        <section aria-labelledby="t-squadre">
          <h2 id="t-squadre">Squadre</h2>
          @if (squadre().length === 0) {
            <p class="vuoto">
              Nessun caposquadra su questo cantiere.
              @if (puoModificare()) {
                Nominane uno dall'elenco qui sotto.
              }
            </p>
          }
          <div class="squadre">
            @for (s of squadre(); track s.capo.id) {
              <article class="squadra" [attr.aria-label]="nome(s.capo)" data-testid="squad">
                <header>
                  <span class="avatar capo" aria-hidden="true">{{ iniziali(s.capo) }}</span>
                  <div class="testo">
                    <h3>{{ nome(s.capo) }}</h3>
                    <span class="dettaglio">
                      {{ s.capo.qualification || 'Caposquadra' }}, {{ s.membri.length }}
                      {{ s.membri.length === 1 ? 'persona' : 'persone' }}
                    </span>
                  </div>
                  @if (puoModificare()) {
                    <button mat-button (click)="revoca(s)" data-testid="revoke">
                      Revoca caposquadra
                    </button>
                  }
                </header>
                <ul class="membri">
                  @for (m of s.membri; track m.id) {
                    <li [class.appena]="appena() === m.id">
                      <span class="avatar" aria-hidden="true">{{ iniziali(m) }}</span>
                      <span class="testo">
                        <span class="nome">{{ nomeCompleto(m) }}</span>
                        @if (m.qualification) {
                          <span class="dettaglio">{{ m.qualification }}</span>
                        }
                      </span>
                      @if (puoModificare()) {
                        <button
                          mat-icon-button
                          (click)="togli(m)"
                          [attr.aria-label]="'Togli ' + nomeCompleto(m) + ' dalla squadra'"
                        >
                          <mat-icon>close</mat-icon>
                        </button>
                      }
                    </li>
                  } @empty {
                    <li class="nessuno">Nessuna persona in squadra.</li>
                  }
                </ul>
                @if (puoModificare()) {
                  <mat-form-field class="aggiungi" subscriptSizing="dynamic">
                    <mat-label>Aggiungi persona</mat-label>
                    <mat-icon matPrefix>person_add</mat-icon>
                    <input
                      #campo
                      matInput
                      [matAutocomplete]="acSquadra"
                      (input)="scrivi(s.capo.id, campo.value)"
                      data-testid="add-member"
                    />
                    <mat-autocomplete
                      #acSquadra="matAutocomplete"
                      (optionSelected)="
                        aggiungi($event, s.capo); campo.value = ''; scrivi(s.capo.id, '')
                      "
                    >
                      @for (p of candidati(s.capo.id); track p.id) {
                        <mat-option [value]="p.id">
                          {{ nomeCompleto(p) }}
                          @if (p.qualification) {
                            <span class="opzione-dettaglio">{{ p.qualification }}</span>
                          }
                        </mat-option>
                      } @empty {
                        <mat-option disabled>Nessuna persona libera</mat-option>
                      }
                    </mat-autocomplete>
                  </mat-form-field>
                }
              </article>
            }
          </div>
        </section>

        <section aria-labelledby="t-libere">
          <h2 id="t-libere">Persone senza squadra</h2>
          <p class="aiuto">
            Le persone di questo cantiere e quelle disponibili che non sono in una squadra.
          </p>
          <mat-form-field class="ricerca" subscriptSizing="dynamic">
            <mat-label>Cerca per nome, qualifica o ditta</mat-label>
            <mat-icon matPrefix>search</mat-icon>
            <input
              matInput
              [ngModel]="ricerca()"
              (ngModelChange)="ricerca.set($event)"
              [matAutocomplete]="acRicerca"
              data-testid="search"
            />
            @if (ricerca()) {
              <button
                matSuffix
                mat-icon-button
                aria-label="Cancella la ricerca"
                (click)="ricerca.set('')"
              >
                <mat-icon>close</mat-icon>
              </button>
            }
            <mat-autocomplete #acRicerca="matAutocomplete">
              @for (p of suggerimenti(); track p.id) {
                <mat-option [value]="nomeCompleto(p)">
                  {{ nomeCompleto(p) }}
                  <span class="opzione-dettaglio">{{ p.qualification || tipo(p) }}</span>
                </mat-option>
              }
            </mat-autocomplete>
          </mat-form-field>

          <div class="elenco" role="list">
            @for (p of visibili(); track p.id) {
              <div
                class="riga"
                role="listitem"
                [class.appena]="appena() === p.id"
                data-testid="free-person"
              >
                <span class="avatar" aria-hidden="true">{{ iniziali(p) }}</span>
                <span class="testo">
                  <span class="nome">{{ nomeCompleto(p) }}</span>
                  <span class="dettaglio">{{ p.qualification || '—' }}</span>
                </span>
                <span class="etichette">
                  <span class="etichetta">{{
                    p.kind === 'company' ? 'Ditta' : p.companyName || tipo(p)
                  }}</span>
                  @if (!p.siteId) {
                    <span class="etichetta disponibile">Disponibile</span>
                  }
                </span>
                <span class="azioni">
                  @if (puoModificare()) {
                    @if (!assegnabile(p)) {
                      <span class="nota">Solo il personale della ditta entra in una squadra</span>
                    } @else {
                      @if (squadre().length > 0) {
                        <button mat-stroked-button [matMenuTriggerFor]="menuSquadre">
                          <mat-icon>group_add</mat-icon>Aggiungi a squadra
                        </button>
                        <mat-menu #menuSquadre="matMenu">
                          @for (s of squadre(); track s.capo.id) {
                            <button mat-menu-item (click)="assegna(p, s.capo)">
                              {{ nome(s.capo) }}
                            </button>
                          }
                        </mat-menu>
                      }
                      <button mat-button (click)="nomina(p)" data-testid="appoint">
                        Nomina caposquadra
                      </button>
                    }
                  }
                </span>
              </div>
            } @empty {
              <p class="vuoto">
                {{
                  ricerca()
                    ? 'Nessuna persona corrisponde alla ricerca.'
                    : 'Tutte le persone del cantiere sono in una squadra.'
                }}
              </p>
            }
          </div>
        </section>
      }
    </div>
  `,
  styles: `
    section {
      margin-bottom: 32px;
    }
    h2 {
      margin: 0 0 12px;
      font: var(--mat-sys-title-medium);
    }
    h3 {
      margin: 0;
      font: var(--mat-sys-title-small);
      color: var(--mat-sys-on-primary-container);
    }
    .aiuto,
    .vuoto,
    .nessuno,
    .nota {
      color: var(--mat-sys-on-surface-variant);
    }
    .aiuto {
      margin: -4px 0 12px;
      font: var(--mat-sys-body-medium);
    }
    .vuoto {
      font: var(--mat-sys-body-medium);
    }
    .nota {
      font: var(--mat-sys-body-small);
    }
    .squadre {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
      gap: 16px;
    }
    .scheletro {
      height: 180px;
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface-container-high);
    }
    .squadra {
      display: flex;
      flex-direction: column;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface-container-low);
      overflow: hidden;
    }
    .squadra header {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 12px 8px 12px 16px;
      background: var(--mat-sys-primary-container);
    }
    .squadra header .dettaglio {
      color: var(--mat-sys-on-primary-container);
    }
    .squadra header button {
      margin-left: auto;
      white-space: nowrap;
    }
    .testo {
      display: flex;
      flex-direction: column;
      min-width: 0;
      flex: 1;
    }
    .nome {
      font: var(--mat-sys-body-large);
    }
    .dettaglio {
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
      width: 40px;
      height: 40px;
      background: var(--mat-sys-tertiary);
      color: var(--mat-sys-on-tertiary);
    }
    .membri {
      list-style: none;
      margin: 0;
      padding: 4px 8px 4px 16px;
      flex: 1;
    }
    .membri li {
      display: flex;
      align-items: center;
      gap: 12px;
      min-height: 52px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .membri li:last-child {
      border-bottom: none;
    }
    .membri li.nessuno {
      font: var(--mat-sys-body-medium);
    }
    .aggiungi {
      margin: 4px 16px 16px;
    }
    .opzione-dettaglio {
      margin-left: 8px;
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-small);
    }
    .ricerca {
      width: min(100%, 480px);
      margin-bottom: 12px;
    }
    .elenco {
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-medium);
      overflow: hidden;
    }
    .elenco .vuoto {
      margin: 0;
      padding: 16px;
    }
    .riga {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 8px 12px 8px 16px;
      border-top: 1px solid var(--mat-sys-outline-variant);
    }
    .riga:first-child {
      border-top: none;
    }
    .etichette {
      display: flex;
      gap: 6px;
      flex-wrap: wrap;
    }
    .etichetta {
      padding: 2px 10px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-surface-container-highest);
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-label-small);
    }
    .etichetta.disponibile {
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .azioni {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-left: auto;
      justify-content: flex-end;
      min-width: 200px;
    }
    /* Chi ha appena cambiato posto si fa notare un momento: dice dove è finito. */
    .appena {
      animation: appena 1.2s ease-out;
    }
    @keyframes appena {
      from {
        background: var(--mat-sys-tertiary-container);
      }
      to {
        background: transparent;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .appena {
        animation: none;
      }
    }
    @media (max-width: 720px) {
      .riga {
        flex-wrap: wrap;
      }
      .azioni {
        min-width: 0;
        width: 100%;
        justify-content: flex-start;
      }
    }
  `,
})
export class GestioneSquadrePage implements OnInit {
  private readonly corrente = inject(CantiereCorrenteService);
  private readonly service = inject(SquadreService);
  private readonly personale = inject(PersonaleService);
  private readonly profile = inject(ProfiloService);
  private readonly dialog = inject(MatDialog);
  private readonly snack = inject(MatSnackBar);

  readonly nomeCompleto = nomeCompleto;
  readonly nome = nomeSquadra;
  readonly assegnabile = assegnabile;

  readonly caricamento = signal(true);
  readonly persone = signal<Persona[]>([]);
  readonly ricerca = signal('');
  /** Testo dei campi «Aggiungi persona», per caposquadra. */
  private readonly testi = signal<Record<string, string>>({});
  /** L'ultima persona spostata: la si evidenzia dove è finita. */
  readonly appena = signal<string | null>(null);

  /** Il cantiere scelto nell'intestazione (ADR 0064). */
  readonly cantiere = computed(() => this.corrente.id() ?? '');
  readonly squadre = computed(() => squadreDelCantiere(this.persone(), this.cantiere()));
  readonly libere = computed(() => personeSenzaSquadra(this.persone(), this.cantiere()));
  readonly visibili = computed(() => this.libere().filter((p) => corrisponde(p, this.ricerca())));
  readonly suggerimenti = computed(() =>
    this.ricerca().trim() ? this.visibili().slice(0, SUGGERIMENTI) : [],
  );

  puoModificare(): boolean {
    return this.profile.hasPermission('maestranze-elenco:edit');
  }

  async ngOnInit(): Promise<void> {
    try {
      await this.ricarica();
    } finally {
      this.caricamento.set(false);
    }
  }

  private async ricarica(): Promise<void> {
    this.persone.set(await this.personale.load());
  }

  iniziali(p: Persona): string {
    return `${p.firstName.charAt(0)}${p.lastName.charAt(0)}`.toUpperCase();
  }

  tipo(p: Persona): string {
    return ETICHETTE_TIPO[p.kind];
  }

  scrivi(capoId: string, testo: string): void {
    this.testi.update((t) => ({ ...t, [capoId]: testo }));
  }

  /** Le persone libere della ditta che corrispondono a ciò che si scrive nel campo della squadra. */
  candidati(capoId: string): Persona[] {
    const testo = this.testi()[capoId] ?? '';
    return this.libere()
      .filter((p) => assegnabile(p) && corrisponde(p, testo))
      .slice(0, SUGGERIMENTI);
  }

  async aggiungi(evento: MatAutocompleteSelectedEvent, capo: Persona): Promise<void> {
    const p = this.persone().find((x) => x.id === evento.option.value);
    if (p) {
      await this.assegna(p, capo);
    }
  }

  async assegna(p: Persona, capo: Persona): Promise<void> {
    await this.service.assegna(p, capo);
    await this.dopo(p.id, `${nomeCompleto(p)} è nella ${nomeSquadra(capo).toLowerCase()}`);
  }

  async togli(p: Persona): Promise<void> {
    await this.service.togli(p);
    await this.dopo(p.id, `${nomeCompleto(p)} è tornato tra le persone senza squadra`);
  }

  async nomina(p: Persona): Promise<void> {
    await this.service.nomina(p, this.cantiere());
    await this.dopo(null, `${nomeCompleto(p)} è caposquadra`);
  }

  async revoca(s: SquadraDiCapo): Promise<void> {
    if (s.membri.length > 0) {
      const ok = await openConfirm(this.dialog, {
        title: 'Revocare il caposquadra?',
        message:
          `${nomeCompleto(s.capo)} non guiderà più la squadra. ` +
          `${s.membri.length === 1 ? 'La persona della squadra torna' : `Le ${s.membri.length} persone della squadra tornano`} ` +
          'tra quelle senza squadra.',
        confirm: 'Revoca caposquadra',
      });
      if (!ok) return;
    }
    await this.service.revoca(s.capo);
    await this.dopo(s.capo.id, `${nomeCompleto(s.capo)} non è più caposquadra`);
  }

  private async dopo(spostata: string | null, messaggio: string): Promise<void> {
    await this.ricarica();
    this.appena.set(spostata);
    this.snack.open(messaggio, 'OK', { duration: 3000 });
  }
}
