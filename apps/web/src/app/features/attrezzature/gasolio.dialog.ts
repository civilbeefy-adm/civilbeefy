import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { CampoDataComponent } from '../../shared/campo-data.component';
import { Attrezzatura, oggiIso } from './attrezzature.model';
import { Cisterna, MovimentoGasolio, TipoMovimento, effetto, litri } from './gasolio.model';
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
 * «Carico» di gasolio nella cisterna, «Rifornisci un mezzo» dalla cisterna o «Travasa» in un'altra cisterna dello stesso
 * cantiere (voce 1.16i). I litri sono vincolati a quello che c'è (rifornimento, travaso) e allo spazio libero (carico,
 * cisterna di arrivo del travaso); il prezzo lo vede e lo scrive solo chi ha il permesso dei prezzi.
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
        <mat-label>{{ travaso ? 'Dalla cisterna' : 'Cisterna' }}</mat-label>
        <mat-select
          [ngModel]="tankId()"
          (ngModelChange)="cambiaPartenza($event)"
          [disabled]="!!data.movimento"
        >
          @for (c of data.cisterne; track c.id) {
            <mat-option [value]="c.id">{{ c.name }} · {{ litri(c.stockLiters) }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      @if (travaso) {
        <mat-form-field>
          <mat-label>Alla cisterna</mat-label>
          <mat-select
            [ngModel]="arrivo()"
            (ngModelChange)="arrivo.set($event)"
            [disabled]="!!data.movimento"
          >
            @for (c of arrivi(); track c.id) {
              <mat-option [value]="c.id"
                >{{ c.name }} · {{ litri(c.stockLiters) }} su
                {{ litri(c.capacityLiters) }}</mat-option
              >
            }
          </mat-select>
        </mat-form-field>
      }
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
      } @else if (!travaso && data.prezzi) {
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
        {{ etichettaSalva }}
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
  private readonly tipo: TipoMovimento = this.m?.kind ?? this.data.tipo;
  protected readonly rifornimento = this.tipo === 'refuel';
  protected readonly travaso = this.tipo === 'transfer';
  protected readonly titolo = {
    refuel: this.m ? 'Modifica il rifornimento' : 'Rifornisci un mezzo',
    load: this.m ? 'Modifica il carico' : 'Carico in cisterna',
    transfer: this.m ? 'Modifica il travaso' : "Travasa in un'altra cisterna",
  }[this.tipo];
  protected readonly etichettaSalva = {
    refuel: 'Registra il rifornimento',
    load: 'Registra il carico',
    transfer: 'Registra il travaso',
  }[this.tipo];
  protected readonly tankId = signal(
    this.m?.tankId ?? this.data.tankId ?? this.data.cisterne[0]?.id,
  );
  /** Cisterne in cui si può travasare: tutte quelle del cantiere tranne quella di partenza. */
  protected readonly arrivi = computed(() =>
    this.data.cisterne.filter((c) => c.id !== this.tankId()),
  );
  protected readonly arrivo = signal<string | undefined>(
    this.m?.targetTankId ?? this.arrivi()[0]?.id,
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

  /**
   * Litri ammessi, il movimento che si modifica escluso: nel rifornimento quelli in cisterna, nel carico lo spazio
   * libero, nel travaso il minore tra il gasolio nella cisterna di partenza e lo spazio in quella di arrivo.
   */
  private readonly limiti = computed(() => {
    const giacenzaSenza = (c: Cisterna) => c.stockLiters - (this.m ? effetto(this.m, c.id) : 0);
    const partenza = this.data.cisterne.find((x) => x.id === this.tankId());
    const arrivo = this.data.cisterne.find((x) => x.id === this.arrivo());
    const inCisterna = partenza ? Math.max(0, giacenzaSenza(partenza)) : 0;
    const spazio = (c?: Cisterna) => (c ? Math.max(0, c.capacityLiters - giacenzaSenza(c)) : 0);
    return { inCisterna, spazio: spazio(this.travaso ? arrivo : partenza) };
  });
  private readonly limite = computed(() => {
    const { inCisterna, spazio } = this.limiti();
    if (this.travaso) return Math.min(inCisterna, spazio);
    return this.rifornimento ? inCisterna : spazio;
  });
  protected readonly limiteTesto = computed(() => {
    const { inCisterna, spazio } = this.limiti();
    if (this.travaso) {
      return `In partenza: ${litri(inCisterna)} · spazio in arrivo: ${litri(spazio)}`;
    }
    return this.rifornimento
      ? `In cisterna: ${litri(inCisterna)}`
      : `Spazio libero: ${litri(spazio)}`;
  });
  protected readonly oltre = computed(() => (numero(this.quanti()) ?? 0) > this.limite() + 0.05);

  protected valido(): boolean {
    const l = numero(this.quanti());
    return (
      !!this.tankId() &&
      !!this.giorno &&
      l !== null &&
      l > 0 &&
      !this.oltre() &&
      (!this.rifornimento || !!this.mezzo) &&
      (!this.travaso || (!!this.arrivo() && this.arrivo() !== this.tankId()))
    );
  }

  /** Cambiando la partenza, l'arrivo non può restare la stessa cisterna. */
  protected cambiaPartenza(id: string): void {
    this.tankId.set(id);
    if (this.arrivo() === id) this.arrivo.set(this.arrivi()[0]?.id);
  }

  protected salva(): void {
    this.ref.close({
      tankId: this.tankId() ?? '',
      kind: this.tipo,
      movementDate: this.giorno,
      liters: numero(this.quanti()) ?? 0,
      targetTankId: this.travaso ? (this.arrivo() ?? null) : null,
      equipmentId: this.rifornimento ? this.mezzo : null,
      hourMeter: this.rifornimento ? numero(this.contaore) : null,
      supplier: this.tipo === 'load' ? this.fornitore.trim() || null : null,
      unitPrice: this.tipo === 'load' ? numero(this.prezzo, 4) : null,
      notes: this.note.trim() || null,
    });
  }
}
