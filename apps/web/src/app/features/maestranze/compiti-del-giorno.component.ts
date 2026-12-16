import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSnackBar } from '@angular/material/snack-bar';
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

/**
 * I compiti del giorno della lista da fare (voce 1.13c), in «Gestione squadre» sopra la squadra (voce 1.12r): chi li
 * ha ricevuti segna «Fatto» o «Non fatto» con una nota e le foto; per i compiti della squadra lo segna solo il
 * caposquadra. Senza compiti non mostra nulla.
 */
@Component({
  selector: 'app-compiti-del-giorno',
  imports: [FormsModule, MatButtonModule, MatFormFieldModule, MatIconModule, MatInputModule],
  template: `
    @if (compiti().length) {
      <section class="compiti" aria-labelledby="t-compiti">
        <h2 id="t-compiti">{{ compiti().length === 1 ? 'Il compito' : 'I compiti' }} del giorno</h2>
        <div class="griglia">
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
        </div>
      </section>
    }
  `,
  styles: `
    .compiti {
      margin-bottom: 20px;
    }
    .compiti h2 {
      font: var(--mat-sys-title-medium);
      margin: 0 0 10px;
    }
    .griglia {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
      gap: 12px;
    }
    .compito {
      padding: 14px 16px 8px;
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
  `,
})
export class CompitiDelGiornoComponent {
  private readonly compitiService = inject(CompitiService);
  private readonly snack = inject(MatSnackBar);
  private readonly dialog = inject(MatDialog);

  readonly giorno = input.required<string>();
  /** Nome di chi segna l'esito, come compare a chi lo legge. */
  readonly nome = input('');

  protected readonly miei = signal<MieiCompiti | null>(null);
  protected readonly note = signal<Record<string, string>>({});
  protected readonly compiti = computed(() => this.miei()?.tasks ?? []);
  protected readonly io = computed(() => this.miei()?.workerId ?? null);

  constructor() {
    effect(() => {
      const g = this.giorno();
      untracked(() => void this.carica(g));
    });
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
    const io = this.io();
    if (!io) {
      return;
    }
    const nota = this.note()[m.task.id] ?? this.esitoDi(m)?.note ?? null;
    const e = await this.compitiService.esito(m.task, io, this.nome(), fatto, nota);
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

  private apriFoto(data: DatiDialogoFoto): void {
    this.dialog.open(FotoDialog, { data, width: '560px', maxWidth: '100vw' });
  }

  private async carica(giorno: string): Promise<void> {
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
}
