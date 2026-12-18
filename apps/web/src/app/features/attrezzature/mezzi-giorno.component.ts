import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { RouterLink } from '@angular/router';
import { euro } from '../../shared/euro';
import { CALENDARIO_PREDEFINITO, Calendario } from '../gantt/gantt.calendario';
import { GanttService } from '../gantt/gantt.service';
import {
  Attrezzatura,
  OraMacchina,
  costoNoleggio,
  mezziConOre,
  oreConfermate,
  totaleOre,
} from './attrezzature.model';
import { AttrezzatureService } from './attrezzature.service';
import { OreMacchineService } from './ore-macchine.service';
import { DaGestireAttrezzatureService } from './da-gestire.service';

/** Ore valide per un mezzo in un giorno: da 0,25 a 24, arrotondate al quarto d'ora. */
export function oreValide(v: unknown): number | null {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(',', '.'));
  if (!Number.isFinite(n) || n <= 0 || n > 24) {
    return null;
  }
  return Math.round(n * 4) / 4 || null;
}

/**
 * Costo di un mezzo nel giorno del rapportino (voce 1.16f, decisioni 25 e 26 di Alex): di proprietà, ore × costo
 * orario; a noleggio, la quota del giorno lavorativo, uguale con 2 o 8 ore. `null` se chi guarda non vede i costi,
 * se il mezzo è acquistato o se la tariffa manca.
 */
export function costoDelGiorno(
  m: Attrezzatura | undefined,
  ore: number,
  giorno: string,
  cal: Calendario,
): { costo: number | null; spiegazione: string } {
  const nessuno = { costo: null, spiegazione: '' };
  if (!m?.costsVisible) return nessuno;
  if (m.origin === 'owned') {
    if (m.hourlyCost == null) return nessuno;
    return {
      costo: Math.round(ore * m.hourlyCost * 100) / 100,
      spiegazione: `${String(ore).replace('.', ',')} h × ${euro(m.hourlyCost)}`,
    };
  }
  if (m.origin !== 'rented' || m.rentalRate == null || !m.rentalFrom || giorno < m.rentalFrom) {
    return nessuno;
  }
  if (m.returnedOn && giorno > m.returnedOn) return nessuno;
  const costo = costoNoleggio(m.rentalRate, m.rentalRateUnit, giorno, giorno, cal);
  return {
    costo: Math.round(costo * 100) / 100,
    spiegazione: costo > 0 ? 'nolo del giorno' : 'giorno non lavorativo',
  };
}

/**
 * «Mezzi presenti» del rapportino del giorno (voce 1.16c): i mezzi con scheda del cantiere con le loro ore. Le ore
 * finiscono nella stessa riga del registro delle ore delle Attrezzature (una per mezzo e giorno), quindi segnarle
 * qui o là è la stessa cosa. Chi vede i costi delle attrezzature vede anche il costo di ogni mezzo nel giorno. Le ore
 * proposte dal caposquadra sono «in attesa di conferma» e non contano finché il capocantiere non le conferma o le
 * corregge (voce 1.16g): ore totali e costo usano solo quelle confermate.
 */
