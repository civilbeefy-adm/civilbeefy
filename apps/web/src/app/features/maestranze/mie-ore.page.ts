import { Component, OnInit, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { HttpErrorResponse } from '@angular/common/http';
import { AllegatiService } from '../../core/allegati/allegati.service';
import { ProfiloService } from '../../core/profilo/profilo.service';
import {
  CompitiService,
  ENTITA_FOTO_COMPITI,
  ENTITA_FOTO_ESITI,
  MieiCompiti,
  MioCompito,
  idEsito,
  linkMappa,
} from '../rapportini/compiti.service';
import { DatiDialogoFoto, FotoDialog } from '../rapportini/foto.dialog';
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
  oreDiverse,
} from './ore.service';

const FORMATO_BREVE = new Intl.DateTimeFormat('it-IT', { weekday: 'short', day: 'numeric' });
const FORMATO_ORA = new Intl.DateTimeFormat('it-IT', { hour: '2-digit', minute: '2-digit' });

/**
 * «Le mie ore» (voce 1.12b), pensata per il telefono: giorno con le frecce, ore con − e +, lavorazione svolta,
 * stato dell'invio e «Invia al capocantiere». Le foto dell'attività (1.12d) si appendono alla riga del giorno.
 * Dopo la conferma del capocantiere la riga è in sola lettura. In cima i compiti della lista da fare (voce 1.13c):
 * chi li ha ricevuti segna «Fatto» o «Non fatto» con una nota e le foto; per i compiti della squadra lo segna solo
 * il caposquadra.
 */
