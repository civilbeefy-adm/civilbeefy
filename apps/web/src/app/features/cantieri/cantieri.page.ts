import { firstValueFrom } from 'rxjs';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { CellaElenco, ElencoComponent } from '../../shared/elenco/elenco.component';
import { euro } from '../../shared/euro';
import { datiMancanti, datiNuovoCantiere } from './cantieri.completezza';
import {
  COLONNE_CANTIERI,
  FILTRI_CANTIERI,
  RigaElencoCantiere,
  cercaCantiere,
  righeCantieri,
} from './cantieri.elenco';
import { testoScostamento, testoTempi } from './cantieri.format';
import { Cantiere, CantieriService } from './cantieri.service';
import { NuovoCantiereDialog } from './nuovo-cantiere.dialog';
import { SemaforoBadge } from './semaforo-badge.component';

/**
 * Elenco dei cantieri (voce 1.9), sull'elenco unico `app-elenco` dalla voce 4.6d (ADR 0068): ordinamento dalle
 * intestazioni, filtri a chip con i conteggi, ricerca con «/». A differenza di attrezzature e personale non ha il
 * pannello laterale: la scheda del cantiere è un'area di lavoro, quindi una riga apre la sua pagina.
 */
@Component({
  selector: 'app-cantieri',
  imports: [
    MatButtonModule,
    MatIconModule,
    MatProgressBarModule,
    CellaElenco,
    ElencoComponent,
    SemaforoBadge,
  ],
  template: `
    <div class="page largo">
      <div class="page-header">
        <h1>Cantieri</h1>
        <span class="subtitle">{{ righe().length }} in totale</span>
        <span class="spacer"></span>
        @if (puoCreare()) {
          <button mat-flat-button (click)="nuovo()" [disabled]="creando()" data-testid="new-site">
            <mat-icon>add</mat-icon>Nuovo cantiere
          </button>
        }
      </div>

      @if (!caricamento() && righe().length === 0) {
        <section class="vuoto">
          <mat-icon aria-hidden="true">construction</mat-icon>
          <h2>Nessun cantiere visibile</h2>
          @if (puoCreare()) {
            <p>
              Crea il primo cantiere con il solo nome: importi, scadenze, nomine e contatti si
              aggiungono dopo, dalla sua scheda.
            </p>
            <button mat-flat-button (click)="nuovo()" [disabled]="creando()">
              <mat-icon>add</mat-icon>Crea il primo cantiere
            </button>
          } @else {
            <p>I cantieri assegnati a te compariranno qui.</p>
          }
        </section>
      } @else {
        <app-elenco
          [righe]="righe()"
          [colonne]="colonne"
          [filtri]="filtri"
          etichettaFiltri="Filtra i cantieri"
          [cerca]="cerca"
          segnapostoRicerca="Cerca per codice, nome o committente"
          descrizione="Elenco dei cantieri: una riga per cantiere. Invio apre la scheda del cantiere."
          [nomi]="['cantiere', 'cantieri']"
          [etichettaRiga]="nome"
          [caricamento]="caricamento()"
          (apri)="vai($event.riga)"
        >
          <ng-template appCella="semaforo" [appCellaRighe]="righe()" let-r>
            <app-semaforo-badge [livello]="r.esito.complessivo" />
          </ng-template>

          <ng-template appCella="nome" [appCellaRighe]="righe()" let-r>
            <span class="col">
              <span class="titolo">
                @if (r.c.code) {
                  <span class="codice">{{ r.c.code }}</span>
                }
                {{ r.c.name }}
              </span>
              <span class="sotto riga-sotto">
                <span class="cliente">{{ r.c.client || 'Committente non indicato' }}</span>
                @if (daCompletare(r.c)) {
                  <span class="tag"
                    ><mat-icon aria-hidden="true">edit_note</mat-icon>Da completare</span
                  >
                }
                @if (r.c.status === 'suspended') {
                  <span class="tag"
                    ><mat-icon aria-hidden="true">pause_circle</mat-icon>Sospeso</span
                  >
                }
              </span>
            </span>
          </ng-template>

          <ng-template appCella="avanzamento" [appCellaRighe]="righe()" let-r>
            <span class="col avanz">
              <span class="percentuale">
                <mat-progress-bar
                  mode="determinate"
                  [value]="r.c.progress"
                  [attr.aria-label]="'Avanzamento ' + r.c.progress + '%'"
                />
                <span class="num">{{ r.c.progress }}%</span>
              </span>
              <span class="sotto" [class.alert]="r.esito.tempi !== 'ok'">{{ tempi(r) }}</span>
            </span>
          </ng-template>

          <ng-template appCella="costi" [appCellaRighe]="righe()" let-r>
            <span class="col">
              @if (scostamento(r); as s) {
                <span class="num" [class.alert]="r.esito.costi !== 'ok'">{{ s }}</span>
                <span class="sotto">sul previsto</span>
              } @else {
                <span class="sotto">Non ancora valutabile</span>
              }
            </span>
          </ng-template>

          <ng-template appCella="importo" [appCellaRighe]="righe()" let-r>
            <span class="importo num">{{ euro(r.c.amount) }}</span>
          </ng-template>
        </app-elenco>
      }
    </div>
  `,
  styles: `
    .page-header {
      flex-wrap: wrap;
      gap: 8px;
    }
    .col {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
      padding: 4px 0;
    }
    .avanz {
      min-width: 160px;
    }
    .titolo {
      font: var(--mat-sys-title-small);
      font-weight: 650;
      overflow-wrap: anywhere;
    }
    .codice {
      font-variant-numeric: tabular-nums;
      color: var(--mat-sys-on-surface-variant);
      margin-right: 10px;
    }
    .sotto {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .riga-sotto {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 10px;
    }
    .alert {
      color: var(--mat-sys-error);
      font-weight: 500;
    }
    .percentuale {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .percentuale mat-progress-bar {
      flex: 1;
      --mat-progress-bar-track-height: 4px;
      --mat-progress-bar-active-indicator-height: 4px;
      border-radius: var(--mat-sys-corner-full);
    }
    .num {
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .importo {
      font: var(--mat-sys-title-small);
      font-variant-numeric: tabular-nums;
    }
    .tag {
      flex: none;
      display: inline-flex;
      align-items: center;
      gap: 2px;
      padding: 0 8px 0 4px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-surface-container-high);
      font: var(--mat-sys-label-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .tag mat-icon {
      font-size: 14px;
      width: 14px;
      height: 14px;
    }
    .vuoto {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
      padding: 64px 24px;
      text-align: center;
      border: 1px dashed var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
      color: var(--mat-sys-on-surface-variant);
    }
    .vuoto mat-icon {
      font-size: 40px;
      width: 40px;
      height: 40px;
      color: var(--mat-sys-primary);
    }
    .vuoto h2 {
      margin: 0;
      font: var(--mat-sys-title-medium);
      color: var(--mat-sys-on-surface);
    }
    .vuoto p {
      margin: 0 0 8px;
      max-width: 44ch;
    }
  `,
})
export class CantieriPage implements OnInit {
  private readonly service = inject(CantieriService);
  private readonly profile = inject(ProfiloService);
  private readonly router = inject(Router);
  private readonly dialog = inject(MatDialog);

