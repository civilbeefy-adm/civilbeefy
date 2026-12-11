import { Component, OnInit, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatExpansionModule } from '@angular/material/expansion';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatSelectModule } from '@angular/material/select';
import { RouterLink } from '@angular/router';
import { Cantiere, CantieriService } from '../cantieri/cantieri.service';
import { formatoOre } from '../maestranze/ore-comandi';
import { giornoIso, lunedi } from '../maestranze/ore.service';
import { METEO, RapportiniService, Riepilogo } from './rapportini.service';

const FORMATO_GIORNO = new Intl.DateTimeFormat('it-IT', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});
const FORMATO_SETTIMANA = new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'long' });
const FORMATO_MESE = new Intl.DateTimeFormat('it-IT', { month: 'long', year: 'numeric' });

function maiuscola(s: string): string {
  return s.charAt(0).toLocaleUpperCase('it') + s.slice(1);
}

interface Mese {
  chiave: string;
  etichetta: string;
  giorni: Riepilogo[];
  daChiudere: number;
}

/**
 * Archivio rapportini (voce 1.13a): la settimana in vista, un giorno per riga con meteo, presenti, ore e stato;
 * «Mostra lo storico» raggruppa per mese l'ultimo anno. Ogni giorno apre il rapportino.
 */
@Component({
  selector: 'app-archivio-rapportini',
  imports: [
    FormsModule,
    RouterLink,
    MatButtonModule,
    MatExpansionModule,
    MatFormFieldModule,
    MatIconModule,
    MatSelectModule,
  ],
  template: `
    <div class="page">
      <div class="page-header">
        <h1>Archivio rapportini</h1>
        <span class="subtitle">{{ cantiere()?.name }}</span>
      </div>

      @if (cantieri().length === 0 && !caricamento()) {
        <section class="vuoto">
          <mat-icon aria-hidden="true">construction</mat-icon>
          <h2>Nessun cantiere</h2>
          <p>L'archivio mostra i rapportini dei cantieri di cui sei responsabile.</p>
        </section>
      } @else {
        <div class="filtri">
          <mat-form-field subscriptSizing="dynamic" class="cantiere">
            <mat-label>Cantiere</mat-label>
            <mat-select [ngModel]="siteId()" (ngModelChange)="siteId.set($event)">
              @for (c of cantieri(); track c.id) {
                <mat-option [value]="c.id"
                  >{{ c.code ? c.code + ' · ' : '' }}{{ c.name }}</mat-option
                >
              }
            </mat-select>
          </mat-form-field>
          <div class="settimana">
            <button
              mat-icon-button
              type="button"
              (click)="sposta(-7)"
              aria-label="Settimana precedente"
            >
              <mat-icon>chevron_left</mat-icon>
            </button>
            <strong aria-live="polite">{{ etichettaSettimana() }}</strong>
            <button
              mat-icon-button
              type="button"
              (click)="sposta(7)"
              [disabled]="settimana() >= lunediOggi"
              aria-label="Settimana successiva"
            >
              <mat-icon>chevron_right</mat-icon>
            </button>
          </div>
        </div>

        @if (offline()) {
          <p class="avviso" role="status">
            <mat-icon aria-hidden="true">cloud_off</mat-icon>Server non raggiungibile: vedi l'ultimo
            archivio salvato sul dispositivo.
          </p>
        }

        @if (caricamento()) {
          <div class="scheletro" aria-busy="true" aria-label="Caricamento dell'archivio"></div>
        } @else {
          <div class="elenco" role="list" aria-label="Rapportini della settimana">
            @for (g of giorniSettimana(); track g.date) {
              <a
                class="giorno"
                role="listitem"
                [class.mancante]="g.status === 'missing'"
                [class.vuoto-giorno]="!g.people && g.status === 'missing'"
                [routerLink]="['/rapportini/giorno']"
                [queryParams]="{ site: siteId(), date: g.date }"
              >
                <span class="data">{{ data(g.date) }}</span>
                <span class="meteo">
                  @if (meteo(g); as m) {
                    <mat-icon aria-hidden="true">{{ m.icona }}</mat-icon>{{ m.etichetta }}
                  }
                </span>
                <span class="numeri">
                  @if (g.people) {
                    {{ g.people === 1 ? '1 presente' : g.people + ' presenti' }} ·
                    {{ formato(g.hours) }} h
                  } @else {
                    Nessuna ora segnata
                  }
                </span>
                <span class="stato" [class]="'stato s-' + g.status">
                  <mat-icon aria-hidden="true">{{ icone[g.status] }}</mat-icon>{{ stati[g.status] }}
                </span>
              </a>
            }
          </div>

          <div class="storico">
            @if (!storico()) {
              <button mat-stroked-button type="button" (click)="mostraStorico()">
                <mat-icon>history</mat-icon>Mostra lo storico
              </button>
            } @else {
              <div class="titolo-storico">
                <h2>Storico dell'ultimo anno</h2>
                <button mat-button type="button" (click)="storico.set(null)">
                  Nascondi lo storico
                </button>
              </div>
              <mat-accordion multi>
                @for (m of mesi(); track m.chiave) {
                  <mat-expansion-panel>
                    <mat-expansion-panel-header>
                      <mat-panel-title>{{ m.etichetta }}</mat-panel-title>
                      <mat-panel-description>
                        {{ m.giorni.length === 1 ? '1 giorno' : m.giorni.length + ' giorni' }}
                        @if (m.daChiudere) {
                          · {{ m.daChiudere }} da chiudere
                        }
                      </mat-panel-description>
                    </mat-expansion-panel-header>
                    <div class="elenco" role="list">
                      @for (g of m.giorni; track g.date) {
                        <a
                          class="giorno"
                          role="listitem"
                          [class.mancante]="g.status === 'missing'"
                          [routerLink]="['/rapportini/giorno']"
                          [queryParams]="{ site: siteId(), date: g.date }"
                        >
                          <span class="data">{{ data(g.date) }}</span>
                          <span class="meteo">
                            @if (meteo(g); as mt) {
                              <mat-icon aria-hidden="true">{{ mt.icona }}</mat-icon>{{
                                mt.etichetta
                              }}
                            }
                          </span>
                          <span class="numeri">
                            {{ g.people === 1 ? '1 presente' : g.people + ' presenti' }} ·
                            {{ formato(g.hours) }} h
                          </span>
                          <span class="stato" [class]="'stato s-' + g.status">
                            <mat-icon aria-hidden="true">{{ icone[g.status] }}</mat-icon>{{
                              stati[g.status]
                            }}
                          </span>
                        </a>
                      }
                    </div>
                  </mat-expansion-panel>
                } @empty {
                  <p class="sotto">Nessun rapportino nell'ultimo anno.</p>
                }
              </mat-accordion>
            }
          </div>
        }
      }
    </div>
  `,
  styles: `
    .filtri {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px;
      margin-bottom: 16px;
    }
    .cantiere {
      width: 300px;
    }
    .settimana {
      display: flex;
      align-items: center;
      gap: 4px;
    }
    .settimana strong {
      min-width: 200px;
      text-align: center;
    }
    .avviso {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 10px 14px;
      margin: 0 0 12px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface-container-high);
    }
    .scheletro {
      height: 320px;
      max-width: 880px;
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface-container);
    }
    .elenco {
      display: flex;
      flex-direction: column;
      max-width: 880px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface);
      overflow: hidden;
    }
    .giorno {
      display: grid;
      grid-template-columns: minmax(180px, 1.4fr) minmax(110px, 1fr) minmax(150px, 1.2fr) minmax(
          130px,
          auto
        );
      align-items: center;
      column-gap: 16px;
      min-height: 56px;
      padding: 8px 20px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
      color: inherit;
      text-decoration: none;
    }
    .giorno:last-child {
      border-bottom: 0;
    }
    .giorno:hover {
      background: var(--mat-sys-surface-container-low);
    }
    .giorno:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: -2px;
    }
    .data {
      font: var(--mat-sys-title-small);
    }
    .data::first-letter {
      text-transform: uppercase;
    }
    .meteo,
    .stato {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font: var(--mat-sys-body-medium);
    }
    .numeri {
      font: var(--mat-sys-body-medium);
      font-variant-numeric: tabular-nums;
      color: var(--mat-sys-on-surface-variant);
    }
    .vuoto-giorno .data,
    .vuoto-giorno .stato {
      color: var(--mat-sys-on-surface-variant);
    }
    .stato {
      justify-self: end;
      padding: 2px 10px;
      border-radius: var(--mat-sys-corner-full);
    }
    .s-closed {
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .s-open {
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
    }
    .mancante:not(.vuoto-giorno) .s-missing {
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
    .stato mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
    .storico {
      max-width: 880px;
      margin-top: 24px;
    }
    .titolo-storico {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 8px;
    }
    .titolo-storico h2 {
      font: var(--mat-sys-title-medium);
      margin: 0;
    }
    mat-expansion-panel .elenco {
      border: 0;
    }
    .sotto {
      color: var(--mat-sys-on-surface-variant);
    }
    .vuoto {
      text-align: center;
      padding: 40px 16px;
    }
    .vuoto mat-icon {
      font-size: 40px;
      width: 40px;
      height: 40px;
      color: var(--mat-sys-on-surface-variant);
    }
    @media (max-width: 760px) {
      .cantiere {
        width: 100%;
      }
      .giorno {
        grid-template-columns: 1fr auto;
        row-gap: 4px;
        padding: 10px 14px;
      }
      .numeri {
        grid-column: 1 / -1;
        grid-row: 3;
      }
    }
  `,
})
export class ArchivioRapportiniPage implements OnInit {
  private readonly service = inject(RapportiniService);
  private readonly cantieriService = inject(CantieriService);

