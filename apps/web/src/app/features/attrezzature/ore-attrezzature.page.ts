import { Component, OnInit, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { RouterLink } from '@angular/router';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { Cantiere, CantieriService } from '../cantieri/cantieri.service';
import {
  Attrezzatura,
  OraMacchina,
  mezziConOre,
  oggiIso,
  settimanaDi,
  totaleOre,
} from './attrezzature.model';
import { AttrezzatureService } from './attrezzature.service';
import { oreValide } from './mezzi-giorno.component';
import { OreMacchineService } from './ore-macchine.service';

const GIORNO = new Intl.DateTimeFormat('it-IT', { weekday: 'short', day: 'numeric' });
const PERIODO = new Intl.DateTimeFormat('it-IT', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

function data(iso: string): Date {
  const [a, m, g] = iso.split('-').map(Number);
  return new Date(a, m - 1, g, 12);
}

function spostaGiorni(iso: string, giorni: number): string {
  const d = data(iso);
  d.setDate(d.getDate() + giorni);
  return oggiIso(d);
}

/**
 * Registro delle ore delle macchine (voce 1.16c): per cantiere e settimana, una griglia mezzi × giorni. Le ore sono
 * le stesse del rapportino del giorno (una riga per mezzo e giorno). Il costo lo calcola la Contabilità, solo per i
 * mezzi di proprietà (ore × costo orario); i noleggi restano a canone.
 */
@Component({
  selector: 'app-ore-attrezzature',
  imports: [
    FormsModule,
    RouterLink,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatSelectModule,
  ],
  template: `
    <div class="page">
      <div class="page-header">
        <h1>Ore attrezzature</h1>
        <p class="sotto">
          Le ore dei mezzi con scheda, giorno per giorno. Sono le stesse del rapportino: segnarle
          qui o lì è uguale.
        </p>
      </div>

      <div class="comandi">
        <mat-form-field subscriptSizing="dynamic" class="cantiere">
          <mat-label>Cantiere</mat-label>
          <mat-select [ngModel]="siteId()" (ngModelChange)="siteId.set($event)">
            @for (c of cantieri(); track c.id) {
              <mat-option [value]="c.id">{{ c.code ? c.code + ' · ' : '' }}{{ c.name }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
        <div class="settimana" role="group" aria-label="Settimana">
          <button
            mat-icon-button
            type="button"
            (click)="sposta(-7)"
            aria-label="Settimana precedente"
          >
            <mat-icon>chevron_left</mat-icon>
          </button>
          <span class="periodo">{{ periodo() }}</span>
          <button
            mat-icon-button
            type="button"
            (click)="sposta(7)"
            aria-label="Settimana successiva"
          >
            <mat-icon>chevron_right</mat-icon>
          </button>
          @if (!questaSettimana()) {
            <button mat-button type="button" (click)="lunedi.set(settimanaDi(oggi)[0])">
              Questa settimana
            </button>
          }
        </div>
      </div>

      @if (offline()) {
        <p class="avviso" role="status">
          <mat-icon aria-hidden="true">cloud_off</mat-icon>Sei offline: vedi le ore salvate su
          questo dispositivo. Quelle che segni partono appena torna la rete.
        </p>
      }

      @if (caricamento()) {
        <div class="scheletro" aria-busy="true" aria-label="Caricamento"></div>
      } @else if (!siteId()) {
        <div class="vuoto">
          <mat-icon aria-hidden="true">location_city</mat-icon>
          <p>Nessun cantiere aperto.</p>
        </div>
      } @else if (!righe().length) {
        <div class="vuoto">
          <mat-icon aria-hidden="true">agriculture</mat-icon>
          <p>Su questo cantiere non ci sono mezzi con scheda.</p>
          <a mat-button routerLink="/attrezzature/inventario">Vai all'inventario di cantiere</a>
        </div>
      } @else {
        <div class="griglia-contenitore">
          <table class="griglia">
            <thead>
              <tr>
                <th scope="col" class="mezzo">Mezzo</th>
                @for (g of giorni(); track g) {
                  <th scope="col" [class.oggi]="g === oggi">{{ etichettaGiorno(g) }}</th>
                }
                <th scope="col" class="totale">Totale</th>
              </tr>
            </thead>
            <tbody>
              @for (r of righe(); track r.id) {
                <tr>
                  <th scope="row" class="mezzo">
                    <span>{{ r.nome }}</span>
                    <span class="origine">{{ r.origine }}</span>
                  </th>
                  @for (g of giorni(); track g) {
                    <td [class.oggi]="g === oggi">
                      @if (puoScrivere() && (r.presente || oraDi(r.id, g))) {
                        <input
                          class="cella"
                          type="number"
                          min="0"
                          max="24"
                          step="0.5"
                          inputmode="decimal"
                          [value]="oraDi(r.id, g)?.hours ?? ''"
                          (change)="segna(r.id, g, $event)"
                          [attr.aria-label]="r.nome + ', ' + etichettaGiorno(g)"
                        />
                      } @else {
                        {{ oraDi(r.id, g)?.hours ?? '' }}
                      }
                    </td>
                  }
                  <td class="totale">{{ totaleRiga(r.id) }}</td>
                </tr>
              }
            </tbody>
            <tfoot>
              <tr>
                <th scope="row" class="mezzo">Totale</th>
                @for (g of giorni(); track g) {
                  <td [class.oggi]="g === oggi">{{ totaleGiorno(g) || '' }}</td>
                }
                <td class="totale">{{ totale() }} h</td>
              </tr>
            </tfoot>
          </table>
        </div>
        <p class="nota">
          Il costo (ore × costo orario) entra nei costi del cantiere solo per i mezzi di proprietà:
          i mezzi a noleggio si pagano a canone.
        </p>
      }
    </div>
  `,
  styles: `
    .sotto,
    .nota {
      font: var(--mat-sys-body-medium);
      color: var(--mat-sys-on-surface-variant);
      margin: 4px 0 0;
      max-width: 720px;
    }
    .comandi {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px 24px;
      margin: 16px 0;
    }
    .cantiere {
      min-width: 260px;
    }
    .settimana {
      display: flex;
      align-items: center;
      gap: 4px;
    }
    .periodo {
      font: var(--mat-sys-title-small);
      min-width: 200px;
      text-align: center;
    }
    .avviso {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 12px 16px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
      font: var(--mat-sys-body-medium);
    }
    .scheletro {
      height: 320px;
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface-container);
    }
    .vuoto {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
      padding: 48px 16px;
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-large);
    }
    .vuoto mat-icon {
      width: 40px;
      height: 40px;
      font-size: 40px;
    }
    .griglia-contenitore {
      overflow-x: auto;
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface-container-low);
    }
    .griglia {
      width: 100%;
      border-collapse: collapse;
      font: var(--mat-sys-body-medium);
      font-variant-numeric: tabular-nums;
    }
    .griglia th,
    .griglia td {
      padding: 8px;
      text-align: center;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .griglia thead th {
      font: var(--mat-sys-label-large);
      color: var(--mat-sys-on-surface-variant);
      text-transform: capitalize;
    }
    .griglia .mezzo {
      text-align: left;
      min-width: 180px;
    }
    .griglia tbody .mezzo {
      display: flex;
      flex-direction: column;
      font: var(--mat-sys-body-large);
    }
    .origine {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .griglia .oggi {
      background: var(--mat-sys-surface-container-high);
    }
    .griglia .totale,
    .griglia tfoot {
      font: var(--mat-sys-title-small);
    }
    .cella {
      width: 56px;
      padding: 6px;
      text-align: center;
      font: inherit;
      color: var(--mat-sys-on-surface);
      background: var(--mat-sys-surface);
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-small);
    }
    .cella:focus {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: -1px;
    }
  `,
})
export class OreAttrezzaturePage implements OnInit {
  private readonly cantieriService = inject(CantieriService);
  private readonly attrezzature = inject(AttrezzatureService);
  private readonly service = inject(OreMacchineService);
  private readonly profilo = inject(ProfiloService);
  private readonly snack = inject(MatSnackBar);

  protected readonly oggi = oggiIso();
  protected readonly settimanaDi = settimanaDi;
  protected readonly cantieri = signal<Cantiere[]>([]);
  protected readonly siteId = signal<string | null>(null);
  protected readonly lunedi = signal(settimanaDi(oggiIso())[0]);
  protected readonly mezzi = signal<Attrezzatura[]>([]);
  protected readonly ore = signal<OraMacchina[]>([]);
  protected readonly offline = signal(false);
  protected readonly caricamento = signal(true);

  protected readonly puoScrivere = computed(() => {
    const p = this.profilo.permissions();
    return p.has('attrezzature-ore:edit') || p.has('rapportini-giorno:edit');
  });
  protected readonly giorni = computed(() => settimanaDi(this.lunedi()));
  protected readonly questaSettimana = computed(() => this.giorni().includes(this.oggi));
  protected readonly periodo = computed(() => {
    const g = this.giorni();
    return `${PERIODO.format(data(g[0])).replace(/ \d{4}$/, '')} – ${PERIODO.format(data(g[6]))}`;
  });
  /** Mezzi del cantiere, più quelli con ore in settimana anche se non ci sono più (es. resi). */
  protected readonly righe = computed(() => {
    const siteId = this.siteId();
    if (!siteId) {
      return [];
    }
    const presenti = mezziConOre(this.mezzi(), siteId);
    const conOre = new Set(this.ore().map((o) => o.equipmentId));
    const ids = new Set(presenti.map((m) => m.id));
    const altri = this.mezzi().filter((m) => conOre.has(m.id) && !ids.has(m.id));
    return [...presenti, ...altri]
      .sort((a, b) => a.name.localeCompare(b.name, 'it'))
      .map((m) => ({
        id: m.id,
        /** Ancora sul cantiere: si possono segnare ore nuove; altrimenti solo correggere quelle già segnate. */
        presente: ids.has(m.id),
        nome: m.serial ? `${m.name} (${m.serial})` : m.name,
        origine:
          m.origin === 'owned'
            ? 'Di proprietà'
            : m.origin === 'rented'
              ? 'A noleggio'
              : 'Acquistato',
      }));
  });
  private readonly indice = computed(
    () => new Map(this.ore().map((o) => [`${o.equipmentId}|${o.workDate}`, o])),
  );
  protected readonly totale = computed(() => totaleOre(this.ore()));

  constructor() {
    effect(() => {
      const siteId = this.siteId();
      const lunedi = this.lunedi();
      if (siteId) {
        untracked(() => void this.carica(siteId, lunedi));
      }
    });
  }

  async ngOnInit(): Promise<void> {
    await this.profilo.load();
    const [cantieri, mezzi] = await Promise.all([
      this.cantieriService.load(),
      this.attrezzature
        .load()
        .then((r) => r.attrezzature)
        .catch(() => [] as Attrezzatura[]),
    ]);
    this.mezzi.set(mezzi);
    const aperti = cantieri.filter((c) => c.status !== 'closed');
    this.cantieri.set(aperti);
    if (aperti.length) {
      this.siteId.set(aperti[0].id);
    } else {
      this.caricamento.set(false);
    }
  }

  protected etichettaGiorno(iso: string): string {
    return GIORNO.format(data(iso));
  }

  protected oraDi(equipmentId: string, giorno: string): OraMacchina | undefined {
    return this.indice().get(`${equipmentId}|${giorno}`);
  }

  protected totaleRiga(equipmentId: string): string {
    const t = totaleOre(this.ore().filter((o) => o.equipmentId === equipmentId));
    return t ? `${t} h` : '';
  }

  protected totaleGiorno(giorno: string): number {
    return totaleOre(this.ore().filter((o) => o.workDate === giorno));
  }

  protected sposta(giorni: number): void {
    this.lunedi.update((l) => spostaGiorni(l, giorni));
  }

  /** Cella cambiata: ore valide → segna; vuota o zero → toglie le ore di quel giorno. */
  protected async segna(equipmentId: string, giorno: string, evento: Event): Promise<void> {
    const campo = evento.target as HTMLInputElement;
    const siteId = this.siteId();
    const prima = this.oraDi(equipmentId, giorno);
    if (!siteId) {
      return;
    }
    const testo = campo.value.trim();
    if (testo === '' || Number(testo) === 0) {
      if (prima) {
        await this.service.cancella(prima);
        this.ore.update((l) => l.filter((o) => o.id !== prima.id));
      }
      campo.value = '';
      return;
    }
    const ore = oreValide(testo);
    if (!ore) {
      campo.value = prima ? String(prima.hours) : '';
      this.snack.open('Le ore vanno da 0,25 a 24', undefined, { duration: 3000 });
      return;
    }
    if (prima?.hours === ore && prima.siteId === siteId) {
      return;
    }
    const riga = await this.service.segna(this.ore(), {
      equipmentId,
      siteId,
      workDate: giorno,
      hours: ore,
      source: 'register',
      notes: prima?.notes ?? null,
    });
    campo.value = String(ore);
    this.ore.update((l) => [...l.filter((o) => o.id !== riga.id), riga]);
    await this.service.invia();
    void this.carica(siteId, this.lunedi());
  }

  private async carica(siteId: string, lunedi: string): Promise<void> {
    this.caricamento.set(true);
    try {
      const { ore, offline } = await this.service.load(siteId, lunedi, spostaGiorni(lunedi, 6));
      if (this.siteId() === siteId && this.lunedi() === lunedi) {
        this.ore.set(ore);
        this.offline.set(offline);
      }
    } finally {
      this.caricamento.set(false);
    }
  }
}
