import { Component, OnInit, computed, inject, signal } from '@angular/core';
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
import { MatSnackBar } from '@angular/material/snack-bar';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { openConfirm } from '../../shared/dialogo-conferma';
import { euro } from '../../shared/euro';
import { Cantiere, CantieriService } from '../cantieri/cantieri.service';
import {
  DatiMateriale,
  Materiale,
  MaterialiService,
  UNITA,
  csvMateriali,
} from './materiali.service';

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

/**
 * Elenco materiali (voce 1.14a), unico per l'azienda: quantità caricata nei cantieri visibili (o in uno), costo
 * unitario solo per chi ha l'elenco, «Costo da completare» per i materiali nati da un DDT senza prezzo.
 */
@Component({
  selector: 'app-elenco-materiali',
  imports: [
    FormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
  ],
  template: `
    <div class="page">
      <div class="page-header">
        <h1>Elenco materiali</h1>
        <span class="spacer"></span>
        <button
          mat-stroked-button
          type="button"
          (click)="esporta()"
          [disabled]="filtrati().length === 0"
        >
          <mat-icon>download</mat-icon>Esporta in Excel
        </button>
        @if (modifica()) {
          <button mat-flat-button type="button" (click)="apri(null)" data-testid="materiale-nuovo">
            <mat-icon>add</mat-icon>Nuovo a mano
          </button>
        }
      </div>

      <div class="filtri">
        <mat-form-field subscriptSizing="dynamic" class="cerca">
          <mat-label>Cerca</mat-label>
          <mat-icon matIconPrefix>search</mat-icon>
          <input matInput [ngModel]="q()" (ngModelChange)="q.set($event)" />
        </mat-form-field>
        <mat-form-field subscriptSizing="dynamic">
          <mat-label>Quantità del cantiere</mat-label>
          <mat-select [ngModel]="siteId()" (ngModelChange)="siteId.set($event); carica()">
            <mat-option [value]="null">Tutti i miei cantieri</mat-option>
            @for (c of cantieri(); track c.id) {
              <mat-option [value]="c.id">{{ c.code ? c.code + ' · ' : '' }}{{ c.name }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
        @if (categorie().length > 0) {
          <mat-form-field subscriptSizing="dynamic">
            <mat-label>Categoria</mat-label>
            <mat-select [ngModel]="categoria()" (ngModelChange)="categoria.set($event)">
              <mat-option [value]="null">Tutte</mat-option>
              @for (c of categorie(); track c) {
                <mat-option [value]="c">{{ c }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
        }
        @if (conCosti()) {
          <button
            mat-stroked-button
            type="button"
            [class.attivo]="soloDaCompletare()"
            [attr.aria-pressed]="soloDaCompletare()"
            (click)="soloDaCompletare.set(!soloDaCompletare())"
          >
            <mat-icon>{{ soloDaCompletare() ? 'check_box' : 'check_box_outline_blank' }}</mat-icon>
            Costo da completare ({{ daCompletare() }})
          </button>
        }
      </div>

      @if (offline()) {
        <p class="avviso" role="status">
          <mat-icon aria-hidden="true">cloud_off</mat-icon>Server non raggiungibile: vedi l'elenco
          salvato sul dispositivo.
        </p>
      }

      @if (caricamento()) {
        <div class="scheletro" aria-busy="true" aria-label="Caricamento dei materiali"></div>
      } @else if (filtrati().length === 0) {
        <section class="vuoto">
          <mat-icon aria-hidden="true">inventory_2</mat-icon>
          <h2>
            {{
              materiali().length === 0 ? 'Nessun materiale' : 'Nessun materiale con questi filtri'
            }}
          </h2>
          <p>
            I materiali entrano qui da soli quando si conferma un DDT, oppure si aggiungono a mano.
          </p>
        </section>
      } @else {
        <div class="tabella" role="table" aria-label="Materiali">
          <div class="intestazione" role="row">
            <span role="columnheader">Materiale</span>
            <span role="columnheader">Categoria</span>
            <span role="columnheader" class="num">Giacenza</span>
            @if (conCosti()) {
              <span role="columnheader" class="num">Costo unitario</span>
            }
            <span role="columnheader"></span>
          </div>
          @for (m of filtrati(); track m.id) {
            <div class="riga" role="row" [class.spento]="!m.active">
              <span role="cell" class="nome">
                <strong>{{ m.name }}</strong>
                <span class="sotto"
                  >{{ m.supplierName ?? '' }}{{ !m.active ? ' · non più in uso' : '' }}</span
                >
              </span>
              <span role="cell" class="sotto">{{ m.category ?? '–' }}</span>
              <span role="cell" class="num">
                {{ numero(m.quantityStock ?? m.quantityIn) }} {{ m.unit }}
                @if (m.minStock != null && (m.quantityStock ?? m.quantityIn) < m.minStock) {
                  <span class="chip scorta">Sotto scorta</span>
                }
                @if (m.quantityUsed) {
                  <span class="sotto"
                    >caricato {{ numero(m.quantityIn) }} · usato {{ numero(m.quantityUsed) }}</span
                  >
                }
              </span>
              @if (conCosti()) {
                <span role="cell" class="num">
                  @if (m.unitCost == null) {
                    <span class="chip da-completare">Costo da completare</span>
                  } @else {
                    {{ euro(m.unitCost) }} / {{ m.unit }}
                  }
                </span>
              }
              <span role="cell" class="azioni">
                @if (modifica()) {
                  <button
                    mat-icon-button
                    type="button"
                    [attr.aria-label]="'Modifica ' + m.name"
                    (click)="apri(m)"
                  >
                    <mat-icon>edit</mat-icon>
                  </button>
                  <button
                    mat-icon-button
                    type="button"
                    [attr.aria-label]="'Elimina ' + m.name"
                    (click)="elimina(m)"
                  >
                    <mat-icon>delete_outline</mat-icon>
                  </button>
                }
              </span>
            </div>
          }
        </div>
      }
    </div>
  `,
  styles: `
    .spacer {
      flex: 1;
    }
    .page-header {
      flex-wrap: wrap;
      gap: 8px;
    }
    .filtri {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px;
      margin-bottom: 16px;
    }
    .cerca {
      width: 260px;
    }
    .attivo {
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .avviso {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 12px 16px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface-container-high);
    }
    .scheletro {
      height: 320px;
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface-container);
    }
    .vuoto {
      text-align: center;
      padding: 48px 16px;
      color: var(--mat-sys-on-surface-variant);
    }
    .vuoto mat-icon {
      font-size: 48px;
      width: 48px;
      height: 48px;
    }
    .tabella {
      max-width: 1100px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
      overflow: hidden;
    }
    .intestazione,
    .riga {
      display: grid;
      grid-template-columns:
        minmax(200px, 3fr) minmax(100px, 1.2fr) minmax(130px, 1.2fr) minmax(150px, 1.3fr)
        96px;
      align-items: center;
      gap: 12px;
      padding: 8px 16px;
    }
    .intestazione {
      font: var(--mat-sys-label-large);
      color: var(--mat-sys-on-surface-variant);
      background: var(--mat-sys-surface-container-low);
    }
    .riga {
      min-height: 56px;
      border-top: 1px solid var(--mat-sys-outline-variant);
    }
    .riga.spento {
      color: var(--mat-sys-on-surface-variant);
    }
    .nome {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .sotto {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .num {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    .azioni {
      display: flex;
      justify-content: flex-end;
    }
    .chip {
      display: inline-block;
      margin-left: 6px;
      padding: 2px 8px;
      border-radius: var(--mat-sys-corner-full);
      font: var(--mat-sys-label-small);
    }
    .da-completare {
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
    }
    .scorta {
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
    @media (max-width: 700px) {
      .intestazione {
        display: none;
      }
      .riga {
        grid-template-columns: 1fr auto;
      }
      .riga > :nth-child(2) {
        display: none;
      }
      .riga > .num {
        grid-column: 1;
        text-align: left;
      }
      .riga > .azioni {
        grid-column: 2;
        grid-row: 1;
      }
      .cerca {
        width: 100%;
      }
    }
  `,
})
export class ElencoMaterialiPage implements OnInit {
  private readonly service = inject(MaterialiService);
  private readonly cantieriService = inject(CantieriService);
  private readonly profilo = inject(ProfiloService);
  private readonly dialog = inject(MatDialog);
  private readonly snack = inject(MatSnackBar);

