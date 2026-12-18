import { Component, OnDestroy, computed, inject, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { AvvisiService } from '../../shared/avvisi';
import { openConfirm } from '../../shared/dialogo-conferma';
import {
  ParteProposta,
  PropostaSmistamento,
  RapportiniService,
  Racconto,
  StatoRacconto,
} from './rapportini.service';
import { RegistratoreWav, SECONDI_MASSIMI } from './registratore-wav';

export interface DatiDialogoRacconti {
  siteId: string;
  date: string;
  racconti: Racconto[];
  /** Rilegge i racconti dal server (per vedere arrivare la trascrizione). */
  ricarica: () => Promise<Racconto[]>;
  /** Scrive la proposta (già corretta dall'utente) nelle lavorazioni e nelle note del rapportino. */
  aggiungi: (p: PropostaSmistamento) => Promise<void>;
}

const STATI: Record<StatoRacconto, { testo: string; icona: string }> = {
  recorded: { testo: 'Registrato, in attesa della trascrizione', icona: 'schedule' },
  transcribing: { testo: 'Trascrizione in corso', icona: 'hourglass_top' },
  ready: { testo: 'Pronto da smistare', icona: 'notes' },
  sorted: { testo: 'Aggiunto al rapportino', icona: 'task_alt' },
  failed: { testo: 'Trascrizione non riuscita', icona: 'error' },
};

function durata(secondi: number): string {
  const s = Math.max(0, Math.round(secondi));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * «Detta o scrivi tutto» (voce 1.13b): il capocantiere racconta la giornata a voce o per iscritto, l'IA trascrive e
 * propone come dividere il testo tra squadre e ditte; ogni parte della proposta si corregge e entra nel rapportino solo
 * con «Applica», una per una o tutte insieme (voce 4.5): mai scritture automatiche. La registrazione funziona anche
 * senza rete: parte con gli allegati.
 */
@Component({
  selector: 'app-racconti-dialog',
  imports: [
    FormsModule,
    NgTemplateOutlet,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressBarModule,
  ],
  template: `
    <h2 mat-dialog-title>Detta o scrivi tutto</h2>
    <mat-dialog-content>
      <p class="intro">
        Racconta la giornata come la diresti a voce: chi c'era e cosa ha fatto. Dopo potrai smistare
        il testo tra squadre e ditte e correggerlo prima di aggiungerlo.
      </p>

      <section class="registra" aria-label="Registrazione">
        <button
          type="button"
          class="microfono"
          [class.attivo]="registrando()"
          [disabled]="!supportato || salvataggio()"
          (click)="registrando() ? ferma() : avvia()"
          [attr.aria-label]="registrando() ? 'Ferma la registrazione' : 'Registra a voce'"
          [attr.aria-pressed]="registrando()"
          data-testid="dictation-mic"
        >
          <mat-icon aria-hidden="true">{{ registrando() ? 'stop' : 'mic' }}</mat-icon>
        </button>
        <div class="registra-testo">
          @if (registrando()) {
            <strong class="tempo" aria-live="off">{{ tempo() }}</strong>
            <span class="livello" aria-hidden="true"
              ><span [style.transform]="'scaleX(' + livello() + ')'"></span
            ></span>
            <span class="sotto">Tocca di nuovo per fermare (massimo {{ massimo }} minuti)</span>
          } @else if (audio()) {
            <strong>Registrazione pronta · {{ durataAudio() }}</strong>
            <span class="sotto">Salvala, poi la trascrizione arriva da sola.</span>
          } @else if (supportato) {
            <strong>Tocca per registrare</strong>
            <span class="sotto">Funziona anche senza rete: parte appena torna.</span>
          } @else {
            <strong>Registrazione non disponibile</strong>
            <span class="sotto"
              >Questo dispositivo non dà il microfono all'app: scrivi qui sotto.</span
            >
          }
        </div>
      </section>

      <mat-form-field subscriptSizing="dynamic" class="pieno">
        <mat-label>{{
          audio() ? 'Aggiunte scritte (facoltative)' : 'Oppure scrivi qui'
        }}</mat-label>
        <textarea
          matInput
          rows="4"
          maxlength="20000"
          [(ngModel)]="testo"
          placeholder="Es. La squadra di Rossi ha gettato il solaio del piano primo, Edilscavi ha finito lo scavo lato nord…"
          data-testid="dictation-text"
        ></textarea>
      </mat-form-field>
      <div class="azioni-nuovo">
        @if (audio()) {
          <button mat-button type="button" (click)="scarta()">
            <mat-icon>delete_outline</mat-icon>Scarta la registrazione
          </button>
        }
        <button
          mat-flat-button
          type="button"
          [disabled]="salvataggio() || registrando() || (!audio() && !testo.trim())"
          (click)="salva()"
          data-testid="dictation-save"
        >
          <mat-icon>save</mat-icon>Salva il racconto
        </button>
      </div>

      @if (racconti().length) {
        <h3 class="titolo-elenco">Racconti di questo giorno</h3>
      }
      @for (r of racconti(); track r.id) {
        <article class="racconto" [class.fatto]="r.status === 'sorted'">
          <header>
            <span class="stato" [class.errore]="r.status === 'failed'" role="status">
              <mat-icon aria-hidden="true">{{ stati[r.status].icona }}</mat-icon>{{
                stati[r.status].testo
              }}
            </span>
            <span class="chi">
              {{ r.createdByName || '' }}
              @if (r.hasAudio && r.durationSeconds) {
                · a voce, {{ durataDi(r.durationSeconds) }}
              }
            </span>
          </header>
          @if (r.status === 'transcribing' || r.status === 'recorded') {
            <mat-progress-bar mode="indeterminate" aria-label="Trascrizione in corso" />
          }
          @if (r.status === 'failed' && r.error) {
            <p class="errore-testo">{{ r.error }}</p>
          }
          @if (ascolto()[r.id]; as url) {
            <audio controls [src]="url" class="ascolta"></audio>
          }

          @if (r.status !== 'recorded' && r.status !== 'transcribing') {
            <mat-form-field subscriptSizing="dynamic" class="pieno">
              <mat-label>Testo</mat-label>
              <textarea
                matInput
                rows="4"
                maxlength="20000"
                [ngModel]="r.text"
                (change)="correggi(r, $event)"
              ></textarea>
            </mat-form-field>
          }

          <div class="azioni-racconto">
            @if (r.hasAudio && !ascolto()[r.id]) {
              <button mat-button type="button" (click)="ascolta(r)">
                <mat-icon>play_arrow</mat-icon>Ascolta
              </button>
            }
            @if (r.hasAudio && (r.status === 'failed' || r.status === 'recorded')) {
              <button mat-button type="button" [disabled]="lavoro()" (click)="trascrivi(r)">
                <mat-icon>refresh</mat-icon>Trascrivi di nuovo
              </button>
            }
            @if (r.text && r.status !== 'sorted') {
              <button
                mat-stroked-button
                type="button"
                [disabled]="lavoro()"
                (click)="smista(r)"
                data-testid="dictation-sort"
              >
                <mat-icon>call_split</mat-icon>Smista tra le ditte
              </button>
            }
            <span class="spazio"></span>
            <button
              mat-icon-button
              type="button"
              (click)="elimina(r)"
              aria-label="Elimina il racconto"
            >
              <mat-icon>delete_outline</mat-icon>
            </button>
          </div>

          @if (r.proposal && r.status === 'ready' && proposte()[r.id]; as p) {
            <section class="proposta" aria-label="Proposte da applicare">
              <h4>Proposte: correggi e applica</h4>
              <p class="nota-proposte">Niente entra nel rapportino finché non premi «Applica».</p>
              @for (parte of p.groups; track parte.kind + parte.key) {
                <div class="parte" [class.applicata]="applicata(r, chiaveGruppo(parte))">
                  <mat-form-field subscriptSizing="dynamic" class="pieno">
                    <mat-label>{{ parte.label }}</mat-label>
                    <textarea
                      matInput
                      rows="2"
                      maxlength="4000"
                      [disabled]="applicata(r, chiaveGruppo(parte))"
                      [(ngModel)]="parte.text"
                    ></textarea>
                    @if (parte.uncertain) {
                      <mat-hint>L'IA non è sicura che sia di questo gruppo: controlla.</mat-hint>
                    }
                  </mat-form-field>
                  <ng-container
                    *ngTemplateOutlet="
                      applica;
                      context: { r: r, p: p, chiave: chiaveGruppo(parte), testo: parte.text }
                    "
                  />
                </div>
              }
              @if (p.notes !== null) {
                <div class="parte" [class.applicata]="applicata(r, 'notes')">
                  <mat-form-field subscriptSizing="dynamic" class="pieno">
                    <mat-label>Note del giorno</mat-label>
                    <textarea
                      matInput
                      rows="2"
                      maxlength="4000"
                      [disabled]="applicata(r, 'notes')"
                      [(ngModel)]="p.notes"
                    ></textarea>
                  </mat-form-field>
                  <ng-container
                    *ngTemplateOutlet="
                      applica;
                      context: { r: r, p: p, chiave: 'notes', testo: p.notes }
                    "
                  />
                </div>
              }
              @if (p.unassigned) {
                <div class="parte" [class.applicata]="applicata(r, 'unassigned')">
                  <mat-form-field subscriptSizing="dynamic" class="pieno">
                    <mat-label>Non assegnato a nessun gruppo (va nelle note)</mat-label>
                    <textarea
                      matInput
                      rows="2"
                      maxlength="4000"
                      [disabled]="applicata(r, 'unassigned')"
                      [(ngModel)]="p.unassigned"
                    ></textarea>
                  </mat-form-field>
                  <ng-container
                    *ngTemplateOutlet="
                      applica;
                      context: { r: r, p: p, chiave: 'unassigned', testo: p.unassigned }
                    "
                  />
                </div>
              }
              @if (daApplicare(r, p).length > 1) {
                <button
                  mat-flat-button
                  type="button"
                  class="applica-tutte"
                  [disabled]="lavoro()"
                  (click)="applicaTutte(r, p)"
                  data-testid="dictation-add"
                >
                  <mat-icon>done_all</mat-icon>Applica tutte e {{ daApplicare(r, p).length }}
                </button>
              }
            </section>
          }
        </article>
      }
    </mat-dialog-content>
    <ng-template #applica let-r="r" let-p="p" let-chiave="chiave" let-testo="testo">
      <div class="applica">
        @if (applicata(r, chiave)) {
          <span class="fatto" role="status"
            ><mat-icon aria-hidden="true">check</mat-icon>Applicata</span
          >
        } @else {
          <button
            mat-stroked-button
            type="button"
            [disabled]="lavoro() || !testo?.trim()"
            (click)="applicaUna(r, p, chiave)"
            [attr.data-testid]="'dictation-apply-' + chiave"
          >
            Applica
          </button>
        }
      </div>
    </ng-template>
    <mat-dialog-actions align="end">
      <button mat-button mat-dialog-close>Chiudi</button>
    </mat-dialog-actions>
  `,
  styles: `
    .intro {
      margin: 0 0 16px;
      color: var(--mat-sys-on-surface-variant);
    }
    .registra {
      display: flex;
      align-items: center;
      gap: 20px;
      padding: 16px;
      margin-bottom: 16px;
      border-radius: var(--mat-sys-corner-extra-large);
      background: var(--mat-sys-surface-container);
    }
    .microfono {
      flex: none;
      display: grid;
      place-items: center;
      width: 72px;
      height: 72px;
      border: none;
      border-radius: 50%;
      background: var(--mat-sys-primary);
      color: var(--mat-sys-on-primary);
      cursor: pointer;
      box-shadow: var(--mat-sys-level2);
      transition: transform 120ms ease;
    }
    .microfono:active {
      transform: scale(0.96);
    }
    .microfono:focus-visible {
      outline: 3px solid var(--mat-sys-primary);
      outline-offset: 3px;
    }
    .microfono:disabled {
      background: var(--mat-sys-surface-container-highest);
      color: var(--mat-sys-on-surface-variant);
      box-shadow: none;
      cursor: default;
    }
    .microfono.attivo {
      background: var(--mat-sys-error);
      color: var(--mat-sys-on-error);
    }
    .microfono mat-icon {
      font-size: 36px;
      width: 36px;
      height: 36px;
    }
    .registra-testo {
      display: flex;
      flex-direction: column;
      gap: 4px;
      min-width: 0;
      flex: 1;
    }
    .tempo {
      font: var(--mat-sys-headline-small);
      font-variant-numeric: tabular-nums;
    }
    .livello {
      display: block;
      height: 6px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-surface-container-highest);
      overflow: hidden;
    }
    .livello span {
      display: block;
      height: 100%;
      background: var(--mat-sys-primary);
      transform-origin: left;
      transition: transform 120ms linear;
    }
    .sotto,
    .chi {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .pieno {
      width: 100%;
      margin-top: 8px;
    }
    .azioni-nuovo,
    .azioni-racconto {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: flex-end;
      gap: 8px;
      margin-top: 8px;
    }
    .spazio {
      flex: 1;
    }
    .titolo-elenco {
      font: var(--mat-sys-title-small);
      margin: 24px 0 8px;
    }
    .racconto {
      padding: 12px 16px;
      margin-bottom: 12px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-left: 4px solid var(--mat-sys-primary);
      border-radius: var(--mat-sys-corner-medium);
    }
    .racconto.fatto {
      border-left-color: var(--mat-sys-outline);
      background: var(--mat-sys-surface-container-low);
    }
    .racconto header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 12px;
      margin-bottom: 8px;
    }
    .stato {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font: var(--mat-sys-label-large);
    }
    .stato mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
    .stato.errore,
    .errore-testo {
      color: var(--mat-sys-error);
    }
    .errore-testo {
      margin: 4px 0;
      font: var(--mat-sys-body-medium);
    }
    .ascolta {
      width: 100%;
      margin-top: 8px;
    }
    .proposta {
      margin-top: 12px;
      padding: 12px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .proposta h4 {
      font: var(--mat-sys-title-small);
      margin: 0;
    }
    .nota-proposte {
      margin: 0 0 8px;
      font: var(--mat-sys-body-small);
    }
    .parte {
      margin-top: 8px;
    }
    .applica {
      display: flex;
      justify-content: flex-end;
      margin-top: 4px;
    }
    .applica button,
    .applica-tutte {
      min-height: 44px;
    }
    .applica-tutte {
      width: 100%;
      margin-top: 12px;
    }
    .fatto {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      min-height: 44px;
      font: var(--mat-sys-label-large);
    }
    @media (max-width: 600px) {
      .registra {
        gap: 14px;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .microfono,
      .livello span {
        transition: none;
      }
    }
  `,
})
export class RaccontiDialog implements OnDestroy {
  private readonly data = inject<DatiDialogoRacconti>(MAT_DIALOG_DATA);
  private readonly service = inject(RapportiniService);
  private readonly dialog = inject(MatDialog);
  private readonly avvisi = inject(AvvisiService);

  protected readonly stati = STATI;
  protected readonly massimo = SECONDI_MASSIMI / 60;
  protected readonly supportato = RegistratoreWav.supportato();
  protected readonly durataDi = durata;

  protected readonly racconti = signal<Racconto[]>(this.ordina(this.data.racconti));
  protected readonly registrando = signal(false);
  protected readonly secondi = signal(0);
  protected readonly livello = signal(0);
  protected readonly audio = signal<{ blob: Blob; secondi: number } | null>(null);
  protected readonly salvataggio = signal(false);
  protected readonly lavoro = signal(false);
  protected readonly ascolto = signal<Record<string, string>>({});
  /** Copie modificabili delle proposte (si correggono prima di aggiungerle). */
  protected readonly proposte = signal<Record<string, PropostaSmistamento>>(
    this.copie(this.data.racconti),
  );
  /** Parti delle proposte già applicate al rapportino, per racconto. */
  protected readonly applicate = signal<Record<string, string[]>>({});
  protected readonly tempo = computed(() => durata(this.secondi()));
  protected readonly durataAudio = computed(() => durata(this.audio()?.secondi ?? 0));
  protected testo = '';

  private registratore: RegistratoreWav | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private attesa: ReturnType<typeof setTimeout> | null = null;
  private giri = 0;

  constructor() {
    this.aspettaTrascrizioni();
  }

  ngOnDestroy(): void {
    this.fermaTimer();
    this.registratore?.annulla();
    if (this.attesa) {
      clearTimeout(this.attesa);
    }
    Object.values(this.ascolto()).forEach((u) => URL.revokeObjectURL(u));
  }

  protected async avvia(): Promise<void> {
    this.audio.set(null);
    const r = new RegistratoreWav();
    try {
      await r.avvia();
    } catch {
      this.avvisi.avvisa(
        'Microfono non disponibile: consenti il microfono all’app o scrivi il racconto',
      );
      return;
    }
    this.registratore = r;
    this.registrando.set(true);
    this.timer = setInterval(() => {
      this.secondi.set(r.secondi);
      this.livello.set(r.livello);
      if (r.secondi >= SECONDI_MASSIMI) {
        void this.ferma();
      }
    }, 200);
  }

  protected async ferma(): Promise<void> {
    const r = this.registratore;
    if (!r) {
      return;
    }
    const secondi = r.secondi;
    this.fermaTimer();
    this.registratore = null;
    this.registrando.set(false);
    const blob = await r.ferma();
    this.audio.set(secondi >= 1 ? { blob, secondi } : null);
  }

  protected scarta(): void {
    this.audio.set(null);
  }

  protected async salva(): Promise<void> {
    this.salvataggio.set(true);
    try {
      const nuovo = await this.service.nuovoRacconto(
        this.data.siteId,
        this.data.date,
        this.testo,
        this.audio(),
      );
      this.racconti.update((l) => this.ordina([nuovo, ...l]));
      this.audio.set(null);
      this.testo = '';
      this.giri = 0;
      this.aspettaTrascrizioni();
    } finally {
      this.salvataggio.set(false);
    }
  }

  protected async correggi(r: Racconto, evento: Event): Promise<void> {
    const testo = (evento.target as HTMLTextAreaElement).value;
    if (testo.trim() === (r.text ?? '').trim()) {
      return;
    }
    this.sostituisci(await this.service.aggiornaRacconto(r, testo));
  }

  protected async ascolta(r: Racconto): Promise<void> {
    try {
      const blob = await this.service.audio(r);
      if (!blob) {
        throw new Error();
      }
      this.ascolto.update((a) => ({ ...a, [r.id]: URL.createObjectURL(blob) }));
    } catch {
      this.avvisi.avvisa('Audio non disponibile: serve la rete');
    }
  }

  protected async trascrivi(r: Racconto): Promise<void> {
    await this.lavora(async () => this.sostituisci(await this.service.trascrivi(r)));
  }

  protected async smista(r: Racconto): Promise<void> {
    await this.lavora(async () => this.sostituisci(await this.service.smista(r, r.text ?? '')));
  }

  protected chiaveGruppo(parte: ParteProposta): string {
    return `g:${parte.kind}|${parte.key}`;
  }

  protected applicata(r: Racconto, chiave: string): boolean {
    return this.applicate()[r.id]?.includes(chiave) ?? false;
  }

  /** Parti della proposta con un testo e non ancora applicate. */
  protected daApplicare(r: Racconto, p: PropostaSmistamento): string[] {
    return chiaviProposta(p).filter((c) => !this.applicata(r, c));
  }

  protected async applicaUna(r: Racconto, p: PropostaSmistamento, chiave: string): Promise<void> {
    await this.applica(r, p, [chiave]);
  }

  protected async applicaTutte(r: Racconto, p: PropostaSmistamento): Promise<void> {
    await this.applica(r, p, this.daApplicare(r, p));
  }

  private async applica(r: Racconto, p: PropostaSmistamento, chiavi: string[]): Promise<void> {
    if (!chiavi.length) {
      return;
    }
    await this.lavora(async () => {
      await this.data.aggiungi(parteDi(p, chiavi));
      this.applicate.update((a) => ({ ...a, [r.id]: [...(a[r.id] ?? []), ...chiavi] }));
      if (this.daApplicare(r, p).length) {
        this.avvisi.avvisa(
          chiavi.length === 1 ? 'Applicata al rapportino' : 'Applicate al rapportino',
        );
        return;
      }
      // Tutte le parti applicate: il racconto è smistato.
      this.sostituisci(await this.service.aggiornaRacconto(r, r.text, 'sorted'));
      this.avvisi.avvisa('Racconto aggiunto al rapportino: controlla e chiudi');
    });
  }

  protected async elimina(r: Racconto): Promise<void> {
    const ok = await openConfirm(this.dialog, {
      title: 'Eliminare il racconto?',
      message:
        r.status === 'sorted'
          ? 'Quello che hai già aggiunto al rapportino resta. Si cancellano il testo e l’audio.'
          : 'Si cancellano il testo e l’audio.',
      confirm: 'Elimina',
    });
    if (ok) {
      await this.service.eliminaRacconto(r);
      this.racconti.update((l) => l.filter((x) => x.id !== r.id));
    }
  }

  private async lavora(azione: () => Promise<void>): Promise<void> {
    this.lavoro.set(true);
    try {
      await azione();
    } catch (e) {
      const stato = (e as { status?: number }).status;
      this.avvisi.avvisa(
        stato === 0 || stato === undefined
          ? 'Serve la rete per usare l’IA: riprova quando torna'
          : stato === 429
            ? 'Troppe richieste all’IA in poco tempo: riprova tra un minuto'
            : 'L’IA non ha risposto: riprova, oppure scrivi a mano nelle lavorazioni',
      );
    } finally {
      this.lavoro.set(false);
    }
  }

  private sostituisci(r: Racconto): void {
    this.racconti.update((l) => this.ordina([r, ...l.filter((x) => x.id !== r.id)]));
    if (r.proposal) {
      this.proposte.update((p) => ({ ...p, [r.id]: structuredClone(r.proposal!) }));
    }
  }

  /** Finché c'è una trascrizione in corso, rilegge ogni 5 secondi (al massimo per 3 minuti). */
  private aspettaTrascrizioni(): void {
    const inAttesa = () =>
      this.racconti().some((r) => r.status === 'recorded' || r.status === 'transcribing');
    if (!inAttesa() || this.giri > 36 || this.attesa) {
      return;
    }
    this.attesa = setTimeout(async () => {
      this.attesa = null;
      this.giri++;
      try {
        const nuovi = await this.data.ricarica();
        const proposte = this.copie(nuovi);
        this.racconti.set(this.ordina(nuovi));
        this.proposte.update((p) => ({ ...proposte, ...p }));
      } catch {
        // offline: si riprova al giro dopo
      }
      this.aspettaTrascrizioni();
    }, 5000);
  }

  private copie(racconti: Racconto[]): Record<string, PropostaSmistamento> {
    return Object.fromEntries(
      racconti.filter((r) => r.proposal).map((r) => [r.id, structuredClone(r.proposal!)]),
    );
  }

  private ordina(racconti: Racconto[]): Racconto[] {
    return [...racconti].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  private fermaTimer(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}

/** Chiavi delle parti di una proposta che hanno un testo: un gruppo, le note e il testo non assegnato. */
export function chiaviProposta(p: PropostaSmistamento): string[] {
  return [
    ...p.groups.filter((g) => g.text.trim()).map((g) => `g:${g.kind}|${g.key}`),
    ...(p.notes?.trim() ? ['notes'] : []),
    ...(p.unassigned?.trim() ? ['unassigned'] : []),
  ];
}

/** La parte della proposta da applicare: solo i gruppi, le note e il testo non assegnato scelti. */
export function parteDi(p: PropostaSmistamento, chiavi: string[]): PropostaSmistamento {
  const scelte = new Set(chiavi);
  return {
    groups: p.groups.filter((g) => scelte.has(`g:${g.kind}|${g.key}`)),
    notes: scelte.has('notes') ? p.notes : null,
    unassigned: scelte.has('unassigned') ? p.unassigned : null,
  };
}