  protected readonly formato = formatoOre;
  protected readonly stati: Record<string, string> = {
    closed: 'Chiuso',
    open: 'Da chiudere',
    missing: 'Da fare',
  };
  protected readonly icone: Record<string, string> = {
    closed: 'lock',
    open: 'edit_note',
    missing: 'pending_actions',
  };
  protected readonly lunediOggi = lunedi(giornoIso());

  protected readonly cantieri = signal<Cantiere[]>([]);
  protected readonly siteId = signal<string | null>(null);
  protected readonly settimana = signal(this.lunediOggi);
  protected readonly giorni = signal<Riepilogo[]>([]);
  protected readonly storico = signal<Riepilogo[] | null>(null);
  protected readonly offline = signal(false);
  protected readonly caricamento = signal(true);

  protected readonly cantiere = computed(() => this.cantieri().find((c) => c.id === this.siteId()));
  protected readonly etichettaSettimana = computed(() => {
    const inizio = this.settimana();
    const fine = giornoIso(inizio, 6);
    return `${FORMATO_SETTIMANA.format(new Date(`${inizio}T12:00:00`))} – ${FORMATO_SETTIMANA.format(new Date(`${fine}T12:00:00`))}`;
  });
  /** Tutti i giorni della settimana fino a oggi, dal più recente: anche quelli senza ore. */
  protected readonly giorniSettimana = computed(() => {
    const perGiorno = new Map(this.giorni().map((g) => [g.date, g]));
    const oggi = giornoIso();
    return Array.from({ length: 7 }, (_, i) => giornoIso(this.settimana(), 6 - i))
      .filter((d) => d <= oggi)
      .map<Riepilogo>(
        (date) =>
          perGiorno.get(date) ?? {
            date,
            reportId: null,
            status: 'missing',
            weather: null,
            people: 0,
            hours: 0,
          },
      );
  });
  protected readonly mesi = computed<Mese[]>(() => {
    const mesi = new Map<string, Mese>();
    for (const g of this.storico() ?? []) {
      const chiave = g.date.slice(0, 7);
      const m = mesi.get(chiave) ?? {
        chiave,
        etichetta: maiuscola(FORMATO_MESE.format(new Date(`${chiave}-15T12:00:00`))),
        giorni: [],
        daChiudere: 0,
      };
      m.giorni.push(g);
      m.daChiudere += g.status === 'closed' ? 0 : 1;
      mesi.set(chiave, m);
    }
    return [...mesi.values()];
  });