  protected readonly euro = euro;
  protected readonly materiali = signal<Materiale[]>([]);
  protected readonly cantieri = signal<Cantiere[]>([]);
  protected readonly siteId = signal<string | null>(null);
  protected readonly q = signal('');
  protected readonly categoria = signal<string | null>(null);
  protected readonly soloDaCompletare = signal(false);
  protected readonly offline = signal(false);
  protected readonly caricamento = signal(true);

  protected readonly modifica = computed(() =>
    this.profilo.permissions().has('materiali-elenco:edit'),
  );
  protected readonly conCosti = computed(() =>
    this.profilo.permissions().has('materiali-elenco:view'),
  );
  protected readonly categorie = computed(() =>
    [
      ...new Set(
        this.materiali()
          .map((m) => m.category)
          .filter((c): c is string => !!c),
      ),
    ].sort((a, b) => a.localeCompare(b, 'it')),
  );
  protected readonly daCompletare = computed(
    () => this.materiali().filter((m) => m.unitCost == null).length,
  );
  protected readonly filtrati = computed(() => {
    const q = this.q().trim().toLowerCase();
    return this.materiali().filter(
      (m) =>
        (!q || `${m.name} ${m.supplierName ?? ''} ${m.category ?? ''}`.toLowerCase().includes(q)) &&
        (!this.categoria() || m.category === this.categoria()) &&
        (!this.soloDaCompletare() || m.unitCost == null),
    );
  });