  protected readonly euro = euro;
  protected readonly colonne = COLONNE_CANTIERI;
  protected readonly filtri = FILTRI_CANTIERI;
  protected readonly cerca = cercaCantiere;
  protected readonly nome = (r: RigaElencoCantiere): string => r.c.name;

  protected readonly caricamento = signal(true);
  protected readonly creando = signal(false);
  private readonly cantieri = signal<Cantiere[]>([]);

  /** Ogni cantiere con il suo semaforo, dai più critici. */
  protected readonly righe = computed(() => righeCantieri(this.cantieri()));

  protected puoCreare(): boolean {
    return this.profile.hasPermission('cantieri-elenco:edit');
  }

  protected tempi(r: RigaElencoCantiere): string {
    return testoTempi(r.c.status, r.c.endDate, r.esito);
  }

  protected scostamento(r: RigaElencoCantiere): string | null {
    return testoScostamento(r.esito);
  }

  protected daCompletare(c: Cantiere): boolean {
    return datiMancanti(c).length > 0;
  }

  /** Il cantiere si apre nella sua pagina: è un'area di lavoro, non un dettaglio da affiancare all'elenco. */
  protected vai(r: RigaElencoCantiere): void {
    void this.router.navigate(['/cantieri', r.id]);
  }

  async ngOnInit(): Promise<void> {
    try {
      this.cantieri.set(await this.service.load());
    } finally {
      this.caricamento.set(false);
    }
  }

  /** Chiede il solo nome; il cantiere si crea quando l'utente conferma, poi si apre la scheda per completarlo. */
  protected async nuovo(): Promise<void> {
    const nome = await firstValueFrom(
      this.dialog.open(NuovoCantiereDialog, { autoFocus: 'first-tabbable' }).afterClosed(),
    );
    if (!nome) return;
    this.creando.set(true);
    try {
      const creato = await this.service.create(datiNuovoCantiere(nome));
      await this.router.navigate(['/cantieri', creato.id]);
    } finally {
      this.creando.set(false);
    }
  }
}
