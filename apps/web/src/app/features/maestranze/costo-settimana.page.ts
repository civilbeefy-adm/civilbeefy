import { HttpClient } from '@angular/common/http';
import { Component, OnInit, computed, effect, inject, signal, untracked } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { firstValueFrom } from 'rxjs';
import { API_URL } from '../../core/api/api-url';
import { CantiereCorrenteService } from '../../core/cantiere-corrente/cantiere-corrente.service';
import { CantieriService } from '../cantieri/cantieri.service';
import {
  CostoSettimana,
  GiornoCosto,
  PersonaCosto,
  celleSettimana,
  csvCosto,
  etichettaFoglio,
  etichettaSettimana,
  giorniDellaSettimana,
} from './costo-settimana.model';
import { formatoOre } from './ore-comandi';
import { giornoIso, lunedi, nomePersona } from './ore.service';
import { ETICHETTE_TIPO } from './personale.service';

const EURO = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' });
const GIORNO_BREVE = new Intl.DateTimeFormat('it-IT', { weekday: 'short', day: 'numeric' });

/**
 * «Costo della settimana» (voce 1.12h): per il cantiere corrente, le ore effettive di ogni persona giorno per giorno,
 * il costo (ore × costo orario) e il contatore «uguali · diverse · senza foglio». La vede chi vede l'elenco personale
 * (Manager, Amministrativo, Proprietà e Capocantiere). Solo con la rete: i costi non si salvano sul dispositivo.
 */
