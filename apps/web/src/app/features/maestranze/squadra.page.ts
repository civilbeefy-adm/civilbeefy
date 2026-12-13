import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatExpansionModule } from '@angular/material/expansion';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSnackBar } from '@angular/material/snack-bar';
import { AllegatiComponent } from '../allegati/allegati.component';
import {
  CassaIntegrazioneComponent,
  ContaoreComponent,
  SceltaGiornoComponent,
  formatoOre,
  motivoMancante,
  oltreLaGiornata,
} from './ore-comandi';
import {
  MotivoCig,
  OreService,
  RigaOre,
  VistaOre,
  cigDiversa,
  etichettaMotivo,
  giornoIso,
  nomePersona,
  oreDiverse,
} from './ore.service';

interface Bozza {
  ore: number | null;
  attivita: string;
  cig: number | null;
  motivoCig: MotivoCig | null;
  modificata: boolean;
}

/**
 * «La mia squadra» del caposquadra (voce 1.12c): mette le sue ore, la lavorazione e la cassa integrazione con il
 * motivo (voce 1.12e) a tutta la squadra, corregge persona per persona e invia al capocantiere. Le righe confermate restano in sola lettura.
 */
@Component({
  selector: 'app-squadra',
  imports: [
    AllegatiComponent,
    CassaIntegrazioneComponent,
    ContaoreComponent,
    FormsModule,
    MatButtonModule,
    MatExpansionModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    SceltaGiornoComponent,
  ],
  template: `
    <div class="page stretta">
      <div class="page-header">
        <h1>La mia squadra</h1>
        @if (vista()?.me) {
          <span class="subtitle">{{ persone().length }} persone</span>
        }
      </div>

      @if (offline()) {
        <p class="avviso" role="status">
          <mat-icon aria-hidden="true">cloud_off</mat-icon>Sei offline: le ore restano sul telefono
          e partono appena torna la rete.
        </p>
      }

      @if (caricamento()) {
        <div class="scheletro" aria-busy="true" aria-label="Caricamento della squadra"></div>
      } @else if (!vista()?.me) {
        <section class="vuoto">
          <mat-icon aria-hidden="true">groups</mat-icon>
          <h2>Non risulti caposquadra</h2>
          <p>
            L'ufficio nomina i capisquadra dall'elenco personale e collega la tua scheda al tuo
            utente: poi qui vedrai la tua squadra.
          </p>
        </section>
      } @else {
        <app-scelta-giorno [(giorno)]="giorno" [massimo]="oggi" />

        <section class="tutti" aria-labelledby="titolo-tutti">
          <h2 id="titolo-tutti">Metti le stesse ore a tutta la squadra</h2>
          <div class="riga-tutti">
            <app-contaore etichetta="Ore per tutti" [(valore)]="oreTutti" />
            <mat-form-field subscriptSizing="dynamic" class="campo">
              <mat-label>Lavorazione svolta</mat-label>
              <input matInput maxlength="2000" [(ngModel)]="attivitaTutti" />
            </mat-form-field>
          </div>
          <app-cassa-integrazione
            etichetta="Cassa integrazione per tutti"
            [(ore)]="cigTutti"
            [(motivo)]="motivoTutti"
          />
          <div class="azione-tutti">
            <button
              mat-stroked-button
              type="button"
              (click)="applicaATutti()"
              [disabled]="senzaMotivo(cigTutti(), motivoTutti())"
              data-testid="apply-all"
            >
              <mat-icon>done_all</mat-icon>Metti a tutti
            </button>
          </div>
          <p class="nota">Poi correggi chi ha fatto diversamente e invia al capocantiere.</p>
        </section>

        <mat-accordion class="elenco" multi>
          @for (p of persone(); track p.id) {
            @let r = riga(p.id);
            @let b = bozza(p.id);
            <mat-expansion-panel [disabled]="!p.siteId && !r">
              <mat-expansion-panel-header>
                <mat-panel-title>
                  <span class="nome">
                    {{ nome(p) }}
                    @if (p.id === vista()?.me?.id) {
                      <span class="tu">(tu)</span>
                    }
                  </span>
                </mat-panel-title>
                <mat-panel-description>
                  @if (!p.siteId && !r) {
                    Non impegnato su un cantiere
                  } @else {
                    <span class="quante" [class.giallo]="r && diverse(r)"
                      >{{ formato(b.ore) }} h</span
                    >
                    <mat-icon [attr.aria-label]="stato(r, b).testo">{{
                      stato(r, b).icona
                    }}</mat-icon>
                  }
                </mat-panel-description>
              </mat-expansion-panel-header>

              <div class="dettaglio">
                <app-contaore
                  [etichetta]="'Ore di ' + nome(p)"
                  [disabilitato]="!!r?.confirmedAt"
                  [valore]="b.ore"
                  (valoreChange)="modifica(p.id, { ore: $event })"
                />
                <mat-form-field subscriptSizing="dynamic" class="campo">
                  <mat-label>Lavorazione</mat-label>
                  <input
                    matInput
                    maxlength="2000"
                    [disabled]="!!r?.confirmedAt"
                    [ngModel]="b.attivita"
                    (ngModelChange)="modifica(p.id, { attivita: $event })"
                  />
                </mat-form-field>
                @if (r && diverse(r)) {
                  <p class="giallo">
                    Il capocantiere ha segnato {{ formato(r.managerHours) }} h invece di
                    {{ formato(r.workerHours) }} h.
                  </p>
                }
                <app-cassa-integrazione
                  [etichetta]="'Cassa integrazione di ' + nome(p)"
                  [disabilitato]="!!r?.confirmedAt"
                  [ore]="b.cig"
                  (oreChange)="modifica(p.id, { cig: $event })"
                  [motivo]="b.motivoCig"
                  (motivoChange)="modifica(p.id, { motivoCig: $event })"
                />
                @if (r && cigDiversa(r)) {
                  <p class="giallo">
                    Il capocantiere ha segnato {{ formato(r.cigHours) }} h di cassa integrazione{{
                      r.cigHours ? ' (' + motivo(r.cigReason) + ')' : ''
                    }}
                    invece di {{ formato(r.workerCigHours) }} h ({{ motivo(r.workerCigReason) }}).
                  </p>
                }
                <p class="nota">{{ stato(r, b).testo }}</p>
                @if (r) {
                  <app-attachments entityType="work_hours" [entityId]="r.id" />
                }
              </div>
            </mat-expansion-panel>
          }
        </mat-accordion>

        <div class="invio">
          <span>{{ daInviare().length }} da inviare{{ blocco() ? ' · ' + blocco() : '' }}</span>
          <button
            mat-flat-button
            type="button"
            [disabled]="daInviare().length === 0 || salvataggio() || !!blocco()"
            (click)="invia()"
            data-testid="send-team"
          >
            <mat-icon>send</mat-icon>Invia al capocantiere
          </button>
        </div>
      }
    </div>
  `,
  styles: `
    .stretta {
      max-width: 760px;
    }
    .avviso,
    .nota {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 0;
      font: var(--mat-sys-body-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .avviso {
      padding: 10px 14px;
      margin-bottom: 12px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface-container-high);
    }
    app-scelta-giorno {
      display: flex;
      justify-content: center;
      margin-bottom: 16px;
    }
    .scheletro {
      height: 280px;
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface-container);
    }
    .tutti {
      padding: 16px 20px;
      margin-bottom: 16px;
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .tutti h2 {
      font: var(--mat-sys-title-small);
      margin: 0 0 8px;
    }
    .tutti .nota {
      color: inherit;
      margin-top: 8px;
    }
    .riga-tutti,
    .dettaglio {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px;
    }
    .campo {
      flex: 1 1 220px;
    }
    .tutti app-cassa-integrazione,
    .dettaglio app-cassa-integrazione {
      display: block;
      flex: 1 1 100%;
      margin-top: 12px;
    }
    .azione-tutti {
      display: flex;
      justify-content: flex-end;
      margin-top: 8px;
    }
    .nome {
      font: var(--mat-sys-title-small);
    }
    .tu {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    mat-panel-description {
      justify-content: flex-end;
      align-items: center;
      gap: 8px;
    }
    .quante {
      font-variant-numeric: tabular-nums;
      padding: 0 6px;
      border-radius: var(--mat-sys-corner-small);
    }
    .giallo {
      margin: 0;
      padding: 8px 12px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
    }
    .quante.giallo {
      padding: 0 6px;
    }
    .dettaglio app-attachments {
      flex: 1 1 100%;
    }
    .invio {
      position: sticky;
      bottom: 0;
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 16px;
      padding: 12px 0;
      margin-top: 12px;
      background: var(--mat-sys-surface);
      border-top: 1px solid var(--mat-sys-outline-variant);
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
  `,
})
export class SquadraPage {
  private readonly service = inject(OreService);
  private readonly snack = inject(MatSnackBar);

