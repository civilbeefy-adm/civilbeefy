import {
  Component,
  OnInit,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import {
  MAT_DIALOG_DATA,
  MatDialog,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { AvvisiService } from '../../shared/avvisi';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { openConfirm } from '../../shared/dialogo-conferma';
import {
  CellaElenco,
  ColonnaElenco,
  ElencoComponent,
  FiltroElenco,
} from '../../shared/elenco/elenco.component';
import { euro } from '../../shared/euro';
import { Cantiere, CantieriService } from '../cantieri/cantieri.service';
import {
  DatiMateriale,
  Materiale,
  MaterialiService,
  UNITA,
  csvMateriali,
} from './materiali.service';
import { CantiereCorrenteService } from '../../core/cantiere-corrente/cantiere-corrente.service';
import { firstValueFrom } from 'rxjs';

/** Scheda di un materiale: nuovo a mano o «Modifica dati». */
@Component({
  selector: 'app-materiale-dialog',
  imports: [
    FormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatSlideToggleModule,
  ],
  template: `
    <h2 mat-dialog-title>{{ data.materiale ? 'Modifica materiale' : 'Nuovo materiale' }}</h2>
    <mat-dialog-content>
      <form class="campi" id="materiale" (ngSubmit)="salva()">
        <mat-form-field class="largo">
          <mat-label>Nome</mat-label>
          <input
            matInput
            name="name"
            [(ngModel)]="dati.name"
            required
            maxlength="200"
            cdkFocusInitial
          />
        </mat-form-field>
        <mat-form-field>
          <mat-label>Unità</mat-label>
          <mat-select name="unit" [(ngModel)]="dati.unit" required>
            @for (u of unita; track u) {
              <mat-option [value]="u">{{ u }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
        <mat-form-field>
          <mat-label>Categoria</mat-label>
          <input matInput name="category" [(ngModel)]="dati.category" maxlength="100" />
        </mat-form-field>
        <mat-form-field>
          <mat-label>Costo unitario</mat-label>
          <input
            matInput
            name="unitCost"
            type="number"
            min="0"
            step="0.01"
            [(ngModel)]="dati.unitCost"
          />
          <span matTextSuffix>€</span>
          <mat-hint>Vuoto = da completare</mat-hint>
        </mat-form-field>
        <mat-form-field>
          <mat-label>Scorta minima</mat-label>
          <input matInput name="minStock" type="number" min="0" [(ngModel)]="dati.minStock" />
        </mat-form-field>
        <mat-form-field class="largo">
          <mat-label>Fornitore abituale</mat-label>
          <input matInput name="supplierName" [(ngModel)]="dati.supplierName" maxlength="200" />
        </mat-form-field>
        <mat-form-field class="largo">
          <mat-label>Note</mat-label>
          <textarea
            matInput
            name="notes"
            rows="2"
            [(ngModel)]="dati.notes"
            maxlength="2000"
          ></textarea>
        </mat-form-field>
        <mat-slide-toggle name="active" [(ngModel)]="dati.active">In uso</mat-slide-toggle>
      </form>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" mat-dialog-close>Annulla</button>
      <button
        mat-flat-button
        type="submit"
        form="materiale"
        [disabled]="!dati.name.trim() || !dati.unit"
      >
        Salva
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .campi {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 4px 12px;
      padding-top: 8px;
    }
    .largo {
      grid-column: 1 / -1;
    }
  `,
})
export class MaterialeDialog {
  protected readonly data = inject<{ materiale: Materiale | null }>(MAT_DIALOG_DATA);
  private readonly ref = inject(MatDialogRef<MaterialeDialog, DatiMateriale>);
  protected readonly unita = UNITA;
  protected dati: DatiMateriale = {
    name: this.data.materiale?.name ?? '',
    unit: this.data.materiale?.unit ?? 'pz',
    category: this.data.materiale?.category ?? null,
    unitCost: this.data.materiale?.unitCost ?? null,
    supplierName: this.data.materiale?.supplierName ?? null,
    minStock: this.data.materiale?.minStock ?? null,
    notes: this.data.materiale?.notes ?? null,
    active: this.data.materiale?.active ?? true,
  };

  protected salva(): void {
    const vuoto = (v: unknown) => (v === '' || v === undefined ? null : v);
    this.ref.close({
      ...this.dati,
      name: this.dati.name.trim(),
      category: (vuoto(this.dati.category?.trim()) as string | null) ?? null,
      supplierName: (vuoto(this.dati.supplierName?.trim()) as string | null) ?? null,
      notes: (vuoto(this.dati.notes?.trim()) as string | null) ?? null,
      unitCost: vuoto(this.dati.unitCost) as number | null,
      minStock: vuoto(this.dati.minStock) as number | null,
    });
  }
}

/** Giacenza mostrata: caricato meno usato (1.14c), o il caricato se lo scarico non c'è ancora. */
function giacenza(m: Materiale): number {
  return m.quantityStock ?? m.quantityIn;
}

function sottoScorta(m: Materiale): boolean {
  return m.minStock != null && giacenza(m) < m.minStock;
}

/**
 * Elenco materiali (voce 1.14a), unico per l'azienda: quantità caricata nei cantieri visibili (o in uno), costo
 * unitario solo per chi ha l'elenco, «Costo da completare» per i materiali nati da un DDT senza prezzo.
 *
 * Dalla voce 4.6c usa l'elenco unico (`app-elenco`, ADR 0068): filtri a chip con i conteggi, ricerca, ordinamento e,
 * per chi modifica, selezione con «Esporta» ed «Elimina». La scheda del materiale resta una finestra piccola
 * («Modifica dati», «Nuovo a mano»): Invio o clic su una riga la apre.
 */
@Component({
  selector: 'app-elenco-materiali',
  imports: [MatButtonModule, MatIconModule, CellaElenco, ElencoComponent],
  template: `
    <div class="page largo">
      <div class="page-header">
        <h1>Elenco materiali</h1>
        <span class="subtitle">{{ sottotitolo() }}</span>
        <span class="spacer"></span>
        <button
          mat-stroked-button
          type="button"
          (click)="esporta(daEsportare())"
          [disabled]="daEsportare().length === 0"
        >
          <mat-icon>download</mat-icon>Esporta in Excel
        </button>
        @if (modifica()) {
          <button mat-flat-button type="button" (click)="apri(null)" data-testid="materiale-nuovo">
            <mat-icon>add</mat-icon>Nuovo a mano
          </button>
        }
      </div>

      @if (offline()) {
        <p class="avviso" role="status">
          <mat-icon aria-hidden="true">cloud_off</mat-icon>Server non raggiungibile: vedi l'elenco
          salvato sul dispositivo.
        </p>
      }

      @if (!caricamento() && materiali().length === 0) {
        <section class="vuoto">
          <mat-icon aria-hidden="true">inventory_2</mat-icon>
          <h2>Nessun materiale</h2>
          <p>
            I materiali entrano qui da soli quando si conferma un DDT, oppure si aggiungono a mano.
          </p>
          @if (modifica()) {
            <button mat-flat-button type="button" (click)="apri(null)">
              <mat-icon>add</mat-icon>Aggiungi il primo materiale
            </button>
          }
        </section>
      } @else {
        <app-elenco
          [righe]="materiali()"
          [colonne]="colonne()"
          [filtri]="filtri()"
          etichettaFiltri="Filtra i materiali"
          [cerca]="cerca"
          segnapostoRicerca="Cerca materiale, fornitore o categoria"
          [descrizione]="
            modifica()
              ? 'Elenco materiali: una riga per materiale. Invio apre la scheda, Spazio seleziona.'
              : 'Elenco materiali: una riga per materiale.'
          "
          [nomi]="['materiale', 'materiali']"
          [etichettaRiga]="nome"
          [spenta]="nonInUso"
          [selezionabile]="modifica()"
          [caricamento]="caricamento()"
          (apri)="modifica() && apri($event.riga)"
        >
          <button mat-button azioniGruppo (click)="esporta(selezionati())">
            <mat-icon>download</mat-icon>Esporta in Excel
          </button>
          <button mat-button azioniGruppo (click)="eliminaSelezionati()">
            <mat-icon>delete_outline</mat-icon>Elimina
          </button>

          <ng-template appCella="nome" [appCellaRighe]="materiali()" let-m>
            <span class="col-nome">
              <span class="titolo">
                {{ m.name }}
                @if (!m.active) {
                  <span class="etichetta">Non più in uso</span>
                }
              </span>
              <span class="sotto">{{ m.supplierName || 'Fornitore non indicato' }}</span>
            </span>
          </ng-template>

          <ng-template appCella="categoria" [appCellaRighe]="materiali()" let-m>
            <span class="sotto">{{ m.category || '–' }}</span>
          </ng-template>

          <ng-template appCella="giacenza" [appCellaRighe]="materiali()" let-m>
            <span class="col-giacenza">
              <span class="num">{{ numero(giacenza(m)) }} {{ m.unit }}</span>
              @if (sottoScorta(m)) {
                <span class="chip scorta"
                  ><mat-icon aria-hidden="true">warning</mat-icon>Sotto scorta</span
                >
              }
              @if (m.quantityUsed) {
                <span class="sotto num"
                  >caricato {{ numero(m.quantityIn) }} · usato {{ numero(m.quantityUsed) }}</span
                >
              }
            </span>
          </ng-template>

          <ng-template appCella="costo" [appCellaRighe]="materiali()" let-m>
            @if (m.unitCost == null) {
              <span class="chip da-completare">Costo da completare</span>
            } @else {
              <span class="num">{{ euro(m.unitCost) }} / {{ m.unit }}</span>
            }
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
    .spacer {
      flex: 1;
    }
    .avviso {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 12px 16px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface-container-high);
    }
    .vuoto {
      max-width: 52ch;
      margin: 48px auto;
      text-align: center;
      color: var(--mat-sys-on-surface-variant);
    }
    .vuoto mat-icon {
      font-size: 48px;
      width: 48px;
      height: 48px;
    }
    .vuoto h2 {
      font: var(--mat-sys-title-large);
      color: var(--mat-sys-on-surface);
    }
    .col-nome,
    .col-giacenza {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
      padding: 4px 0;
    }
    .col-giacenza {
      align-items: flex-end;
    }
    .titolo {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 8px;
      font: var(--mat-sys-title-small);
      overflow-wrap: anywhere;
    }
    .etichetta {
      padding: 0 8px;
      border-radius: var(--mat-sys-corner-full);
      font: var(--mat-sys-label-small);
      background: var(--mat-sys-surface-container-highest);
      color: var(--mat-sys-on-surface-variant);
    }
    .sotto {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .num {
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .chip {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 8px;
      border-radius: var(--mat-sys-corner-full);
      font: var(--mat-sys-label-small);
      white-space: nowrap;
    }
    .chip mat-icon {
      font-size: 14px;
      width: 14px;
      height: 14px;
    }
    .da-completare {
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
    }
    .scorta {
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
  `,
})
export class ElencoMaterialiPage implements OnInit {
  private readonly corrente = inject(CantiereCorrenteService);
  private readonly service = inject(MaterialiService);
  private readonly cantieriService = inject(CantieriService);
  private readonly profilo = inject(ProfiloService);
  private readonly dialog = inject(MatDialog);
  private readonly avvisi = inject(AvvisiService);

  protected readonly euro = euro;
  protected readonly giacenza = giacenza;
  protected readonly sottoScorta = sottoScorta;
  protected readonly materiali = signal<Materiale[]>([]);
  /** Le quantità sono quelle del cantiere scelto nell'intestazione (ADR 0064). */
  protected readonly siteId = this.corrente.id;
  protected readonly offline = signal(false);
  protected readonly caricamento = signal(true);

  private readonly elenco = viewChild<ElencoComponent<Materiale>>(ElencoComponent);

  protected readonly modifica = computed(() =>
    this.profilo.permissions().has('materiali-elenco:edit'),
  );
  protected readonly conCosti = computed(() =>
    this.profilo.permissions().has('materiali-elenco:view'),
  );

  protected readonly filtri = computed<FiltroElenco<Materiale>[]>(() => [
    { chiave: '', etichetta: 'Tutti', prova: () => true },
    { chiave: 'in-uso', etichetta: 'In uso', prova: (m) => m.active },
    { chiave: 'scorta', etichetta: 'Sotto scorta', prova: sottoScorta },
    ...(this.conCosti()
      ? [
          {
            chiave: 'costo',
            etichetta: 'Costo da completare',
            prova: (m: Materiale) => m.unitCost == null,
          },
        ]
      : []),
    { chiave: 'non-in-uso', etichetta: 'Non più in uso', prova: (m) => !m.active },
  ]);

  protected readonly colonne = computed<ColonnaElenco<Materiale>[]>(() => [
    { chiave: 'nome', etichetta: 'Materiale', ordina: (m) => m.name },
    {
      chiave: 'categoria',
      etichetta: 'Categoria',
      secondaria: true,
      ordina: (m) => m.category ?? '',
    },
    { chiave: 'giacenza', etichetta: 'Giacenza', numerica: true, ordina: giacenza },
    ...(this.conCosti()
      ? [
          {
            chiave: 'costo',
            etichetta: 'Costo unitario',
            numerica: true,
            ordina: (m: Materiale) => m.unitCost ?? -1,
          },
        ]
      : []),
  ]);

  protected readonly cerca = (m: Materiale, testo: string): boolean =>
    `${m.name} ${m.supplierName ?? ''} ${m.category ?? ''}`
      .toLocaleLowerCase('it')
      .includes(testo.toLocaleLowerCase('it'));
  protected readonly nome = (m: Materiale): string => m.name;
  protected readonly nonInUso = (m: Materiale): boolean => !m.active;

  protected readonly sottotitolo = computed(() => {
    const n = this.materiali().filter((m) => m.active).length;
    return n === 1 ? '1 in uso' : `${n} in uso`;
  });

  /** I materiali mostrati (con filtri e ricerca): quelli che finiscono nel file. */
  protected readonly daEsportare = computed(() => this.elenco()?.visibili() ?? this.materiali());
  protected readonly selezionati = computed(() => this.elenco()?.selezionate() ?? []);

  constructor() {
    effect(() => {
      this.siteId();
      if (this.corrente.pronto()) {
        untracked(() => void this.carica());
      }
    });
  }

  async ngOnInit(): Promise<void> {
    await this.cantieriService.load().catch(() => [] as Cantiere[]);
  }

  protected async carica(): Promise<void> {
    const r = await this.service.load(this.siteId());
    this.materiali.set(r.materiali);
    this.offline.set(r.offline);
    this.caricamento.set(false);
  }

  /** «Nuovo a mano» (`null`) o la scheda di un materiale: una finestra piccola, la stessa per i due casi. */
  protected async apri(m: Materiale | null): Promise<void> {
    const dati = await firstValueFrom(
      this.dialog
        .open<MaterialeDialog, { materiale: Materiale | null }, DatiMateriale>(MaterialeDialog, {
          data: { materiale: m },
          width: '560px',
          maxWidth: '95vw',
        })
        .afterClosed(),
    );
    if (!dati) return;
    const doppione = this.materiali().find(
      (x) => x.id !== m?.id && x.name.trim().toLowerCase() === dati.name.toLowerCase(),
    );
    if (doppione) {
      this.avvisi.avvisa(`Esiste già un materiale «${doppione.name}»`);
      return;
    }
    if (m) {
      await this.service.save(m, dati);
    } else {
      await this.service.create(dati);
    }
    this.avvisi.avvisa('Salvato');
    await this.carica();
  }

  /** Azione di gruppo: elimina i materiali selezionati, dopo la conferma. */
  protected async eliminaSelezionati(): Promise<void> {
    const scelti = this.selezionati();
    if (scelti.length === 0) return;
    const uno = scelti.length === 1;
    const ok = await openConfirm(this.dialog, {
      title: uno ? `Eliminare «${scelti[0].name}»?` : `Eliminare ${scelti.length} materiali?`,
      message: `I movimenti già registrati nei cantieri restano. ${uno ? 'Il materiale non comparirà' : 'I materiali non compariranno'} più nell'elenco.`,
      confirm: 'Elimina',
    });
    if (!ok) return;
    for (const m of scelti) await this.service.remove(m);
    this.elenco()?.deseleziona();
    await this.carica();
    this.avvisi.avvisa(uno ? 'Materiale eliminato' : `${scelti.length} materiali eliminati`);
  }

  protected esporta(lista: Materiale[]): void {
    const blob = new Blob(['\ufeff' + csvMateriali(lista, this.conCosti())], {
      type: 'text/csv;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'materiali.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  protected numero(n: number): string {
    return n.toLocaleString('it-IT', { maximumFractionDigits: 3 });
  }
}
