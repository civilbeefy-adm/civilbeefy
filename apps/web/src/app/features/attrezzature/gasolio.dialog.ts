import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { CampoDataComponent } from '../../shared/campo-data.component';
import { Attrezzatura, oggiIso } from './attrezzature.model';
import { Cisterna, MovimentoGasolio, TipoMovimento, litri } from './gasolio.model';
import { DatiCisterna, DatiMovimento } from './gasolio.service';

/** Numero scritto all'italiana, arrotondato ai decimali che accetta il server (1 per litri e ore, 4 per il prezzo). */
function numero(v: unknown, decimali = 1): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(String(v).replace(',', '.'));
  if (!Number.isFinite(n)) return null;
  const f = 10 ** decimali;
  return Math.round(n * f) / f;
}

export interface DatiDialogoCisterna {
  siteId: string;
  cisterna?: Cisterna;
}

/** Aggiungi o modifica una cisterna del cantiere (nome e capacità). */
@Component({
  selector: 'app-cisterna-dialog',
  imports: [FormsModule, MatButtonModule, MatDialogModule, MatFormFieldModule, MatInputModule],
  template: `
    <h2 mat-dialog-title>{{ data.cisterna ? 'Modifica la cisterna' : 'Aggiungi una cisterna' }}</h2>
    <mat-dialog-content class="campi">
      <mat-form-field>
        <mat-label>Nome</mat-label>
        <input matInput [(ngModel)]="nome" maxlength="120" placeholder="Cisterna 1" required />
      </mat-form-field>
      <mat-form-field>
        <mat-label>Capacità</mat-label>
        <input matInput inputmode="decimal" [(ngModel)]="capacita" required />
        <span matTextSuffix>litri</span>
        @if (data.cisterna) {
          <mat-hint>Ora contiene {{ litri(data.cisterna.stockLiters) }}</mat-hint>
        }
      </mat-form-field>
      <mat-form-field>
        <mat-label>Note</mat-label>
        <input matInput [(ngModel)]="note" maxlength="500" />
      </mat-form-field>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button mat-dialog-close type="button">Annulla</button>
      <button mat-flat-button type="button" [disabled]="!valido()" (click)="salva()">Salva</button>
    </mat-dialog-actions>
  `,
  styles: `
    .campi {
      display: flex;
      flex-direction: column;
      gap: 4px;
      min-width: min(380px, 80vw);
    }
  `,
})
export class CisternaDialog {
  protected readonly data = inject<DatiDialogoCisterna>(MAT_DIALOG_DATA);
  private readonly ref = inject(MatDialogRef<CisternaDialog, DatiCisterna>);
  protected readonly litri = litri;
  protected nome = this.data.cisterna?.name ?? '';
  protected capacita: string | number = this.data.cisterna?.capacityLiters ?? '';
  protected note = this.data.cisterna?.notes ?? '';

  protected valido(): boolean {
    const c = numero(this.capacita);
    return this.nome.trim().length > 0 && c !== null && c > 0;
  }

  protected salva(): void {
    this.ref.close({
      siteId: this.data.siteId,
      name: this.nome.trim(),
      capacityLiters: numero(this.capacita) ?? 0,
      notes: this.note.trim() || null,
    });
  }
}

export interface DatiDialogoMovimento {
  tipo: TipoMovimento;
  cisterne: Cisterna[];
  /** Mezzi con scheda presenti sul cantiere (per i rifornimenti). */
  mezzi: Attrezzatura[];
  tankId?: string;
  movimento?: MovimentoGasolio;
  /** Può inserire il prezzo al litro (Amministrativo, Manager). */
  prezzi: boolean;
  /** Tiene il registro: senza, corregge solo litri, prezzo e fornitore dei carichi. */
  registro: boolean;
  /** Corregge litri e data dei carichi che hanno già il prezzo (Amministrativo, Manager, Capocantiere). */
  corregge: boolean;
}

/**
 * «Carico» di gasolio nella cisterna o «Rifornisci un mezzo» dalla cisterna. I litri sono vincolati a quello che c'è
 * (rifornimento) e allo spazio libero (carico); il prezzo lo vede e lo scrive solo chi ha il permesso dei prezzi.
 */
