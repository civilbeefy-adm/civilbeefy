import { Component, OnInit, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSnackBar } from '@angular/material/snack-bar';
import { HttpErrorResponse } from '@angular/common/http';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { AllegatiComponent } from '../allegati/allegati.component';
import { ContaoreComponent, SceltaGiornoComponent, formatoOre } from './ore-comandi';
import { OreService, RigaOre, VistaOre, giornoIso, oreDiverse } from './ore.service';

const FORMATO_BREVE = new Intl.DateTimeFormat('it-IT', { weekday: 'short', day: 'numeric' });
const FORMATO_ORA = new Intl.DateTimeFormat('it-IT', { hour: '2-digit', minute: '2-digit' });

/**
 * «Le mie ore» (voce 1.12b), pensata per il telefono: giorno con le frecce, ore con − e +, lavorazione svolta,
 * stato dell'invio e «Invia al capocantiere». Le foto dell'attività (1.12d) si appendono alla riga del giorno.
 * Dopo la conferma del capocantiere la riga è in sola lettura.
 */
@Component({
  selector: 'app-mie-ore',
  imports: [
    AllegatiComponent,
    ContaoreComponent,
    FormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    SceltaGiornoComponent,
  ],
  template: `
    <div class="page stretta">
      <div class="page-header">
        <h1>Le mie ore</h1>
        @if (cantiere()) {
          <span class="subtitle">{{ cantiere() }}</span>
        }
      </div>

      @if (offline()) {
        <p class="avviso" role="status">
          <mat-icon aria-hidden="true">cloud_off</mat-icon>Sei offline: le ore restano sul telefono
          e partono appena torna la rete.
        </p>
      }

      @if (caricamento()) {
        <div class="scheda scheletro" aria-busy="true" aria-label="Caricamento delle ore"></div>
      } @else if (!vista()?.me) {
        <section class="vuoto">
          <mat-icon aria-hidden="true">badge</mat-icon>
          <h2>Il tuo utente non è collegato all'elenco personale</h2>
          <p>
            Chiedi all'ufficio di collegarti alla tua scheda: poi qui segnerai le ore di ogni
            giorno.
          </p>
        </section>
      } @else {
        <app-scelta-giorno [(giorno)]="giorno" [massimo]="oggi" />

        @if (!siteId()) {
          <section class="vuoto">
            <mat-icon aria-hidden="true">event_available</mat-icon>
            <h2>Non sei impegnato su un cantiere</h2>
            <p>Quando l'ufficio ti assegna a un cantiere, qui potrai segnare le ore.</p>
          </section>
        } @else {
          <section class="scheda" [class.confermata]="confermata()">
            <app-contaore
              class="ore"
              [grande]="true"
              etichetta="Ore lavorate"
              [disabilitato]="confermata()"
              [(valore)]="ore"
            />

            @if (riga(); as r) {
              @if (diverse()) {
                <p class="giallo" role="note">
                  <mat-icon aria-hidden="true">edit_note</mat-icon>
                  Il capocantiere ha segnato <strong>{{ formato(r.managerHours) }} h</strong> invece
                  di {{ formato(r.workerHours) }} h: contano le sue.
                </p>
              }
              @if (r.cigHours > 0) {
                <p class="nota">
                  <mat-icon aria-hidden="true">umbrella</mat-icon>Cassa integrazione:
                  {{ formato(r.cigHours) }} h
                </p>
              }
            }

            <mat-form-field class="attivita" subscriptSizing="dynamic">
              <mat-label>Cosa hai fatto oggi</mat-label>
              <textarea
                matInput
                rows="3"
                maxlength="2000"
                [disabled]="confermata()"
                [ngModel]="attivita()"
                (ngModelChange)="attivita.set($event)"
                placeholder="Es. casseri dei pilastri al piano primo"
                data-testid="worker-activity"
              ></textarea>
            </mat-form-field>

            <p class="stato" [class.ok]="stato().ok" role="status">
              <mat-icon aria-hidden="true">{{ stato().icona }}</mat-icon>{{ stato().testo }}
            </p>

            @if (!confermata()) {
              <div class="azioni">
                <button mat-button type="button" (click)="salva(false)" [disabled]="salvataggio()">
                  Salva senza inviare
                </button>
                <button
                  mat-flat-button
                  type="button"
                  (click)="salva(true)"
                  [disabled]="salvataggio() || !ore()"
                  data-testid="send-hours"
                >
                  <mat-icon>send</mat-icon>Invia al capocantiere
                </button>
              </div>
            }
          </section>

          @if (riga(); as r) {
            <section class="foto">
              <app-attachments entityType="work_hours" [entityId]="r.id" />
            </section>
          } @else {
            <p class="nota">Salva le ore per aggiungere le foto della lavorazione.</p>
          }
        }

        @if (settimana().length > 0) {
          <section class="settimana" aria-label="Ultimi sette giorni">
            <h2>Ultimi sette giorni</h2>
            <ul>
              @for (g of settimana(); track g.giorno) {
                <li>
                  <button
                    type="button"
                    (click)="giorno.set(g.giorno)"
                    [class.attivo]="g.giorno === giorno()"
                  >
                    <span class="quando">{{ g.etichetta }}</span>
                    <span class="quante" [class.giallo]="g.diverse">{{ g.ore }}</span>
                    <mat-icon aria-hidden="true">{{ g.icona }}</mat-icon>
                    <span class="sr-only">{{ g.stato }}</span>
                  </button>
                </li>
              }
            </ul>
          </section>
        }
      }
    </div>
  `,
  styles: `
    .stretta {
      max-width: 640px;
    }
    .avviso,
    .nota,
    .stato {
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
    .scheda {
      display: flex;
      flex-direction: column;
      align-items: stretch;
      gap: 16px;
      padding: 24px 20px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-extra-large);
      background: var(--mat-sys-surface);
    }
    .scheda.confermata {
      background: var(--mat-sys-surface-container-low);
    }
    .scheletro {
      height: 320px;
      background: var(--mat-sys-surface-container);
    }
    .ore {
      align-self: center;
    }
    .giallo {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 0;
      padding: 10px 14px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
      font: var(--mat-sys-body-medium);
    }
    .attivita {
      width: 100%;
    }
    .stato.ok {
      color: var(--mat-sys-primary);
    }
    .azioni {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      gap: 8px;
    }
    .foto {
      margin-top: 20px;
    }
    .settimana {
      margin-top: 28px;
    }
    .settimana h2 {
      font: var(--mat-sys-title-small);
      margin: 0 0 8px;
    }
    .settimana ul {
      display: grid;
      grid-template-columns: repeat(7, minmax(0, 1fr));
      gap: 6px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .settimana button {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 2px;
      width: 100%;
      padding: 8px 2px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface);
      color: inherit;
      cursor: pointer;
    }
    .settimana button.attivo {
      border-color: var(--mat-sys-primary);
      box-shadow: inset 0 0 0 1px var(--mat-sys-primary);
    }
    .settimana button:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 2px;
    }
    .quando {
      font: var(--mat-sys-label-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .quante {
      font: var(--mat-sys-title-small);
      font-variant-numeric: tabular-nums;
      padding: 0 6px;
      border-radius: var(--mat-sys-corner-small);
    }
    .quante.giallo {
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
    }
    .settimana mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
      color: var(--mat-sys-on-surface-variant);
    }
    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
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
export class MieOrePage implements OnInit {
  private readonly service = inject(OreService);
  private readonly snack = inject(MatSnackBar);
  private readonly profilo = inject(ProfiloService);

  protected readonly oggi = giornoIso();
  protected readonly giorno = signal(this.oggi);
  protected readonly vista = signal<VistaOre | null>(null);
  protected readonly caricamento = signal(true);
  protected readonly offline = signal(false);
  protected readonly salvataggio = signal(false);
  protected readonly ore = signal<number | null>(8);
  protected readonly attivita = signal('');
  protected readonly formato = formatoOre;

  /** Cantiere del giorno: quello della riga se c'è, altrimenti quello su cui la persona è impegnata. */
  protected readonly siteId = computed(
    () => this.riga()?.siteId ?? this.vista()?.me?.siteId ?? null,
  );
  protected readonly cantiere = computed(() => {
    const c = this.vista()?.sites.find((s) => s.id === this.siteId());
    return c ? `${c.code} · ${c.name}` : '';
  });
  protected readonly riga = computed<RigaOre | undefined>(() =>
    this.vista()?.rows.find((r) => r.workDate === this.giorno()),
  );
  protected readonly confermata = computed(() => !!this.riga()?.confirmedAt);
  protected readonly diverse = computed(() => {
    const r = this.riga();
    return !!r && oreDiverse(r);
  });
  protected readonly stato = computed(() => {
    const r = this.riga();
    if (r?.confirmedAt) {
      return { icona: 'verified', testo: 'Confermate dal capocantiere', ok: true };
    }
    if (r?.workerSentAt) {
      return {
        icona: 'done',
        testo: `Inviate al capocantiere alle ${FORMATO_ORA.format(new Date(r.workerSentAt))}`,
        ok: true,
      };
    }
    return r
      ? { icona: 'schedule', testo: 'Salvate, non ancora inviate', ok: false }
      : { icona: 'schedule', testo: 'Da segnare', ok: false };
  });
  protected readonly settimana = computed(() => {
    const v = this.vista();
    if (!v?.me) {
      return [];
    }
    return Array.from({ length: 7 }, (_, i) => {
      const giorno = giornoIso(this.oggi, i - 6);
      const r = v.rows.find((x) => x.workDate === giorno);
      const ore = r ? (r.managerHours ?? r.workerHours) : null;
      const [icona, stato] = r?.confirmedAt
        ? ['verified', 'confermate']
        : r?.workerSentAt
          ? ['done', 'inviate']
          : r
            ? ['schedule', 'non inviate']
            : ['remove', 'non segnate'];
      return {
        giorno,
        etichetta: FORMATO_BREVE.format(new Date(`${giorno}T12:00:00`)),
        ore: ore == null ? '–' : formatoOre(ore),
        diverse: !!r && oreDiverse(r),
        icona,
        stato,
      };
    });
  });

  constructor() {
    // Cambiando giorno il modulo riparte dai valori salvati (o da 8 ore per un giorno nuovo).
    effect(() => {
      const r = this.riga();
      untracked(() => {
        this.ore.set(r ? (r.workerHours ?? r.managerHours ?? 0) : 8);
        this.attivita.set(r?.workerActivity ?? '');
      });
    });
    // Un giorno fuori dagli ultimi sette si carica a parte.
    effect(() => {
      const g = this.giorno();
      untracked(() => {
        if (g < giornoIso(this.oggi, -6) && !this.vista()?.rows.some((r) => r.workDate === g)) {
          void this.carica(g, g);
        }
      });
    });
  }

  async ngOnInit(): Promise<void> {
    await this.profilo.load();
    await this.carica(giornoIso(this.oggi, -6), this.oggi);
  }

  protected async salva(invia: boolean): Promise<void> {
    const v = this.vista();
    const siteId = this.siteId();
    if (!v?.me || !siteId) {
      return;
    }
    this.salvataggio.set(true);
    try {
      const riga = await this.service.salvaOperaio(v.me.id, siteId, this.giorno(), {
        workerHours: this.ore(),
        workerActivity: this.attivita(),
        send: invia,
      });
      this.vista.set({ ...v, rows: [...v.rows.filter((r) => r.id !== riga.id), riga] });
      this.snack.open(invia ? 'Ore inviate al capocantiere' : 'Ore salvate', undefined, {
        duration: 2500,
      });
    } catch (e) {
      this.snack.open(
        e instanceof HttpErrorResponse ? 'Ore non salvate: riprova' : String(e),
        'OK',
      );
    } finally {
      this.salvataggio.set(false);
    }
  }

  private async carica(from: string, to: string): Promise<void> {
    try {
      const { vista, offline } = await this.service.load({ tipo: 'mine' }, from, to);
      const prima = this.vista();
      // Un periodo caricato a parte si aggiunge alle righe già presenti.
      const righe = prima
        ? [...prima.rows.filter((r) => r.workDate < from || r.workDate > to), ...vista.rows]
        : vista.rows;
      this.vista.set({ ...vista, rows: righe });
      this.offline.set(offline);
    } finally {
      this.caricamento.set(false);
    }
  }
}
