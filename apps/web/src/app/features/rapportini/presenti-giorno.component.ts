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
import { MatButtonModule } from '@angular/material/button';
import { MatChipsModule } from '@angular/material/chips';
import { MatIconModule } from '@angular/material/icon';
import { AvvisiService, RITARDO_INVIO_ANNULLABILE } from '../../shared/avvisi';
import { formatoOre } from '../maestranze/ore-comandi';
import {
  MOTIVI_ASSENZA,
  MotivoAssenza,
  OreService,
  PersonaOre,
  RigaOre,
  nomePersona,
} from '../maestranze/ore.service';
import { Gruppo } from './rapportini.service';

/** Ore di una giornata intera, usate da «Tutti presenti» e dal primo «+» su chi non ha ancora ore. */
export const ORE_GIORNATA = 8;
const PASSO = 0.5;
const MASSIMO = 12;
/** Attesa dopo l'ultimo tocco su − / + prima di scrivere la riga (un tocco = una voce della outbox sarebbe troppo). */
const ATTESA_SCRITTURA = 700;

/** Conteggi dei presenti per l'avanzamento e il riepilogo di chiusura del rapportino. */
export interface RiepilogoPresenti {
  persone: number;
  presenti: number;
  /** Persone con le ore decise: presenti o segnate assenti (0 h). */
  decisi: number;
  ore: number;
  /** Persone segnate assenti (0 h) e, tra loro, quelle senza motivo. */
  assenti: number;
  assentiSenzaMotivo: number;
}

interface Riga {
  id: string;
  nome: string;
  sotto: string;
  iniziali: string;
  ore: number | null;
  daConfermare: boolean;
  assenza: MotivoAssenza | null;
}

/**
 * Presenti del rapportino al telefono (voce 4.5): una riga per persona con le ore del giorno, − / + a mezz'ora da 44 px
 * e «Tutti presenti, 8 h» in un tocco con «Annulla». Le ore sono quelle del capocantiere sulle ore del giorno
 * (`OreService.salvaCapocantiere`), quindi valgono anche nelle pagine delle ore, e chi le segna qui le conferma. Senza i permessi delle ore del
 * cantiere mostra i presenti del rapportino in sola lettura.
 */