  protected readonly oggi = giornoIso();
  protected readonly giorno = signal(this.oggi);
  protected readonly vista = signal<VistaOre | null>(null);
  protected readonly caricamento = signal(true);
  protected readonly offline = signal(false);
  protected readonly salvataggio = signal(false);
  protected readonly oreTutti = signal<number | null>(8);
  protected readonly attivitaTutti = signal('');
  protected readonly cigTutti = signal<number | null>(0);
  protected readonly motivoTutti = signal<MotivoCig | null>(null);
  private readonly bozze = signal<Record<string, Bozza>>({});
  protected readonly formato = formatoOre;
  protected readonly nome = nomePersona;
  protected readonly diverse = oreDiverse;
  protected readonly cigDiversa = cigDiversa;
  protected readonly motivo = etichettaMotivo;
  protected readonly senzaMotivo = motivoMancante;

  protected readonly persone = computed(() => this.vista()?.people ?? []);
  /** Persone con ore modificate qui oppure salvate ma non ancora inviate (escluse le confermate). */
  protected readonly daInviare = computed(() =>
    this.persone().filter((p) => {
      const r = this.riga(p.id);
      const b = this.bozze()[p.id];
      return !r?.confirmedAt && (p.siteId || r) && (b?.modificata || (r && !r.workerSentAt));
    }),
  );
  /**
   * Perché non si può inviare: qualcuno ha cassa integrazione senza motivo, o più di 24 ore tra lavoro e cassa
   * integrazione (il server le rifiuterebbe). Vuoto se si può.
   */
  protected readonly blocco = computed(() => {
    const bozze = this.daInviare().map((p) => this.bozza(p.id));
    if (bozze.some((b) => motivoMancante(b.cig, b.motivoCig))) {
      return 'manca il motivo della cassa integrazione';
    }
    return bozze.some((b) => oltreLaGiornata(b.ore, b.cig))
      ? 'ore lavorate e cassa integrazione oltre 24'
      : '';
  });