  constructor() {
    effect(() => {
      const siteId = this.siteId();
      const settimana = this.settimana();
      untracked(() => {
        if (siteId) {
          void this.carica(siteId, settimana);
        }
      });
    });
  }

  async ngOnInit(): Promise<void> {
    // Anche i cantieri chiusi: il loro archivio resta consultabile.
    const cantieri = await this.cantieriService.load();
    this.cantieri.set(cantieri);
    if (cantieri.length > 0) {
      this.siteId.set(cantieri[0].id);
    } else {
      this.caricamento.set(false);
    }
  }

  protected data(giorno: string): string {
    return FORMATO_GIORNO.format(new Date(`${giorno}T12:00:00`));
  }

  protected meteo(g: Riepilogo) {
    return METEO.find((m) => m.valore === g.weather);
  }

  protected sposta(giorni: number): void {
    this.settimana.update((s) => giornoIso(s, giorni));
  }

  protected async mostraStorico(): Promise<void> {
    const siteId = this.siteId();
    if (!siteId) {
      return;
    }
    const oggi = giornoIso();
    const { archivio } = await this.service.archivio(siteId, giornoIso(oggi, -365), oggi);
    this.storico.set(archivio?.days ?? []);
  }

  private async carica(siteId: string, settimana: string): Promise<void> {
    this.caricamento.set(true);
    this.storico.set(null);
    try {
      const { archivio, offline } = await this.service.archivio(
        siteId,
        settimana,
        giornoIso(settimana, 6),
      );
      if (this.siteId() === siteId && this.settimana() === settimana) {
        this.giorni.set(archivio?.days ?? []);
        this.offline.set(offline);
      }
    } finally {
      this.caricamento.set(false);
    }
  }
}