@Component({
  selector: 'app-mezzi-giorno',
  imports: [
    FormsModule,
    RouterLink,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
  ],
  template: `
    <div class="titolo-blocco">
      <h2 id="t-mezzi">Mezzi presenti</h2>
      @if (righe().length) {
        <span class="totali">
          {{ righe().length === 1 ? '1 mezzo' : righe().length + ' mezzi' }} · {{ totale() }} h
          @if (costoTotale() !== null) {
            · {{ euro(costoTotale()!) }}
          }
        </span>
      }
    </div>

    @for (r of righe(); track r.ora.id) {
      <div class="riga">
        <mat-icon class="icona" aria-hidden="true">agriculture</mat-icon>
        <div class="nome">
          <span>{{ r.nome }}</span>
          @if (r.ora.pending) {
            <span class="attesa">
              Proposta del caposquadra: {{ r.ora.hours }} h, in attesa di conferma
              @if (r.confermate != null) {
                (confermate: {{ r.confermate }} h)
              }
            </span>
          } @else if (r.ora.source === 'register') {
            <span class="fonte">dal registro delle ore</span>
          }
        </div>
        @if (r.costo !== null) {
          <span class="costo" [attr.title]="r.spiegazione">
            {{ euro(r.costo) }}
            <span class="spiega">{{ r.spiegazione }}</span>
          </span>
        }
        @if (r.ora.pending && puoConfermare() && !solaLettura()) {
          <button mat-stroked-button type="button" (click)="conferma(r.ora)">
            <mat-icon>check</mat-icon>Conferma
          </button>
        }
        @if (solaLettura()) {
          <span class="ore-lette">{{ r.ora.hours }} h</span>
        } @else {
          <mat-form-field subscriptSizing="dynamic" class="ore">
            <mat-label>Ore</mat-label>
            <input
              matInput
              type="number"
              min="0.25"
              max="24"
              step="0.5"
              inputmode="decimal"
              [value]="r.ora.hours"
              (change)="cambiaOre(r.ora, $event)"
              [attr.aria-label]="'Ore di ' + r.nome"
            />
          </mat-form-field>
          <button
            mat-icon-button
            type="button"
            (click)="togli(r.ora)"
            [attr.aria-label]="'Togli ' + r.nome"
          >
            <mat-icon>remove_circle_outline</mat-icon>
          </button>
        }
      </div>
    } @empty {
      <p class="sotto">
        @if (mezziCantiere().length) {
          Nessun mezzo segnato per questo giorno.
        } @else {
          Nessun mezzo con scheda su questo cantiere.
          <a routerLink="/attrezzature/inventario">Vai all'inventario di cantiere</a>
        }
      </p>
    }

    @if (!solaLettura() && disponibili().length) {
      <form class="aggiungi" (ngSubmit)="aggiungi()">
        <mat-form-field subscriptSizing="dynamic" class="scelta">
          <mat-label>Mezzo</mat-label>
          <mat-select name="mezzo" [(ngModel)]="nuovoMezzo">
            @for (m of disponibili(); track m.id) {
              <mat-option [value]="m.id">{{ etichetta(m) }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
        <mat-form-field subscriptSizing="dynamic" class="ore">
          <mat-label>Ore</mat-label>
          <input
            matInput
            name="ore"
            type="number"
            min="0.25"
            max="24"
            step="0.5"
            inputmode="decimal"
            [(ngModel)]="nuoveOre"
          />
        </mat-form-field>
        <button mat-stroked-button type="submit" [disabled]="!nuovoMezzo || !oreValide(nuoveOre)">
          <mat-icon>add</mat-icon>Aggiungi il mezzo
        </button>
      </form>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .titolo-blocco {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 4px 12px;
      margin-bottom: 12px;
    }
    h2 {
      font: var(--mat-sys-title-medium);
      margin: 0;
    }
    .totali,
    .sotto,
    .fonte {
      font: var(--mat-sys-body-medium);
      color: var(--mat-sys-on-surface-variant);
      font-variant-numeric: tabular-nums;
    }
    .sotto {
      margin: 0 0 12px;
    }
    .riga {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 8px 12px;
      margin-bottom: 8px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface-container-low);
    }
    .icona {
      color: var(--mat-sys-primary);
    }
    .nome {
      display: flex;
      flex-direction: column;
      flex: 1;
      min-width: 0;
      font: var(--mat-sys-body-large);
    }
    .fonte {
      font: var(--mat-sys-body-small);
    }
    .attesa {
      align-self: flex-start;
      padding: 2px 8px;
      border-radius: var(--mat-sys-corner-small);
      font: var(--mat-sys-label-medium);
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
    }
    .ore {
      width: 110px;
    }
    .costo {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      font: var(--mat-sys-title-small);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .spiega {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .ore-lette {
      font: var(--mat-sys-title-small);
      font-variant-numeric: tabular-nums;
    }
    .aggiungi {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px;
      margin-top: 12px;
    }
    .scelta {
      flex: 1;
      min-width: 200px;
    }
  `,
})
export class MezziGiornoComponent {
  private readonly attrezzature = inject(AttrezzatureService);
  private readonly service = inject(OreMacchineService);
  private readonly gantt = inject(GanttService);
  private readonly daGestire = inject(DaGestireAttrezzatureService);

  readonly siteId = input.required<string>();
  readonly giorno = input.required<string>();
  readonly solaLettura = input(false);

  protected readonly oreValide = oreValide;
  protected readonly euro = euro;
  /** Calendario del cantiere: il noleggio costa per giorno lavorativo (voce 1.16f). */
  protected readonly calendario = signal<Calendario>(CALENDARIO_PREDEFINITO);
  protected readonly mezzi = signal<Attrezzatura[]>([]);
  protected readonly ore = signal<OraMacchina[]>([]);
  protected nuovoMezzo: string | null = null;
  protected nuoveOre: number | null = 8;