@Component({
  selector: 'app-presenti-giorno',
  imports: [MatButtonModule, MatChipsModule, MatIconModule],
  template: `
    @if (modificabileDavvero()) {
      <div class="tutti">
        <button
          mat-flat-button
          type="button"
          class="tutti-btn"
          (click)="tuttiPresenti()"
          [disabled]="senzaOre().length === 0 || occupato()"
          data-testid="all-present"
        >
          <mat-icon>done_all</mat-icon>
          @if (senzaOre().length === 0 && righe().length) {
            Tutti hanno le ore
          } @else {
            Tutti presenti, {{ formato(giornata) }} h
          }
        </button>
        @if (senzaOre().length && senzaOre().length < righe().length) {
          <span class="tutti-nota">Solo per i {{ senzaOre().length }} senza ore</span>
        }
      </div>
    }

    @if (righe().length) {
      <ul class="persone" [attr.aria-label]="'Presenti del giorno'">
        @for (p of righe(); track p.id) {
          <li class="persona" [class.assente]="p.ore === 0" [class.vuota]="p.ore === null">
            <span class="av" aria-hidden="true">{{ p.iniziali }}</span>
            <span class="chi">
              <span class="nome">{{ p.nome }}</span>
              <span class="sotto">
                @if (p.ore === 0) {
                  <strong>Assente</strong>
                  @if (p.assenza) {
                    · {{ etichettaMotivo(p.assenza) }}
                  }
                  @if (p.sotto) {
                    ·
                  }
                }
                {{ p.sotto }}
              </span>
              @if (p.daConfermare) {
                <span class="da-confermare">
                  <mat-icon aria-hidden="true">schedule</mat-icon>ore da confermare
                </span>
              }
            </span>
            @if (modificabileDavvero()) {
              <span class="ore" role="group" [attr.aria-label]="'Ore di ' + p.nome">
                <button
                  mat-icon-button
                  type="button"
                  class="passo"
                  [disabled]="p.ore === 0"
                  [attr.aria-label]="
                    p.ore === null ? 'Segna assente ' + p.nome : 'Togli mezz’ora a ' + p.nome
                  "
                  (click)="cambia(p, -1)"
                >
                  <mat-icon>remove</mat-icon>
                </button>
                <output aria-live="polite">{{
                  p.ore === null ? '–' : formato(p.ore) + ' h'
                }}</output>
                <button
                  mat-icon-button
                  type="button"
                  class="passo"
                  [disabled]="(p.ore ?? 0) >= massimo"
                  [attr.aria-label]="
                    p.ore === null
                      ? 'Segna presente ' + p.nome + ', ' + giornata + ' ore'
                      : 'Aggiungi mezz’ora a ' + p.nome
                  "
                  (click)="cambia(p, 1)"
                >
                  <mat-icon>add</mat-icon>
                </button>
              </span>
            } @else {
              <span class="ore-lette">{{ testoOre(p) }}</span>
            }
            @if (p.ore === 0 && modificabileDavvero()) {
              <mat-chip-listbox
                class="motivi"
                [attr.aria-label]="'Motivo dell’assenza di ' + p.nome"
                [value]="p.assenza"
                (change)="motivo(p, $event.value)"
              >
                @for (m of motivi; track m.valore) {
                  <mat-chip-option [value]="m.valore" [attr.data-testid]="'motivo-' + m.valore">
                    <mat-icon matChipAvatar aria-hidden="true">{{ m.icona }}</mat-icon>
                    {{ m.etichetta }}
                  </mat-chip-option>
                }
              </mat-chip-listbox>
            }
          </li>
        }
      </ul>
    } @else if (!caricamento()) {
      <p class="vuoto">
        Nessuna persona su questo cantiere per il giorno scelto. Le persone assegnate al cantiere o
        con ore segnate compaiono qui.
      </p>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .tutti {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 12px;
      margin-bottom: 12px;
    }
    .tutti-btn {
      min-height: 48px;
    }
    .tutti-nota {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .persone {
      list-style: none;
      margin: 0;
      padding: 0;
      border-top: 1px solid var(--mat-sys-outline-variant);
    }
    .persona {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px;
      min-height: 64px;
      padding: 8px 0;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    /* Motivi sotto la persona a 0 h: una riga sola, allineata al nome, bersagli da 44 px. */
    .motivi {
      flex: 1 0 100%;
      padding: 0 0 4px 52px;
      --mat-chip-container-height: 44px;
      touch-action: manipulation;
    }
    .motivi ::ng-deep .mdc-evolution-chip-set__chips {
      gap: 8px;
    }
    .av {
      flex: none;
      display: grid;
      place-items: center;
      width: 40px;
      height: 40px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
      font: var(--mat-sys-label-large);
    }
    .assente .av {
      background: var(--mat-sys-surface-container-highest);
      color: var(--mat-sys-on-surface-variant);
    }
    .chi {
      display: flex;
      flex-direction: column;
      flex: 1;
      min-width: 0;
    }
    .nome {
      font: var(--mat-sys-title-small);
      overflow-wrap: anywhere;
    }
    .sotto {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .sotto strong {
      color: var(--mat-sys-on-surface);
      font-weight: 500;
    }
    .da-confermare {
      display: inline-flex;
      align-items: center;
      align-self: flex-start;
      gap: 4px;
      margin-top: 2px;
      padding: 0 8px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
      font: var(--mat-sys-label-small);
    }
    .da-confermare mat-icon {
      font-size: 14px;
      width: 14px;
      height: 14px;
    }
    .ore {
      flex: none;
      display: flex;
      align-items: center;
      gap: 4px;
    }
    /* Bersagli da 44 px anche con i guanti (prototipo rapportino-mobile-v1). */
    .passo {
      --mat-icon-button-state-layer-size: 44px;
      width: 44px;
      height: 44px;
      padding: 10px;
      touch-action: manipulation;
      background: var(--mat-sys-surface-container-high);
      color: var(--mat-sys-on-surface);
    }
    .passo:disabled {
      background: var(--mat-sys-surface-container-low);
    }
    output {
      min-width: 52px;
      text-align: center;
      font: var(--mat-sys-title-medium);
      font-variant-numeric: tabular-nums;
    }
    .vuota output {
      color: var(--mat-sys-on-surface-variant);
    }
    .ore-lette {
      flex: none;
      font: var(--mat-sys-title-small);
      font-variant-numeric: tabular-nums;
      color: var(--mat-sys-on-surface-variant);
    }
    .vuoto {
      margin: 0;
      padding: 16px;
      border: 1px dashed var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
      font: var(--mat-sys-body-medium);
      color: var(--mat-sys-on-surface-variant);
    }
  `,
})
export class PresentiGiornoComponent {
  private readonly ore = inject(OreService);
  private readonly avvisi = inject(AvvisiService);

  readonly siteId = input.required<string>();
  readonly giorno = input.required<string>();
  /** Il rapportino è modificabile (aperto e con il permesso del rapportino). */
  readonly modificabile = input(false);
  /** Chi può scrivere le ore del cantiere (permessi delle ore del capocantiere). */
  readonly oreCantiere = input(false);
  /** Gruppi del rapportino: presenti in sola lettura e persone della bozza (voce 4.4). */
  readonly gruppi = input<Gruppo[]>([]);
  readonly bozza = input(false);