@Component({
  selector: 'app-mie-ore',
  imports: [
    AllegatiComponent,
    CassaIntegrazioneComponent,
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

        @if (compiti().length) {
          <section class="compiti" aria-labelledby="t-compiti">
            <h2 id="t-compiti">
              {{ compiti().length === 1 ? 'Il compito' : 'I compiti' }} del giorno
            </h2>
            @for (m of compiti(); track m.task.id) {
              <article
                class="compito"
                [class.fatto]="esitoDi(m)?.done"
                [class.no]="esitoDi(m)?.done === false"
              >
                <h3>{{ m.task.title }}</h3>
                @if (m.task.dueDate < giorno()) {
                  <p class="ritardo">
                    <mat-icon aria-hidden="true">history</mat-icon>Rimasto dai giorni prima
                  </p>
                }
                @if (m.task.details) {
                  <p class="dettagli">{{ m.task.details }}</p>
                }
                @if (m.task.equipment.length) {
                  <p class="riga">
                    <mat-icon aria-hidden="true">construction</mat-icon>{{ attrezzi(m) }}
                  </p>
                }
                @if (mappa(m); as url) {
                  <p class="riga">
                    <mat-icon aria-hidden="true">location_on</mat-icon
                    ><a [href]="url" target="_blank" rel="noopener">Apri la posizione</a>
                  </p>
                }
                @if (perSquadra(m) && !m.canReport) {
                  <p class="riga sotto">
                    <mat-icon aria-hidden="true">groups</mat-icon>Compito della squadra: lo segna il
                    caposquadra
                  </p>
                }
                @if (esitoDi(m) ?? esitoSquadra(m); as e) {
                  <p class="esito" role="status">
                    <mat-icon aria-hidden="true">{{ e.done ? 'check_circle' : 'cancel' }}</mat-icon>
                    {{ e.done ? 'Fatto' : 'Non fatto'
                    }}{{ e.workerId !== io() ? ' (segnato da ' + e.workerName + ')' : ''
                    }}{{ e.note ? ': ' + e.note : '' }}
                  </p>
                }
                @if (m.canReport) {
                  <mat-form-field subscriptSizing="dynamic" class="nota-esito">
                    <mat-label>Nota (facoltativa)</mat-label>
                    <input
                      matInput
                      maxlength="1000"
                      [ngModel]="note()[m.task.id] ?? esitoDi(m)?.note ?? ''"
                      (ngModelChange)="scriviNota(m, $event)"
                      placeholder="Es. manca il materiale, finito alle 15"
                    />
                  </mat-form-field>
                }
                <div class="azioni-compito">
                  <button mat-button type="button" (click)="fotoCompito(m)">
                    <mat-icon>photo_library</mat-icon>Foto
                  </button>
                  @if (m.canReport && esitoDi(m)) {
                    <button mat-button type="button" (click)="fotoEsito(m)">
                      <mat-icon>add_a_photo</mat-icon>Foto del lavoro
                    </button>
                  }
                  <span class="spazio"></span>
                  @if (m.canReport) {
                    <button
                      mat-stroked-button
                      type="button"
                      [class.scelto]="esitoDi(m)?.done === false"
                      [attr.aria-pressed]="esitoDi(m)?.done === false"
                      (click)="segna(m, false)"
                    >
                      Non fatto
                    </button>
                    <button
                      mat-flat-button
                      type="button"
                      [attr.aria-pressed]="!!esitoDi(m)?.done"
                      (click)="segna(m, true)"
                      data-testid="task-outcome-done"
                    >
                      <mat-icon>{{ esitoDi(m)?.done ? 'check_circle' : 'task_alt' }}</mat-icon>Fatto
                    </button>
                  }
                </div>
              </article>
            }
          </section>
        }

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
            }

            <app-cassa-integrazione
              class="cig"
              [disabilitato]="confermata()"
              [(ore)]="cig"
              [(motivo)]="motivoCig"
            />

            @if (riga(); as r) {
              @if (cigCambiata()) {
                <p class="giallo" role="note">
                  <mat-icon aria-hidden="true">edit_note</mat-icon>
                  <span
                    >Il capocantiere ha segnato
                    <strong
                      >{{ formato(r.cigHours) }} h di cassa integrazione{{
                        r.cigHours ? ' (' + motivo(r.cigReason) + ')' : ''
                      }}</strong
                    >: conta la sua.</span
                  >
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

            @if (troppe()) {
              <p class="manca" role="alert">
                <mat-icon aria-hidden="true">error_outline</mat-icon>Ore lavorate e cassa
                integrazione insieme non superano 24
              </p>
            }

            <p class="stato" [class.ok]="stato().ok" role="status">
              <mat-icon aria-hidden="true">{{ stato().icona }}</mat-icon>{{ stato().testo }}
            </p>

            @if (!confermata()) {
              <div class="azioni">
                <button
                  mat-button
                  type="button"
                  (click)="salva(false)"
                  [disabled]="salvataggio() || senzaMotivo() || troppe()"
                >
                  Salva senza inviare
                </button>
                <button
                  mat-flat-button
                  type="button"
                  (click)="salva(true)"
                  [disabled]="salvataggio() || (!ore() && !cig()) || senzaMotivo() || troppe()"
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
    .compiti {
      margin-bottom: 20px;
    }
    .compiti h2 {
      font: var(--mat-sys-title-medium);
      margin: 0 0 10px;
    }
    .compito {
      padding: 14px 16px 8px;
      margin-bottom: 10px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-left: 4px solid var(--mat-sys-outline);
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface);
    }
    .compito.fatto {
      border-left-color: var(--mat-sys-primary);
      background: var(--mat-sys-surface-container-low);
    }
    .compito.no {
      border-left-color: var(--mat-sys-error);
    }
    .compito h3 {
      font: var(--mat-sys-title-medium);
      margin: 0 0 6px;
    }
    .compito p {
      margin: 0 0 6px;
      font: var(--mat-sys-body-medium);
    }
    .dettagli {
      white-space: pre-line;
    }
    .riga,
    .ritardo,
    .esito {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .riga mat-icon,
    .ritardo mat-icon,
    .esito mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
      color: var(--mat-sys-on-surface-variant);
    }
    .riga a {
      color: var(--mat-sys-primary);
    }
    .ritardo {
      color: var(--mat-sys-error);
    }
    .ritardo mat-icon {
      color: inherit;
    }
    .compito.fatto .esito mat-icon {
      color: var(--mat-sys-primary);
    }
    .compito.no .esito mat-icon {
      color: var(--mat-sys-error);
    }
    .nota-esito {
      width: 100%;
      margin-top: 4px;
    }
    .azioni-compito {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      padding: 6px 0;
    }
    .azioni-compito .spazio {
      flex: 1;
    }
    .azioni-compito .scelto {
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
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
    .cig {
      padding-top: 12px;
      border-top: 1px solid var(--mat-sys-outline-variant);
    }
    .manca {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 0;
      font: var(--mat-sys-body-medium);
      color: var(--mat-sys-error);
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
  private readonly compitiService = inject(CompitiService);
  private readonly allegati = inject(AllegatiService);
  private readonly dialog = inject(MatDialog);

  protected readonly miei = signal<MieiCompiti | null>(null);
  protected readonly note = signal<Record<string, string>>({});
  protected readonly compiti = computed(() => this.miei()?.tasks ?? []);
  protected readonly io = computed(() => this.miei()?.workerId ?? null);

  protected readonly oggi = giornoIso();
  protected readonly giorno = signal(this.oggi);
  protected readonly vista = signal<VistaOre | null>(null);
  protected readonly caricamento = signal(true);
  protected readonly offline = signal(false);
  protected readonly salvataggio = signal(false);
  protected readonly ore = signal<number | null>(8);
  protected readonly attivita = signal('');
  protected readonly cig = signal<number | null>(0);
  protected readonly motivoCig = signal<MotivoCig | null>(null);
  protected readonly senzaMotivo = computed(() => motivoMancante(this.cig(), this.motivoCig()));
  protected readonly troppe = computed(() => oltreLaGiornata(this.ore(), this.cig()));
  protected readonly formato = formatoOre;
  protected readonly motivo = etichettaMotivo;

  /** Cantiere del giorno: quello della riga se c'è, altrimenti quello su cui la persona è impegnata. */
  protected readonly siteId = computed(
    () => this.riga()?.siteId ?? this.vista()?.me?.siteId ?? null,
  );
  protected readonly cantiere = computed(() => {
    const c = this.vista()?.sites.find((s) => s.id === this.siteId());
    return c ? `${c.code ? c.code + ' · ' : ''}${c.name}` : '';
  });
  protected readonly riga = computed<RigaOre | undefined>(() =>
    this.vista()?.rows.find((r) => r.workDate === this.giorno()),
  );
  protected readonly confermata = computed(() => !!this.riga()?.confirmedAt);
  protected readonly diverse = computed(() => {
    const r = this.riga();
    return !!r && oreDiverse(r);
  });
  /** Il capocantiere ha cambiato la cassa integrazione proposta, o l'ha segnata lui. */
  protected readonly cigCambiata = computed(() => {
    const r = this.riga();
    return (
      !!r && (cigDiversa(r) || (r.cigHours != null && r.workerCigHours == null && r.cigHours > 0))
    );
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
        this.cig.set(r?.workerCigHours ?? 0);
        this.motivoCig.set(r?.workerCigReason ?? null);
      });
    });
    effect(() => {
      const g = this.giorno();
      untracked(() => void this.caricaCompiti(g));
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
        workerCigHours: this.cig() || null,
        workerCigReason: this.motivoCig(),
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

  protected esitoDi(m: MioCompito) {
    return m.task.outcomes.find((e) => e.workerId === this.io());
  }

  /** Per chi non è caposquadra: l'esito che il caposquadra ha segnato per la squadra. */
  protected esitoSquadra(m: MioCompito) {
    return this.perSquadra(m) ? m.task.outcomes[0] : undefined;
  }

  protected perSquadra(m: MioCompito): boolean {
    const io = this.io();
    return !!io && !m.task.assigneeWorkers.includes(io);
  }

  protected attrezzi(m: MioCompito): string {
    return m.task.equipment.map((a) => a.name).join(', ');
  }

  protected mappa(m: MioCompito): string | null {
    return linkMappa(m.task);
  }

  protected scriviNota(m: MioCompito, testo: string): void {
    this.note.update((n) => ({ ...n, [m.task.id]: testo }));
  }

  protected async segna(m: MioCompito, fatto: boolean): Promise<void> {
    const me = this.vista()?.me;
    const io = this.io();
    if (!io) {
      return;
    }
    const nota = this.note()[m.task.id] ?? this.esitoDi(m)?.note ?? null;
    const nome = me ? `${me.firstName} ${me.lastName}`.trim() : '';
    const e = await this.compitiService.esito(m.task, io, nome, fatto, nota);
    this.miei.update((x) =>
      x
        ? {
            ...x,
            tasks: x.tasks.map((t) =>
              t.task.id === m.task.id
                ? {
                    ...t,
                    task: {
                      ...t.task,
                      outcomes: [...t.task.outcomes.filter((o) => o.id !== e.id), e],
                    },
                  }
                : t,
            ),
          }
        : x,
    );
    this.snack.open(fatto ? 'Segnato come fatto' : 'Segnato come non fatto', undefined, {
      duration: 2500,
    });
  }

  protected fotoCompito(m: MioCompito): void {
    this.apriFoto({
      titolo: 'Foto del compito',
      sottotitolo: m.task.title,
      entityType: ENTITA_FOTO_COMPITI,
      entityId: m.task.id,
    });
  }

  protected async fotoEsito(m: MioCompito): Promise<void> {
    const io = this.io();
    if (!io) {
      return;
    }
    this.apriFoto({
      titolo: 'Foto del lavoro fatto',
      sottotitolo: m.task.title,
      entityType: ENTITA_FOTO_ESITI,
      entityId: await idEsito(m.task.id, io),
    });
  }

  /** L'elenco degli allegati è uno solo: chiusa la finestra, tornano le foto delle ore del giorno. */
  private apriFoto(data: DatiDialogoFoto): void {
    this.dialog
      .open(FotoDialog, { data, width: '560px', maxWidth: '100vw' })
      .afterClosed()
      .subscribe(() => {
        const r = this.riga();
        if (r) {
          void this.allegati.load('work_hours', r.id);
        }
      });
  }

  private async caricaCompiti(giorno: string): Promise<void> {
    try {
      const { miei } = await this.compitiService.miei(giorno);
      if (this.giorno() === giorno) {
        this.miei.set(miei);
        this.note.set({});
      }
    } catch {
      // senza permesso o senza copia salvata: niente compiti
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