@Component({
  selector: 'app-costo-settimana',
  imports: [MatButtonModule, MatIconModule, MatTooltipModule],
  template: `
    <div class="page">
      <div class="page-header">
        <h1>Costo della settimana</h1>
        <span class="subtitle">{{ cantiere()?.name ?? '' }}</span>
        <span class="spacer"></span>
        <button mat-stroked-button type="button" (click)="esporta()" [disabled]="!dati()">
          <mat-icon>download</mat-icon>Esporta in Excel
        </button>
      </div>

      @if (!cantiere() && !caricamento()) {
        <section class="vuoto">
          <mat-icon aria-hidden="true">construction</mat-icon>
          <h2>Nessun cantiere</h2>
          <p>Il costo delle ore si vede per cantiere: scegli un cantiere nell'intestazione.</p>
        </section>
      } @else {
        <div class="settimana-scelta">
          <button
            mat-icon-button
            type="button"
            (click)="sposta(-7)"
            aria-label="Settimana precedente"
          >
            <mat-icon>chevron_left</mat-icon>
          </button>
          <strong aria-live="polite">{{ etichetta() }}</strong>
          <button
            mat-icon-button
            type="button"
            (click)="sposta(7)"
            [disabled]="inizio() >= lunediOggi"
            aria-label="Settimana successiva"
          >
            <mat-icon>chevron_right</mat-icon>
          </button>
          @if (inizio() !== lunediOggi) {
            <button mat-button type="button" (click)="inizio.set(lunediOggi)">
              Questa settimana
            </button>
          }
        </div>

        @if (errore()) {
          <p class="avviso" role="alert">
            <mat-icon aria-hidden="true">cloud_off</mat-icon>{{ errore() }}
          </p>
        }

        @if (caricamento()) {
          <div class="scheletro" aria-busy="true" aria-label="Caricamento del costo"></div>
        } @else if (dati(); as d) {
          <div class="numeri">
            <div class="numero principale">
              <span class="etichetta">Costo della manodopera</span>
              <span class="valore">{{ euro(d.totals.cost) }}</span>
              @if (d.totals.withoutCost > 0) {
                <span class="nota">
                  {{ d.totals.withoutCost }}
                  {{ d.totals.withoutCost === 1 ? 'persona' : 'persone' }} senza costo orario,
                  esclus{{ d.totals.withoutCost === 1 ? 'a' : 'e' }}
                </span>
              }
            </div>
            <div class="numero">
              <span class="etichetta">Ore lavorate</span>
              <span class="valore">{{ ore(d.totals.hours) }}</span>
            </div>
            <div class="numero">
              <span class="etichetta">Cassa integrazione</span>
              <span class="valore">{{ ore(d.totals.cigHours) }} h</span>
              <span class="nota">senza costo</span>
            </div>
            <div class="numero fogli">
              <span class="etichetta">Fogli delle ore</span>
              <span class="contatore">
                <span
                  ><strong>{{ d.totals.same }}</strong> uguali</span
                >
                <span class="sep" aria-hidden="true">·</span>
                <span class="diverse"
                  ><strong>{{ d.totals.different }}</strong> diverse</span
                >
                <span class="sep" aria-hidden="true">·</span>
                <span
                  ><strong>{{ d.totals.noSheet }}</strong> senza foglio</span
                >
              </span>
            </div>
          </div>

          @if (d.people.length === 0) {
            <section class="vuoto">
              <mat-icon aria-hidden="true">schedule</mat-icon>
              <h2>Nessuna ora in questa settimana</h2>
              <p>Le ore si segnano in «Gestione squadre» e in «Subappalto e cottimo».</p>
            </section>
          } @else {
            <div class="tabella" role="table" aria-label="Ore e costo della settimana per persona">
              <div class="riga intestazione" role="row">
                <span role="columnheader">Persona</span>
                @for (g of giorni(); track g.giorno) {
                  <span role="columnheader" class="num">{{ g.etichetta }}</span>
                }
                <span role="columnheader" class="num">Ore</span>
                <span role="columnheader" class="num">€/ora</span>
                <span role="columnheader" class="num">Costo</span>
              </div>
              @for (r of righe(); track r.persona.workerId) {
                <div class="riga" role="row">
                  <span role="cell" class="persona">
                    <span class="nome">{{ nome(r.persona) }}</span>
                    <span class="sotto">{{ dettaglio(r.persona) }}</span>
                  </span>
                  @for (c of r.celle; track $index) {
                    <span
                      role="cell"
                      class="num cella"
                      [class.diverse]="c?.sheet === 'different'"
                      [class.senza-foglio]="c?.sheet === 'no_sheet'"
                      [class.confermata]="c?.confirmed"
                      [matTooltip]="c ? testoCella(c) : ''"
                      [attr.aria-label]="c ? testoCella(c) : 'nessuna ora'"
                    >
                      {{ c ? ore(c.hours) : '' }}
                      @if (c?.cigHours) {
                        <span class="cig">CI {{ ore(c!.cigHours) }}</span>
                      }
                    </span>
                  }
                  <span role="cell" class="num forte">{{ ore(r.persona.hours) }}</span>
                  <span role="cell" class="num sotto-num">
                    {{ r.persona.hourlyCost == null ? '–' : euro(r.persona.hourlyCost) }}
                  </span>
                  <span role="cell" class="num forte">
                    @if (r.persona.cost == null) {
                      <span class="manca">manca il costo orario</span>
                    } @else {
                      {{ euro(r.persona.cost) }}
                    }
                  </span>
                </div>
              }
              <div class="riga totale" role="row">
                <span role="cell">Totale</span>
                @for (g of giorni(); track g.giorno) {
                  <span role="cell" class="num">{{
                    totaliGiorno()[$index] ? ore(totaliGiorno()[$index]) : ''
                  }}</span>
                }
                <span role="cell" class="num">{{ ore(d.totals.hours) }}</span>
                <span role="cell"></span>
                <span role="cell" class="num">{{ euro(d.totals.cost) }}</span>
              </div>
            </div>
            <p class="legenda">
              Ore effettive per giorno: in grassetto le confermate, evidenziate quelle cambiate dal
              capocantiere, in corsivo quelle senza foglio della persona. CI = cassa integrazione
              (senza costo). Il costo usa il costo orario di oggi dell'elenco personale.
            </p>
          }
        }
      }
    </div>
  `,
  styles: `
    .spacer {
      flex: 1;
    }
    .settimana-scelta {
      display: flex;
      align-items: center;
      gap: 4px;
      flex-wrap: wrap;
      margin-bottom: 16px;
    }
    .settimana-scelta strong {
      font: var(--mat-sys-title-medium);
      min-width: 220px;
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
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface-container);
    }
    .numeri {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
      gap: 12px;
      margin-bottom: 16px;
    }
    .numero {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding: 16px 20px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface);
    }
    .numero.principale {
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
      border-color: transparent;
    }
    .etichetta {
      font: var(--mat-sys-label-large);
    }
    .valore {
      font: var(--mat-sys-headline-small);
      font-variant-numeric: tabular-nums;
    }
    .nota {
      font: var(--mat-sys-body-small);
    }
    .contatore {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 6px;
      font: var(--mat-sys-body-large);
    }
    .contatore strong {
      font: var(--mat-sys-title-large);
    }
    .contatore .diverse {
      padding: 0 6px;
      border-radius: var(--mat-sys-corner-small);
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
    }
    .sep {
      color: var(--mat-sys-on-surface-variant);
    }
    .tabella {
      display: flex;
      flex-direction: column;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface);
      overflow-x: auto;
    }
    .riga {
      display: grid;
      grid-template-columns: minmax(200px, 2fr) repeat(7, minmax(56px, 0.6fr)) 72px 88px 112px;
      align-items: center;
      column-gap: 8px;
      min-width: 900px;
      min-height: 52px;
      padding: 6px 16px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .intestazione {
      min-height: 44px;
      background: var(--mat-sys-surface-container-low);
      font: var(--mat-sys-label-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .totale {
      border-bottom: none;
      background: var(--mat-sys-surface-container-low);
      font: var(--mat-sys-title-small);
    }
    .num {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    .persona {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .nome {
      font: var(--mat-sys-title-small);
    }
    .sotto,
    .sotto-num,
    .cig {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .sotto {
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
    }
    .cella {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      padding: 4px 6px;
      border-radius: var(--mat-sys-corner-small);
    }
    .cella.confermata {
      font-weight: 600;
    }
    .cella.diverse {
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
    }
    .cella.diverse .cig {
      color: inherit;
    }
    .cella.senza-foglio {
      font-style: italic;
    }
    .forte {
      font: var(--mat-sys-title-small);
    }
    .manca {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-error);
    }
    .legenda {
      margin-top: 8px;
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .vuoto {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
      padding: 48px 16px;
      text-align: center;
      color: var(--mat-sys-on-surface-variant);
    }
    .vuoto mat-icon {
      width: 40px;
      height: 40px;
      font-size: 40px;
    }
  `,
})
export class CostoSettimanaPage implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = inject(API_URL);
  private readonly corrente = inject(CantiereCorrenteService);
  private readonly cantieriService = inject(CantieriService);

  protected readonly lunediOggi = lunedi(giornoIso());
  protected readonly inizio = signal(this.lunediOggi);
  protected readonly cantiere = this.corrente.cantiere;
  protected readonly dati = signal<CostoSettimana | null>(null);
  protected readonly caricamento = signal(true);
  protected readonly errore = signal<string | null>(null);
  protected readonly nome = nomePersona;
  protected readonly ore = formatoOre;

  protected readonly etichetta = computed(() => etichettaSettimana(this.inizio()));
  private readonly giorniIso = computed(() => giorniDellaSettimana(this.inizio()));
  protected readonly giorni = computed(() =>
    this.giorniIso().map((giorno) => ({
      giorno,
      etichetta: GIORNO_BREVE.format(new Date(`${giorno}T12:00:00`)),
    })),
  );
  protected readonly righe = computed(() =>
    (this.dati()?.people ?? []).map((persona) => ({
      persona,
      celle: celleSettimana(persona, this.giorniIso()),
    })),
  );
  protected readonly totaliGiorno = computed(() =>
    this.giorniIso().map((_, i) => this.righe().reduce((t, r) => t + (r.celle[i]?.hours ?? 0), 0)),
  );

  constructor() {
    effect(() => {
      const siteId = this.corrente.id();
      const inizio = this.inizio();
      untracked(() => {
        if (siteId) {
          void this.carica(siteId, inizio);
        }
      });
    });
  }

  async ngOnInit(): Promise<void> {
    const cantieri = await this.cantieriService.load().catch(() => []);
    if (cantieri.length === 0) {
      this.caricamento.set(false);
    }
  }

  protected sposta(giorni: number): void {
    const nuovo = giornoIso(this.inizio(), giorni);
    this.inizio.set(nuovo > this.lunediOggi ? this.lunediOggi : nuovo);
  }

  protected euro(n: number | null | undefined): string {
    return n == null ? '–' : EURO.format(n);
  }

  protected dettaglio(p: PersonaCosto): string {
    return [
      p.qualification,
      p.kind === 'company' ? null : `${ETICHETTE_TIPO[p.kind]} · ${p.companyName ?? ''}`,
    ]
      .filter((x) => !!x)
      .join(' · ');
  }

  protected testoCella(c: GiornoCosto): string {
    const parti = [
      `${formatoOre(c.hours)} ore`,
      etichettaFoglio(c.sheet),
      c.confirmed ? 'confermate' : 'da confermare',
    ];
    if (c.cigHours) {
      parti.push(`cassa integrazione ${formatoOre(c.cigHours)} ore`);
    }
    if (c.cost != null) {
      parti.push(EURO.format(c.cost));
    }
    return parti.join(', ');
  }

  protected esporta(): void {
    const d = this.dati();
    if (!d) {
      return;
    }
    const blob = new Blob(['\uFEFF' + csvCosto(d, this.giorniIso())], {
      type: 'text/csv;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `costo-ore-${this.cantiere()?.code ?? 'cantiere'}-settimana-${this.inizio()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  private richiesta = 0;

  private async carica(siteId: string, inizio: string): Promise<void> {
    // Una risposta arrivata tardi per un'altra settimana o un altro cantiere non deve restare a schermo.
    const questa = ++this.richiesta;
    this.caricamento.set(true);
    this.errore.set(null);
    let dati: CostoSettimana | null = null;
    let errore: string | null = null;
    try {
      const params = { siteId, from: inizio, to: giornoIso(inizio, 6) };
      dati = await firstValueFrom(
        this.http.get<CostoSettimana>(`${this.apiUrl}/work-hours/costs`, { params }),
      );
    } catch {
      errore =
        'Server non raggiungibile: il costo delle ore si vede solo con la rete (non si salva sul dispositivo).';
    }
    if (questa === this.richiesta) {
      this.dati.set(dati);
      this.errore.set(errore);
      this.caricamento.set(false);
    }
  }
}