  protected readonly mezziCantiere = computed(() => mezziConOre(this.mezzi(), this.siteId()));
  protected readonly puoConfermare = computed(() => this.service.puoConfermare());
  protected readonly righe = computed(() => {
    const perId = new Map(this.mezzi().map((m) => [m.id, m]));
    return this.ore().map((ora) => {
      const m = perId.get(ora.equipmentId);
      const confermate = oreConfermate(ora);
      return {
        ora,
        confermate,
        nome: m ? this.etichetta(m) : 'Mezzo non più in elenco',
        // Una proposta mai confermata non costa; una correzione proposta costa il valore confermato.
        ...(confermate == null
          ? { costo: null, spiegazione: '' }
          : costoDelGiorno(m, confermate, this.giorno(), this.calendario())),
      };
    });
  });
  /** Costo dei mezzi del giorno, solo per chi vede i costi delle attrezzature (decisione 25 di Alex). */
  protected readonly costoTotale = computed(() => {
    const costi = this.righe()
      .map((r) => r.costo)
      .filter((c): c is number => c !== null);
    return costi.length ? Math.round(costi.reduce((s, c) => s + c, 0) * 100) / 100 : null;
  });
  protected readonly disponibili = computed(() => {
    const segnati = new Set(this.ore().map((o) => o.equipmentId));
    return this.mezziCantiere().filter((m) => !segnati.has(m.id));
  });
  protected readonly totale = computed(() =>
    totaleOre(this.righe().map((r) => ({ hours: r.confermate ?? 0 }))),
  );

  constructor() {
    void this.attrezzature
      .load()
      .then(({ attrezzature }) => this.mezzi.set(attrezzature))
      .catch(() => this.mezzi.set([]));
    effect(() => {
      const siteId = this.siteId();
      const giorno = this.giorno();
      untracked(() => void this.carica(siteId, giorno));
    });
    effect(() => {
      const siteId = this.siteId();
      untracked(() => {
        void this.gantt
          .loadCalendario(siteId)
          .then((c) => {
            if (this.siteId() === siteId) this.calendario.set(c);
          })
          .catch(() => undefined);
      });
    });
  }

  protected etichetta(m: Attrezzatura): string {
    return m.serial ? `${m.name} (${m.serial})` : m.name;
  }

  protected async aggiungi(): Promise<void> {
    const ore = oreValide(this.nuoveOre);
    if (!this.nuovoMezzo || !ore) {
      return;
    }
    const riga = await this.service.segna(this.ore(), {
      equipmentId: this.nuovoMezzo,
      siteId: this.siteId(),
      workDate: this.giorno(),
      hours: ore,
      source: 'report',
    });
    this.ore.update((l) => [...l.filter((o) => o.id !== riga.id), riga]);
    this.nuovoMezzo = null;
    this.nuoveOre = 8;
    void this.riallinea();
  }

  protected async cambiaOre(o: OraMacchina, evento: Event): Promise<void> {
    const campo = evento.target as HTMLInputElement;
    const ore = oreValide(campo.value);
    if (!ore) {
      campo.value = String(o.hours);
      return;
    }
    if (ore === o.hours && !(o.pending && this.puoConfermare())) {
      return;
    }
    const riga = await this.service.segna(this.ore(), { ...o, hours: ore, source: 'report' });
    this.ore.update((l) => l.map((x) => (x.id === riga.id ? riga : x)));
    void this.riallinea();
  }

  protected async conferma(o: OraMacchina): Promise<void> {
    const riga = await this.service.conferma(this.ore(), o);
    this.ore.update((l) => l.map((x) => (x.id === riga.id ? riga : x)));
    await this.daGestire.aggiornaDopoInvio();
    await this.carica(this.siteId(), this.giorno());
  }

  protected async togli(o: OraMacchina): Promise<void> {
    await this.service.cancella(o);
    this.ore.update((l) => l.filter((x) => x.id !== o.id));
  }

  /** Dopo un salvataggio: invia la coda e rilegge, per avere le righe come le ha il server. */
  private async riallinea(): Promise<void> {
    await this.service.invia();
    await this.carica(this.siteId(), this.giorno());
  }

  private async carica(siteId: string, giorno: string): Promise<void> {
    const { ore } = await this.service.load(siteId, giorno, giorno);
    if (this.siteId() === siteId && this.giorno() === giorno) {
      this.ore.set(ore);
    }
  }
}
