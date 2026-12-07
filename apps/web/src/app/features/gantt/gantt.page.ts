import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import {
  GanttBarClickEvent,
  GanttDragEvent,
  GanttConfigService,
  GanttItem,
  GanttViewType,
  NgxGanttModule,
} from '@worktile/gantt';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { openConfirm } from '../../shared/dialogo-conferma';
import { Cantiere, CantieriService } from '../cantieri/cantieri.service';
import { AttivitaDialog, DatiDialogoAttivita, EsitoDialogoAttivita } from './attivita.dialog';
import { durataGiorni, giornoInSecondi, secondiInGiorno } from './gantt.date';
import { GANTT_ITALIANO } from './gantt.locale';
import { Attivita, DatiAttivita, GanttService } from './gantt.service';

const VISTE: readonly { valore: GanttViewType; etichetta: string }[] = [
  { valore: GanttViewType.week, etichetta: 'Settimane' },
  { valore: GanttViewType.month, etichetta: 'Mesi' },
  { valore: GanttViewType.quarter, etichetta: 'Trimestri' },
];

/** Cronoprogramma di un cantiere: diagramma di Gantt con aggiunta, modifica ed eliminazione delle attività (voce 1.10). */
@Component({
  selector: 'app-gantt',
  imports: [
    FormsModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatFormFieldModule,
    MatIconModule,
    MatSelectModule,
    NgxGanttModule,
  ],
  // GanttConfigService legge lingua e opzioni alla creazione: va istanziato qui, dopo i provider italiani.
  providers: [...GANTT_ITALIANO, GanttConfigService],
  template: `
    <div class="page">
      <div class="page-header">
        <h1>Gantt</h1>
        @if (cantiere(); as c) {
          <span class="subtitle">{{ attivita().length }} attività · {{ c.code }}</span>
        }
        <span class="spacer"></span>
        @if (puoModificare() && cantiere()) {
          <button mat-flat-button (click)="nuova()" data-testid="new-task">
            <mat-icon>add</mat-icon>Nuova attività
          </button>
        }
      </div>

      @if (cantieri().length > 0) {
        <div class="barra">
          <mat-form-field subscriptSizing="dynamic" class="scelta-cantiere">
            <mat-label>Cantiere</mat-label>
            <mat-select [ngModel]="cantiereId()" (ngModelChange)="scegli($event)" data-testid="gantt-site">
              @for (c of cantieri(); track c.id) {
                <mat-option [value]="c.id">{{ c.code }} · {{ c.name }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-button-toggle-group aria-label="Scala del tempo" hideSingleSelectionIndicator [value]="vista()" (change)="vista.set($event.value)">
            @for (v of viste; track v.valore) {
              <mat-button-toggle [value]="v.valore">{{ v.etichetta }}</mat-button-toggle>
            }
          </mat-button-toggle-group>
        </div>
      }

      @if (caricamento()) {
        <div class="scheletro" aria-busy="true" aria-label="Caricamento del Gantt"></div>
      } @else if (cantieri().length === 0) {
        <section class="vuoto">
          <mat-icon aria-hidden="true">construction</mat-icon>
          <h2>Nessun cantiere visibile</h2>
          <p>Il Gantt si costruisce su un cantiere: creane uno dall'elenco dei cantieri.</p>
        </section>
      } @else if (attivita().length === 0) {
        <section class="vuoto">
          <mat-icon aria-hidden="true">timeline</mat-icon>
          <h2>Nessuna attività in questo cantiere</h2>
          @if (puoModificare()) {
            <p>Aggiungi la prima attività con inizio e fine: potrai spostarla e allungarla trascinando la barra.</p>
            <button mat-flat-button (click)="nuova()"><mat-icon>add</mat-icon>Aggiungi la prima attività</button>
          } @else {
            <p>Le attività del cronoprogramma compariranno qui.</p>
          }
        </section>
      } @else {
        <div class="diagramma" data-testid="gantt">
          <ngx-gantt
            [items]="elementi()"
            [viewType]="vista()"
            [draggable]="puoModificare()"
            [showToolbar]="false"
            [linkOptions]="{ showArrow: true }"
            (dragEnded)="spostata($event)"
            (barClick)="apri($event)"
          >
            <ngx-gantt-table>
              <ngx-gantt-column name="Attività" width="260px">
                <ng-template #cell let-item="item">{{ item.title }}</ng-template>
              </ngx-gantt-column>
              <ngx-gantt-column name="Durata" width="90px">
                <ng-template #cell let-item="item">{{ durata(item.origin) }}</ng-template>
              </ngx-gantt-column>
              <ngx-gantt-column name="Avanz." width="80px">
                <ng-template #cell let-item="item">{{ item.origin.progress }}%</ng-template>
              </ngx-gantt-column>
            </ngx-gantt-table>
          </ngx-gantt>
        </div>
      }
    </div>
  `,
  styles: `
    .barra {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px;
      margin-bottom: 16px;
    }
    .scelta-cantiere {
      flex: 1 1 320px;
      max-width: 480px;
    }
    .diagramma {
      height: min(640px, calc(100vh - 260px));
      min-height: 320px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
      overflow: hidden;
      background: var(--mat-sys-surface);
      /* Il tema della libreria segue le variabili di sistema: tema chiaro/scuro e marchio del cliente. */
      --gantt-color-primary: var(--mat-sys-primary);
      --gantt-color-danger: var(--mat-sys-error);
      --gantt-color-highlight: var(--mat-sys-tertiary);
      --gantt-color-background: var(--mat-sys-surface);
      --gantt-color-text-main: var(--mat-sys-on-surface);
      --gantt-color-text-muted: var(--mat-sys-on-surface-variant);
      --gantt-color-text-light: var(--mat-sys-outline);
      --gantt-color-text-inverse: var(--mat-sys-on-primary);
      --gantt-color-gray-100: var(--mat-sys-surface-container-lowest);
      --gantt-color-gray-200: var(--mat-sys-surface-container-low);
      --gantt-color-gray-300: var(--mat-sys-surface-container);
      --gantt-color-gray-400: var(--mat-sys-outline-variant);
      --gantt-color-gray-500: var(--mat-sys-outline-variant);
      --gantt-color-gray-600: var(--mat-sys-outline);
    }
    .scheletro {
      height: 320px;
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface-container);
    }
    .vuoto {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 8px;
      max-width: 520px;
      padding: 24px 0;
    }
    .vuoto mat-icon {
      color: var(--mat-sys-on-surface-variant);
    }
    @media (prefers-reduced-motion: no-preference) {
      .scheletro {
        animation: pulsa 1.2s ease-in-out infinite;
      }
    }
    @keyframes pulsa {
      50% {
        opacity: 0.55;
      }
    }
  `,
})
export class GanttPage implements OnInit {
  private readonly service = inject(GanttService);
  private readonly cantieriService = inject(CantieriService);
  private readonly profile = inject(ProfiloService);
  private readonly dialog = inject(MatDialog);
  private readonly snack = inject(MatSnackBar);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  protected readonly viste = VISTE;
  protected readonly vista = signal<GanttViewType>(GanttViewType.month);
  protected readonly caricamento = signal(true);
  protected readonly cantieri = signal<Cantiere[]>([]);
  protected readonly cantiereId = signal<string | null>(null);
  protected readonly attivita = signal<Attivita[]>([]);