  constructor() {
    effect(() => {
      const g = this.giorno();
      untracked(() => void this.carica(g));
    });
  }

  protected riga(workerId: string): RigaOre | undefined {
    return this.vista()?.rows.find((r) => r.workerId === workerId && r.workDate === this.giorno());
  }

  protected bozza(workerId: string): Bozza {
    const r = this.riga(workerId);
    return (
      this.bozze()[workerId] ?? {
        ore: r ? (r.workerHours ?? r.managerHours) : null,
        attivita: r?.workerActivity ?? '',
        cig: r?.workerCigHours ?? 0,
        motivoCig: r?.workerCigReason ?? null,
        modificata: false,
      }
    );
  }

  protected modifica(workerId: string, cambio: Partial<Bozza>): void {
    this.bozze.update((b) => ({
      ...b,
      [workerId]: { ...this.bozza(workerId), ...cambio, modificata: true },
    }));
  }

  protected applicaATutti(): void {
    for (const p of this.persone()) {
      if ((p.siteId || this.riga(p.id)) && !this.riga(p.id)?.confirmedAt) {
        this.modifica(p.id, {
          ore: this.oreTutti(),
          attivita: this.attivitaTutti(),
          cig: this.cigTutti(),
          motivoCig: this.cigTutti() ? this.motivoTutti() : null,
        });
      }
    }
  }

  protected stato(r: RigaOre | undefined, b: Bozza): { icona: string; testo: string } {
    if (r?.confirmedAt) {
      return { icona: 'verified', testo: 'Confermate dal capocantiere' };
    }
    if (b.modificata) {
      return { icona: 'edit', testo: 'Modificate, da inviare' };
    }
    if (r?.workerSentAt) {
      return { icona: 'done', testo: 'Inviate al capocantiere' };
    }
    return { icona: 'schedule', testo: r ? 'Salvate, non ancora inviate' : 'Da segnare' };
  }

  protected async invia(): Promise<void> {
    const v = this.vista();
    if (!v) {
      return;
    }
    this.salvataggio.set(true);
    try {
      const nuove: RigaOre[] = [];
      for (const p of this.daInviare()) {
        const b = this.bozza(p.id);
        const siteId = this.riga(p.id)?.siteId ?? p.siteId;
        if (!siteId) {
          continue;
        }
        nuove.push(
          await this.service.salvaOperaio(p.id, siteId, this.giorno(), {
            workerHours: b.ore ?? 0,
            workerActivity: b.attivita,
            workerCigHours: b.cig || null,
            workerCigReason: b.motivoCig,
            send: true,
          }),
        );
      }
      const id = new Set(nuove.map((r) => r.id));
      this.vista.set({ ...v, rows: [...v.rows.filter((r) => !id.has(r.id)), ...nuove] });
      this.bozze.set({});
      this.snack.open(`Ore di ${nuove.length} persone inviate al capocantiere`, undefined, {
        duration: 3000,
      });
    } finally {
      this.salvataggio.set(false);
    }
  }

  private async carica(giorno: string): Promise<void> {
    try {
      const { vista, offline } = await this.service.load({ tipo: 'team' }, giorno, giorno);
      this.vista.set(vista);
      this.offline.set(offline);
      this.bozze.set({});
    } finally {
      this.caricamento.set(false);
    }
  }
}