  readonly riepilogo = output<RiepilogoPresenti>();
  /** Una scrittura delle ore è stata accodata, con il ritardo dopo cui parte. */
  readonly scritto = output<number>();

  protected readonly giornata = ORE_GIORNATA;
  protected readonly massimo = MASSIMO;
  protected readonly motivi = MOTIVI_ASSENZA;
  protected readonly formato = formatoOre;

  protected readonly caricamento = signal(false);
  protected readonly occupato = signal(false);
  private readonly persone = signal<PersonaOre[] | null>(null);
  private readonly righeOre = signal<Record<string, RigaOre>>({});
  /** Ore toccate e non ancora scritte (− / + in attesa). */
  private readonly locali = signal<Record<string, number>>({});
  private readonly attese = new Map<
    string,
    { timer: ReturnType<typeof setTimeout>; scrivi: () => void }
  >();

  protected readonly modificabileDavvero = computed(
    () => this.modificabile() && this.oreCantiere() && this.persone() !== null,
  );

  protected readonly righe = computed<Riga[]>(() => {
    const persone = this.persone();
    // Chiuso (o senza permessi) valgono i presenti del rapportino: la fotografia della chiusura, non le ore di adesso.
    if (!this.modificabile() || !this.oreCantiere() || persone === null) {
      return this.daiGruppi();
    }
    const righe = this.righeOre();
    const locali = this.locali();
    const daBozza = new Set(this.gruppi().flatMap((g) => g.people.map((p) => p.workerId)));
    return persone
      .filter((p) => p.siteId === this.siteId() || righe[p.id] || daBozza.has(p.id))
      .sort(
        (a, b) =>
          (a.squadName ?? '\uffff').localeCompare(b.squadName ?? '\uffff', 'it') ||
          a.lastName.localeCompare(b.lastName, 'it'),
      )
      .map((p) => {
        const r = righe[p.id];
        const nome = nomePersona(p);
        return {
          id: p.id,
          nome,
          sotto: [p.qualification, p.squadName].filter((x) => !!x).join(' · '),
          iniziali: iniziali(nome),
          ore: p.id in locali ? locali[p.id] : (r?.effectiveHours ?? null),
          daConfermare: !!r && r.effectiveHours !== null && !r.confirmedAt,
          assenza: r?.absenceReason ?? null,
        };
      });
  });

  protected readonly senzaOre = computed(() => this.righe().filter((r) => r.ore === null));

  constructor() {
    effect(() => {
      const siteId = this.siteId();
      const giorno = this.giorno();
      if (this.oreCantiere() && this.modificabile()) {
        untracked(() => void this.carica(siteId, giorno));
      }
    });
    effect(() => {
      const righe = this.righe();
      const presenti = righe.filter((r) => (r.ore ?? 0) > 0);
      this.riepilogo.emit({
        persone: righe.length,
        presenti: presenti.length,
        decisi: righe.filter((r) => r.ore !== null).length,
        ore: presenti.reduce((t, r) => t + (r.ore ?? 0), 0),
        assenti: righe.filter((r) => r.ore === 0).length,
        assentiSenzaMotivo: righe.filter((r) => r.ore === 0 && !r.assenza).length,
      });
    });
    // Uscendo dalla pagina le ore toccate e non ancora scritte si scrivono subito.
    inject(DestroyRef).onDestroy(() => this.scriviAttese());
  }

  protected cambia(p: Riga, verso: 1 | -1): void {
    let nuove: number;
    if (p.ore === null) {
      nuove = verso > 0 ? ORE_GIORNATA : 0;
    } else {
      nuove = Math.min(MASSIMO, Math.max(0, p.ore + verso * PASSO));
    }
    this.locali.update((l) => ({ ...l, [p.id]: nuove }));
    const siteId = this.siteId();
    const giorno = this.giorno();
    const prima = this.attese.get(p.id);
    if (prima) {
      clearTimeout(prima.timer);
    }
    const scrivi = () => {
      this.attese.delete(p.id);
      void this.scriviOre(p.id, siteId, giorno, nuove);
    };
    this.attese.set(p.id, { timer: setTimeout(scrivi, ATTESA_SCRITTURA), scrivi });
  }