  protected readonly cantiere = computed(() => this.cantieri().find((c) => c.id === this.cantiereId()) ?? null);
  protected readonly puoModificare = computed(() => this.profile.hasPermission('gantt-diagramma:edit'));

  /** Elementi del diagramma: le dipendenze dell'API (precedenti) diventano collegamenti dalla precedente alla successiva. */
  protected readonly elementi = computed<GanttItem[]>(() => {
    const lista = this.attivita();
    const successive = new Map<string, string[]>();
    for (const a of lista) {
      for (const p of a.dependsOn) {
        successive.set(p, [...(successive.get(p) ?? []), a.id]);
      }
    }
    return lista.map((a) => ({
      id: a.id,
      title: a.name,
      start: giornoInSecondi(a.startDate),
      end: giornoInSecondi(a.endDate),
      progress: a.progress / 100,
      links: successive.get(a.id) ?? [],
      draggable: this.puoModificare(),
      linkable: false,
      origin: a,
    }));
  });

  async ngOnInit(): Promise<void> {
    const cantieri = await this.cantieriService.load();
    this.cantieri.set(cantieri);
    const richiesto = this.route.snapshot.queryParamMap.get('cantiere');
    const scelto = cantieri.find((c) => c.id === richiesto) ?? cantieri[0];
    if (scelto) {
      await this.scegli(scelto.id);
    }
    this.caricamento.set(false);
  }