@Component({
  selector: 'app-movimento-gasolio-dialog',
  imports: [
    FormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    CampoDataComponent,
  ],
  template: `
    <h2 mat-dialog-title>{{ titolo }}</h2>
    <mat-dialog-content class="campi">
      <mat-form-field>
        <mat-label>Cisterna</mat-label>
        <mat-select
          [ngModel]="tankId()"
          (ngModelChange)="tankId.set($event)"
          [disabled]="!!data.movimento"
        >
          @for (c of data.cisterne; track c.id) {
            <mat-option [value]="c.id">{{ c.name }} · {{ litri(c.stockLiters) }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      @if (rifornimento) {
        <mat-form-field>
          <mat-label>Mezzo</mat-label>
          <mat-select [(ngModel)]="mezzo" [disabled]="!data.registro">
            @for (m of data.mezzi; track m.id) {
              <mat-option [value]="m.id"
                >{{ m.name }}{{ m.serial ? ' (' + m.serial + ')' : '' }}</mat-option
              >
            }
          </mat-select>
          @if (!data.mezzi.length) {
            <mat-hint>Sul cantiere non ci sono mezzi con scheda</mat-hint>
          }
        </mat-form-field>
      }
      <app-campo-data etichetta="Data" [(valore)]="giorno" [disabilitato]="!dataLibera" />
      <mat-form-field>
        <mat-label>Litri</mat-label>
        <input
          matInput
          inputmode="decimal"
          [ngModel]="quanti()"
          (ngModelChange)="quanti.set($event)"
          [disabled]="!litriLiberi"
          required
        />
        <span matTextSuffix>l</span>
        <mat-hint>{{ limiteTesto() }}</mat-hint>
        @if (oltre()) {
          <mat-error>Oltre il limite</mat-error>
        }
      </mat-form-field>
      @if (rifornimento) {
        <mat-form-field>
          <mat-label>Contaore del mezzo</mat-label>
          <input matInput inputmode="decimal" [(ngModel)]="contaore" [disabled]="!data.registro" />
          <span matTextSuffix>h</span>
          <mat-hint>Serve a calcolare il consumo medio</mat-hint>
        </mat-form-field>
      } @else if (data.prezzi) {
        <mat-form-field>
          <mat-label>Prezzo al litro</mat-label>
          <input matInput inputmode="decimal" [(ngModel)]="prezzo" />
          <span matTextSuffix>€/l</span>
          <mat-hint>Entra nei costi del cantiere</mat-hint>
        </mat-form-field>
        <mat-form-field>
          <mat-label>Fornitore</mat-label>
          <input matInput [(ngModel)]="fornitore" maxlength="200" />
        </mat-form-field>
      }
      <mat-form-field>
        <mat-label>Note</mat-label>
        <input matInput [(ngModel)]="note" maxlength="500" [disabled]="!data.registro" />
      </mat-form-field>
      @if (oltre()) {
        <p class="errore" role="alert">{{ limiteTesto() }}: correggi i litri.</p>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button mat-dialog-close type="button">Annulla</button>
      <button mat-flat-button type="button" [disabled]="!valido()" (click)="salva()">
        {{ rifornimento ? 'Registra il rifornimento' : 'Registra il carico' }}
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .campi {
      display: flex;
      flex-direction: column;
      gap: 4px;
      min-width: min(400px, 80vw);
    }
    .errore {
      margin: 0;
      font: var(--mat-sys-body-medium);
      color: var(--mat-sys-error);
    }
  `,
})
export class MovimentoGasolioDialog {
  protected readonly data = inject<DatiDialogoMovimento>(MAT_DIALOG_DATA);
  private readonly ref = inject(MatDialogRef<MovimentoGasolioDialog, DatiMovimento>);
  protected readonly litri = litri;
  private readonly m = this.data.movimento;
  protected readonly rifornimento = (this.m?.kind ?? this.data.tipo) === 'refuel';
  protected readonly titolo = this.rifornimento
    ? this.m
      ? 'Modifica il rifornimento'
      : 'Rifornisci un mezzo'
    : this.m
      ? 'Modifica il carico'
      : 'Carico in cisterna';
  protected readonly tankId = signal(
    this.m?.tankId ?? this.data.tankId ?? this.data.cisterne[0]?.id,
  );
  protected readonly quanti = signal<string | number>(this.m?.liters ?? '');
  /** Un carico con il prezzo fa il costo del cantiere: litri e data li cambia solo chi può correggerlo. */
  private readonly conPrezzo = this.m?.kind === 'load' && this.m.unitPrice != null;
  protected readonly dataLibera = this.data.registro && (!this.conPrezzo || this.data.corregge);
  protected readonly litriLiberi = this.data.registro ? this.dataLibera : this.data.prezzi;
  protected mezzo = this.m?.equipmentId ?? null;
  protected giorno = this.m?.movementDate ?? oggiIso();
  protected contaore: string | number = this.m?.hourMeter ?? '';
  protected prezzo: string | number = this.m?.unitPrice ?? '';
  protected fornitore = this.m?.supplier ?? '';
  protected note = this.m?.notes ?? '';

  /** Litri ammessi: nel rifornimento quelli in cisterna, nel carico lo spazio libero (il movimento escluso). */
  private readonly limite = computed(() => {
    const c = this.data.cisterne.find((x) => x.id === this.tankId());
    if (!c) return 0;
    const proprio = this.m ? (this.m.kind === 'load' ? -this.m.liters : this.m.liters) : 0;
    const disponibile = c.stockLiters + proprio;
    return Math.max(0, this.rifornimento ? disponibile : c.capacityLiters - disponibile);
  });
  protected readonly limiteTesto = computed(() =>
    this.rifornimento
      ? `In cisterna: ${litri(this.limite())}`
      : `Spazio libero: ${litri(this.limite())}`,
  );
  protected readonly oltre = computed(() => (numero(this.quanti()) ?? 0) > this.limite() + 0.05);

  protected valido(): boolean {
    const l = numero(this.quanti());
    return (
      !!this.tankId() &&
      !!this.giorno &&
      l !== null &&
      l > 0 &&
      !this.oltre() &&
      (!this.rifornimento || !!this.mezzo)
    );
  }

  protected salva(): void {
    this.ref.close({
      tankId: this.tankId() ?? '',
      kind: this.rifornimento ? 'refuel' : 'load',
      movementDate: this.giorno,
      liters: numero(this.quanti()) ?? 0,
      equipmentId: this.rifornimento ? this.mezzo : null,
      hourMeter: this.rifornimento ? numero(this.contaore) : null,
      supplier: this.rifornimento ? null : this.fornitore.trim() || null,
      unitPrice: this.rifornimento ? null : numero(this.prezzo, 4),
      notes: this.note.trim() || null,
    });
  }
}