  protected async tuttiPresenti(): Promise<void> {
    const ids = this.senzaOre().map((r) => r.id);
    if (!ids.length) {
      return;
    }
    this.occupato.set(true);
    try {
      const siteId = this.siteId();
      const giorno = this.giorno();
      const prima = this.righeOre();
      const { righe, annulla } = await this.ore.segnaPresenti(
        ids,
        siteId,
        giorno,
        ORE_GIORNATA,
        RITARDO_INVIO_ANNULLABILE,
      );
      this.sostituisci(righe);
      this.scritto.emit(RITARDO_INVIO_ANNULLABILE);
      const testo = `${ids.length === 1 ? '1 persona presente' : ids.length + ' persone presenti'} a ${formatoOre(ORE_GIORNATA)} h`;
      this.occupato.set(false);
      if (await this.avvisi.conAnnulla(testo)) {
        const tutte = await annulla();
        if (this.siteId() === siteId && this.giorno() === giorno) {
          this.righeOre.update((r) => {
            const copia = { ...r };
            for (const id of ids) {
              if (prima[id]) {
                copia[id] = prima[id];
              } else {
                delete copia[id];
              }
            }
            return copia;
          });
        }
        if (!tutte) {
          this.avvisi.avvisa('Alcune ore erano già partite: correggile a mano');
          void this.carica(siteId, giorno);
        }
      }
    } finally {
      this.occupato.set(false);
    }
  }

  protected etichettaMotivo(m: MotivoAssenza): string {
    return MOTIVI_ASSENZA.find((x) => x.valore === m)?.etichetta ?? m;
  }

  /** Un tocco sul motivo lo segna (sulle ore del giorno, con la stessa outbox); un secondo tocco lo toglie. */
  protected async motivo(p: Riga, valore: MotivoAssenza | undefined): Promise<void> {
    const siteId = this.siteId();
    const giorno = this.giorno();
    const r = this.righeOre()[p.id];
    const riga = await this.ore.salvaCapocantiere(p.id, siteId, giorno, {
      managerHours: 0,
      managerActivity: r?.managerActivity ?? null,
      cigHours: r?.cigHours ?? null,
      cigReason: r?.cigReason ?? null,
      confirmed: true,
      absenceReason: valore ?? null,
    });
    if (this.siteId() === siteId && this.giorno() === giorno) {
      this.sostituisci([riga]);
    }
    this.scritto.emit(0);
  }

  protected testoOre(p: Riga): string {
    if (this.bozza()) {
      return 'ore al ritorno della rete';
    }
    return p.ore === null ? '–' : `${formatoOre(p.ore)} h`;
  }

  private async scriviOre(
    workerId: string,
    siteId: string,
    giorno: string,
    managerHours: number,
  ): Promise<void> {
    const r = this.righeOre()[workerId];
    const riga = await this.ore.salvaCapocantiere(workerId, siteId, giorno, {
      managerHours,
      managerActivity: r?.managerActivity ?? null,
      cigHours: r?.cigHours ?? null,
      cigReason: r?.cigReason ?? null,
      // Il capocantiere che segna le ore nel rapportino le conferma.
      confirmed: true,
    });
    if (this.siteId() === siteId && this.giorno() === giorno) {
      this.sostituisci([riga]);
      this.locali.update((l) => {
        if (l[workerId] !== managerHours) {
          return l; // un altro tocco è arrivato nel frattempo
        }
        const copia = { ...l };
        delete copia[workerId];
        return copia;
      });
    }
    this.scritto.emit(0);
  }

  private scriviAttese(): void {
    for (const a of [...this.attese.values()]) {
      clearTimeout(a.timer);
      a.scrivi();
    }
  }

  private sostituisci(righe: RigaOre[]): void {
    this.righeOre.update((r) => {
      const copia = { ...r };
      for (const x of righe) {
        copia[x.workerId] = x;
      }
      return copia;
    });
  }

  private async carica(siteId: string, giorno: string): Promise<void> {
    this.scriviAttese();
    this.caricamento.set(true);
    try {
      const { vista, offline } = await this.ore.load({ tipo: 'site', siteId }, giorno, giorno);
      if (this.siteId() !== siteId || this.giorno() !== giorno) {
        return;
      }
      // Senza rete e senza una copia delle persone (o senza i permessi: 403) si resta sui presenti del rapportino.
      this.persone.set(offline && !vista.people.length ? null : vista.people);
      this.righeOre.set(
        Object.fromEntries(
          vista.rows.filter((r) => r.siteId === siteId).map((r) => [r.workerId, r]),
        ),
      );
      this.locali.set({});
    } finally {
      this.caricamento.set(false);
    }
  }

  /** Presenti come li dà il rapportino (sola lettura, o bozza senza ore). */
  private daiGruppi(): Riga[] {
    return this.gruppi().flatMap((g) =>
      g.people.map((p) => ({
        id: p.workerId,
        nome: p.name,
        sotto: [p.qualification, g.kind === 'person' ? null : g.label]
          .filter((x) => !!x)
          .join(' · '),
        iniziali: iniziali(p.name),
        ore: this.bozza() ? null : p.hours,
        daConfermare: !this.bozza() && !p.confirmed,
        assenza: null,
      })),
    );
  }
}

function iniziali(nome: string): string {
  return nome
    .split(/\s+/)
    .filter((x) => x)
    .slice(0, 2)
    .map((x) => x[0]!.toLocaleUpperCase('it'))
    .join('');
}
