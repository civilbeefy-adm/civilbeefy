import { Component, OnInit, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { RouterLink } from '@angular/router';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { CantieriService } from '../cantieri/cantieri.service';
import {
  Attrezzatura,
  OraMacchina,
  mezziConOre,
  oggiIso,
  oreConfermate,
  settimanaDi,
  totaleOre,
} from './attrezzature.model';
import { AttrezzatureService } from './attrezzature.service';
import { oreValide } from './mezzi-giorno.component';
import { OreMacchineService } from './ore-macchine.service';
import { DaGestireAttrezzatureService } from './da-gestire.service';
import { CantiereCorrenteService } from '../../core/cantiere-corrente/cantiere-corrente.service';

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
 * mezzi di proprietà (ore × costo orario); i noleggi restano a canone. Le ore del caposquadra sono una proposta in
 * attesa di conferma: il capocantiere le conferma o le corregge, e solo allora contano (voce 1.16g).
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

      @if (!caricamento() && daConfermare().length) {
        <section class="attesa-blocco" aria-labelledby="t-attesa">
          <div class="attesa-titolo">
            <mat-icon aria-hidden="true">pending_actions</mat-icon>
            <h2 id="t-attesa">
              {{
                daConfermare().length === 1
                  ? '1 riga in attesa di conferma'
                  : daConfermare().length + ' righe in attesa di conferma'
              }}
            </h2>
            @if (puoConfermare() && daConfermare().length > 1) {
              <button mat-flat-button type="button" (click)="confermaTutte()">
                <mat-icon>done_all</mat-icon>Conferma tutte
              </button>
            }
          </div>
          @if (puoConfermare()) {
            <p class="sotto">
              Ore scritte dal caposquadra: non contano nei costi finché non le confermi. Per
              correggerle, scrivi le ore giuste nella griglia: valgono come confermate.
            </p>
            <ul class="attesa-elenco">
              @for (o of daConfermare(); track o.id) {
                <li>
                  <span class="attesa-testo">
                    <strong>{{ nomeMezzo(o.equipmentId) }}</strong> ·
                    {{ etichettaGiorno(o.workDate) }} · proposta {{ o.hours }} h
                    @if (o.approvedHours != null) {
                      <span class="sotto-voce">(confermate oggi: {{ o.approvedHours }} h)</span>
                    }
                  </span>
                  <button mat-stroked-button type="button" (click)="conferma(o)">
                    <mat-icon>check</mat-icon>Conferma
                  </button>
                </li>
              }
            </ul>
          } @else {
            <p class="sotto">
              Le ore che hai scritto aspettano la conferma del capocantiere: fino ad allora non
              entrano nei costi. Le celle in attesa sono evidenziate.
            </p>
          }
        </section>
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
                    <td
                      [class.oggi]="g === oggi"
                      [class.in-attesa]="oraDi(r.id, g)?.pending"
                      [attr.title]="
                        oraDi(r.id, g)?.pending ? 'Proposta in attesa di conferma' : null
                      "
                    >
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
                          [attr.aria-label]="
                            r.nome +
                            ', ' +
                            etichettaGiorno(g) +
                            (oraDi(r.id, g)?.pending ? ', in attesa di conferma' : '')
                          "
                        />
                      } @else {
                        {{ oraDi(r.id, g)?.hours ?? '' }}
                      }
                      @if (oraDi(r.id, g)?.pending) {
                        <span class="etichetta-attesa">in attesa</span>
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
          I totali contano solo le ore confermate. Il costo (ore × costo orario) entra nei costi del
          cantiere solo per i mezzi di proprietà: i mezzi a noleggio si pagano a canone.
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
    .attesa-blocco {
      margin: 0 0 16px;
      padding: 12px 16px;
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
    }
    .attesa-blocco .sotto {
      color: inherit;
    }
    .attesa-titolo {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 12px;
    }
    .attesa-titolo h2 {
      flex: 1;
      margin: 0;
      font: var(--mat-sys-title-medium);
    }
    .attesa-elenco {
      list-style: none;
      margin: 8px 0 0;
      padding: 0;
    }
    .attesa-elenco li {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 6px 0;
      border-top: 1px solid var(--mat-sys-outline-variant);
      font: var(--mat-sys-body-medium);
    }
    .sotto-voce {
      font: var(--mat-sys-body-small);
    }
    .griglia td.in-attesa {
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
    }
    .etichetta-attesa {
      display: block;
      font: var(--mat-sys-label-small);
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
  private readonly corrente = inject(CantiereCorrenteService);
  private readonly cantieriService = inject(CantieriService);
  private readonly attrezzature = inject(AttrezzatureService);
  private readonly service = inject(OreMacchineService);
  private readonly profilo = inject(ProfiloService);
  private readonly snack = inject(MatSnackBar);
  private readonly daGestire = inject(DaGestireAttrezzatureService);

  protected readonly oggi = oggiIso();
  protected readonly settimanaDi = settimanaDi;
  protected readonly siteId = this.corrente.id;
  protected readonly lunedi = signal(settimanaDi(oggiIso())[0]);
  protected readonly mezzi = signal<Attrezzatura[]>([]);
  protected readonly ore = signal<OraMacchina[]>([]);
  protected readonly offline = signal(false);
  protected readonly caricamento = signal(true);

  protected readonly puoScrivere = computed(() => {
    const p = this.profilo.permissions();
    return p.has('attrezzature-ore:edit') || p.has('rapportini-giorno:edit');
  });
  protected readonly puoConfermare = computed(() =>
    this.profilo.permissions().has('equipment-hours:approve'),
  );
  /** Proposte del caposquadra della settimana, in ordine di giorno (voce 1.16g). */
  protected readonly daConfermare = computed(() =>
    this.ore()
      .filter((o) => o.pending)
      .sort((a, b) => a.workDate.localeCompare(b.workDate)),
  );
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
  /** Totali sulle sole ore confermate: una proposta non conta finché il capocantiere non la conferma. */
  private readonly confermate = computed(() =>
    this.ore().map((o) => ({ ...o, hours: oreConfermate(o) ?? 0 })),
  );
  protected readonly totale = computed(() => totaleOre(this.confermate()));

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
    if (!cantieri.length) {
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
    const t = totaleOre(this.confermate().filter((o) => o.equipmentId === equipmentId));
    return t ? `${t} h` : '';
  }

  protected totaleGiorno(giorno: string): number {
    return totaleOre(this.confermate().filter((o) => o.workDate === giorno));
  }

  protected nomeMezzo(equipmentId: string): string {
    return this.righe().find((r) => r.id === equipmentId)?.nome ?? 'Mezzo non più in elenco';
  }

  protected async conferma(o: OraMacchina): Promise<void> {
    const riga = await this.service.conferma(this.ore(), o);
    this.ore.update((l) => l.map((x) => (x.id === riga.id ? riga : x)));
    await this.dopoConferma();
  }

  protected async confermaTutte(): Promise<void> {
    for (const o of this.daConfermare()) {
      const riga = await this.service.conferma(this.ore(), o);
      this.ore.update((l) => l.map((x) => (x.id === riga.id ? riga : x)));
    }
    await this.dopoConferma();
  }

  private async dopoConferma(): Promise<void> {
    await this.daGestire.aggiornaDopoInvio();
    const siteId = this.siteId();
    if (siteId) {
      void this.carica(siteId, this.lunedi());
    }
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
      if (prima && oreConfermate(prima) != null && !this.puoConfermare()) {
        campo.value = String(prima.hours);
        this.snack.open('Le ore già confermate le toglie il capocantiere', undefined, {
          duration: 4000,
        });
        return;
      }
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
    if (
      prima?.hours === ore &&
      prima.siteId === siteId &&
      !(prima.pending && this.puoConfermare())
    ) {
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
    if (this.puoConfermare()) {
      void this.daGestire.aggiorna();
    }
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