  protected async scegli(id: string): Promise<void> {
    this.cantiereId.set(id);
    void this.router.navigate([], { queryParams: { cantiere: id }, replaceUrl: true });
    const lista = await this.service.load(id);
    // Una precedente cancellata altrove non compare più: la si toglie, così il salvataggio non la rimanda al server.
    const presenti = new Set(lista.map((a) => a.id));
    this.attivita.set(lista.map((a) => ({ ...a, dependsOn: a.dependsOn.filter((d) => presenti.has(d)) })));
  }

  protected durata(a: Attivita): string {
    const g = durataGiorni(a.startDate, a.endDate);
    return g === 1 ? '1 giorno' : `${g} giorni`;
  }

  protected async nuova(): Promise<void> {
    const oggi = secondiInGiorno(Date.now() / 1000);
    const ultima = this.attivita().at(-1);
    const inizio = ultima && ultima.endDate >= oggi ? ultima.endDate : oggi;
    await this.modifica({ attivita: undefined, inizio, fine: inizio });
  }

  protected apri(evento: GanttBarClickEvent): void {
    const a = (evento.item as unknown as GanttItem).origin as Attivita | undefined;
    if (a) {
      void this.modifica({ attivita: a, inizio: a.startDate, fine: a.endDate });
    }
  }

  /** Trascinamento o ridimensionamento della barra: salva le nuove date. */
  protected async spostata(evento: GanttDragEvent): Promise<void> {
    const item = evento.item as unknown as GanttItem;
    const a = item.origin as Attivita | undefined;
    if (!a || !this.puoModificare() || item.start == null || item.end == null) {
      return;
    }
    const startDate = secondiInGiorno(Number(item.start));
    const endDate = secondiInGiorno(Number(item.end));
    if (startDate === a.startDate && endDate === a.endDate) {
      return;
    }
    await this.registra(a, { name: a.name, startDate, endDate, progress: a.progress, dependsOn: a.dependsOn, notes: a.notes });
  }

  private async modifica(base: { attivita?: Attivita; inizio: string; fine: string }): Promise<void> {
    const id = this.cantiereId();
    if (!id) {
      return;
    }
    const dati: DatiDialogoAttivita = {
      ...base,
      altre: this.attivita().filter((x) => x.id !== base.attivita?.id),
      puoModificare: this.puoModificare(),
    };
    const esito: EsitoDialogoAttivita | undefined = await new Promise((risolvi) =>
      this.dialog.open(AttivitaDialog, { data: dati }).afterClosed().subscribe(risolvi),
    );
    if (!esito) {
      return;
    }
    if (esito === 'elimina') {
      await this.elimina(base.attivita!);
    } else if (base.attivita) {
      await this.registra(base.attivita, esito);
    } else {
      const creata = await this.service.create(id, esito);
      this.attivita.update((l) => this.ordina([...l, creata]));
      this.snack.open('Attività aggiunta', undefined, { duration: 3000 });
    }
  }

  private async registra(a: Attivita, dati: DatiAttivita): Promise<void> {
    await this.service.save(a, dati);
    this.attivita.update((l) => this.ordina(l.map((x) => (x.id === a.id ? { ...x, ...dati } : x))));
    this.snack.open('Attività salvata', undefined, { duration: 3000 });
  }

  private async elimina(a: Attivita): Promise<void> {
    const conferma = await openConfirm(this.dialog, {
      title: 'Eliminare l\'attività?',
      message: `«${a.name}» sparirà dal Gantt. Le attività che dipendono da lei restano al loro posto.`,
      confirm: 'Elimina',
    });
    if (!conferma) {
      return;
    }
    await this.service.remove(a);
    // Le attività che la citavano come precedente la perdono dall'elenco, come farebbe il server alla prossima lettura.
    this.attivita.update((l) =>
      l.filter((x) => x.id !== a.id).map((x) => ({ ...x, dependsOn: x.dependsOn.filter((d) => d !== a.id) })),
    );
    this.snack.open('Attività eliminata', undefined, { duration: 3000 });
  }

  private ordina(l: Attivita[]): Attivita[] {
    return [...l].sort((x, y) => x.startDate.localeCompare(y.startDate) || x.name.localeCompare(y.name));
  }
}