  async ngOnInit(): Promise<void> {
    this.cantieri.set(await this.cantieriService.load().catch(() => [] as Cantiere[]));
    await this.carica();
  }

  protected async carica(): Promise<void> {
    const r = await this.service.load(this.siteId());
    this.materiali.set(r.materiali);
    this.offline.set(r.offline);
    this.caricamento.set(false);
  }

  protected async apri(m: Materiale | null): Promise<void> {
    const dati = await new Promise<DatiMateriale | undefined>((ok) =>
      this.dialog
        .open(MaterialeDialog, { data: { materiale: m }, width: '560px', maxWidth: '95vw' })
        .afterClosed()
        .subscribe(ok),
    );
    if (!dati) return;
    const doppione = this.materiali().find(
      (x) => x.id !== m?.id && x.name.trim().toLowerCase() === dati.name.toLowerCase(),
    );
    if (doppione) {
      this.snack.open(`Esiste già un materiale «${doppione.name}»`, undefined, { duration: 4000 });
      return;
    }
    if (m) {
      await this.service.save(m, dati);
    } else {
      await this.service.create(dati);
    }
    await this.carica();
  }

  protected async elimina(m: Materiale): Promise<void> {
    const ok = await openConfirm(this.dialog, {
      title: `Eliminare «${m.name}»?`,
      message:
        "I movimenti già registrati nei cantieri restano. Il materiale non comparirà più nell'elenco.",
      confirm: 'Elimina',
    });
    if (!ok) return;
    await this.service.remove(m);
    await this.carica();
  }

  protected esporta(): void {
    const blob = new Blob(['﻿' + csvMateriali(this.filtrati(), this.conCosti())], {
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
