import { HttpErrorResponse } from '@angular/common/http';
import { Component, OnInit, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatSelectModule } from '@angular/material/select';
import { AvvisiService } from '../../shared/avvisi';
import { firstValueFrom } from 'rxjs';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { CantieriService } from '../cantieri/cantieri.service';
import { Attrezzatura, dataIt, mezziConOre } from './attrezzature.model';
import { AttrezzatureService } from './attrezzature.service';
import {
  CisternaDialog,
  DatiDialogoCisterna,
  DatiDialogoMovimento,
  MovimentoGasolioDialog,
} from './gasolio.dialog';
import { esportaGasolio } from './gasolio.excel';
import {
  Cisterna,
  MovimentoGasolio,
  SOGLIA_RISERVA,
  TipoMovimento,
  consumi,
  inRiserva,
  litri,
  quota,
} from './gasolio.model';
import { DatiCisterna, DatiMovimento, GasolioService } from './gasolio.service';
import { CantiereCorrenteService } from '../../core/cantiere-corrente/cantiere-corrente.service';
import { MIGLIAIA_SEMPRE } from '../../shared/euro';

const EURO = new Intl.NumberFormat('it-IT', {
  style: 'currency',
  currency: 'EUR',
  ...MIGLIAIA_SEMPRE,
});

/**
 * Registro gasolio (voce 1.16d): le cisterne del cantiere con la giacenza (avviso sotto il 20%), i carichi, i
 * rifornimenti dei mezzi, i travasi tra cisterne (voce 1.16i), il consumo medio per mezzo e l'export in Excel. Litri e rifornimenti li registrano tutti i
 * ruoli di cantiere; il prezzo al litro dei carichi solo Amministrativo e Manager.
 */
@Component({
  selector: 'app-gasolio',
  imports: [
    FormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatMenuModule,
    MatSelectModule,
  ],
  template: `
    <div class="page">
      <div class="page-header">
        <h1>Registro gasolio</h1>
        <p class="sotto">
          Il gasolio che entra nelle cisterne del cantiere e quello che va ai mezzi.
        </p>
      </div>

      <div class="comandi">
        <span class="spazio"></span>
        @if (movimenti().length) {
          <button mat-stroked-button type="button" (click)="esporta()">
            <mat-icon>download</mat-icon>Esporta in Excel
          </button>
        }
        @if (puoCisterne() && siteId()) {
          <button mat-stroked-button type="button" (click)="cisterna()">
            <mat-icon>add</mat-icon>Aggiungi una cisterna
          </button>
        }
      </div>

      @if (offline()) {
        <p class="avviso" role="status">
          <mat-icon aria-hidden="true">cloud_off</mat-icon>Sei offline: vedi i dati salvati su
          questo dispositivo. Quello che registri parte appena torna la rete.
        </p>
      }

      @if (caricamento()) {
        <div class="scheletro" aria-busy="true" aria-label="Caricamento"></div>
      } @else if (!siteId()) {
        <div class="vuoto">
          <mat-icon aria-hidden="true">location_city</mat-icon>
          <p>Nessun cantiere aperto.</p>
        </div>
      } @else if (!cisterne().length) {
        <div class="vuoto">
          <mat-icon aria-hidden="true">local_gas_station</mat-icon>
          <p>Su questo cantiere non ci sono cisterne.</p>
          @if (puoCisterne()) {
            <button mat-flat-button type="button" (click)="cisterna()">
              Aggiungi una cisterna
            </button>
          } @else {
            <p class="piccolo">Chiedi al capocantiere di aggiungerla.</p>
          }
        </div>
      } @else {
        <section class="cisterne" aria-label="Cisterne">
          @for (c of cisterne(); track c.id) {
            <article class="cisterna" [class.riserva]="inRiserva(c)">
              <div
                class="livello"
                role="meter"
                [attr.aria-valuenow]="c.stockLiters"
                aria-valuemin="0"
                [attr.aria-valuemax]="c.capacityLiters"
                [attr.aria-label]="'Giacenza di ' + c.name"
              >
                <div class="pieno" [style.height.%]="quota(c) * 100"></div>
                <div class="tacca" [style.bottom.%]="soglia * 100"></div>
              </div>
              <div class="dati">
                <div class="testa">
                  <h2>{{ c.name }}</h2>
                  @if (puoCisterne()) {
                    <button
                      mat-icon-button
                      type="button"
                      [matMenuTriggerFor]="menuCisterna"
                      [attr.aria-label]="'Altro per ' + c.name"
                    >
                      <mat-icon>more_vert</mat-icon>
                    </button>
                    <mat-menu #menuCisterna="matMenu">
                      <button mat-menu-item type="button" (click)="cisterna(c)">
                        <mat-icon>edit</mat-icon>Modifica
                      </button>
                      <button mat-menu-item type="button" (click)="togliCisterna(c)">
                        <mat-icon>delete</mat-icon>Togli la cisterna
                      </button>
                    </mat-menu>
                  }
                </div>
                <p class="giacenza">{{ litri(c.stockLiters) }}</p>
                <p class="capacita">su {{ litri(c.capacityLiters) }} · {{ percento(c) }}</p>
                @if (inRiserva(c)) {
                  <p class="etichetta-riserva">
                    <mat-icon aria-hidden="true">warning</mat-icon>Sotto il 20%: da ricaricare
                  </p>
                }
                @if (puoRegistrare()) {
                  <div class="azioni">
                    <button mat-flat-button type="button" (click)="movimento('refuel', c.id)">
                      <mat-icon>agriculture</mat-icon>Rifornisci un mezzo
                    </button>
                    <button mat-stroked-button type="button" (click)="movimento('load', c.id)">
                      <mat-icon>local_shipping</mat-icon>Carico
                    </button>
                    @if (cisterne().length > 1) {
                      <button
                        mat-stroked-button
                        type="button"
                        (click)="movimento('transfer', c.id)"
                      >
                        <mat-icon>swap_horiz</mat-icon>Travasa
                      </button>
                    }
                  </div>
                }
              </div>
            </article>
          }
        </section>

        <div class="colonne">
          <section class="blocco movimenti" aria-labelledby="titolo-movimenti">
            <h2 id="titolo-movimenti">Movimenti</h2>
            @if (!movimenti().length) {
              <p class="piccolo">Nessun carico, rifornimento o travaso registrato.</p>
            } @else {
              <ul class="elenco">
                @for (m of movimenti(); track m.id) {
                  <li>
                    <mat-icon class="icona" [class.carico]="m.kind === 'load'" aria-hidden="true">
                      {{ icone[m.kind] }}
                    </mat-icon>
                    <div class="riga">
                      <span class="cosa">
                        {{
                          m.kind === 'load'
                            ? 'Carico'
                            : m.kind === 'transfer'
                              ? 'Travaso'
                              : nomeMezzo(m.equipmentId)
                        }}
                      </span>
                      <span class="dettaglio">
                        {{ dataIt(m.movementDate) }} · {{ nomeCisterna(m.tankId) }}
                        @if (m.targetTankId) {
                          → {{ nomeCisterna(m.targetTankId) }}
                        }
                        @if (m.hourMeter != null) {
                          · contaore {{ m.hourMeter }} h
                        }
                        @if (m.supplier) {
                          · {{ m.supplier }}
                        }
                      </span>
                    </div>
                    <div class="quanto">
                      <span class="litri">{{ segni[m.kind] }}{{ litri(m.liters) }}</span>
                      @if (vedePrezzi() && m.kind === 'load') {
                        <span class="prezzo">{{ prezzo(m) }}</span>
                      }
                    </div>
                    @if (puoModificare(m)) {
                      <button
                        mat-icon-button
                        type="button"
                        [matMenuTriggerFor]="menuMov"
                        aria-label="Altro per il movimento"
                      >
                        <mat-icon>more_vert</mat-icon>
                      </button>
                      <mat-menu #menuMov="matMenu">
                        <button
                          mat-menu-item
                          type="button"
                          (click)="movimento(m.kind, m.tankId, m)"
                        >
                          <mat-icon>edit</mat-icon
                          >{{ puoRegistrare() ? 'Modifica' : 'Correggi il carico' }}
                        </button>
                        <button mat-menu-item type="button" (click)="cancella(m)">
                          <mat-icon>delete</mat-icon>Cancella
                        </button>
                      </mat-menu>
                    }
                  </li>
                }
              </ul>
            }
          </section>

          <section class="blocco" aria-labelledby="titolo-consumi">
            <h2 id="titolo-consumi">Consumo dei mezzi</h2>
            @if (!consumiMezzi().length) {
              <p class="piccolo">Nessun rifornimento ai mezzi.</p>
            } @else {
              <table class="consumi">
                <thead>
                  <tr>
                    <th scope="col">Mezzo</th>
                    <th scope="col">Litri dati</th>
                    <th scope="col">Consumo medio</th>
                  </tr>
                </thead>
                <tbody>
                  @for (c of consumiMezzi(); track c.equipmentId) {
                    <tr>
                      <th scope="row">{{ nomeMezzo(c.equipmentId) }}</th>
                      <td>{{ litri(c.litri) }}</td>
                      <td>
                        {{ c.litriOra != null ? c.litriOra.toLocaleString('it-IT') + ' l/h' : '—' }}
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
              <p class="piccolo">
                Il consumo medio usa il contaore: dal secondo rifornimento in poi, litri diviso ore
                lavorate. Il primo non conta, perché nel serbatoio c'era già del gasolio.
              </p>
            }
          </section>
        </div>
      }
    </div>
  `,
  styles: `
    .sotto,
    .piccolo {
      font: var(--mat-sys-body-medium);
      color: var(--mat-sys-on-surface-variant);
      margin: 4px 0 0;
      max-width: 720px;
    }
    .comandi {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px;
      margin: 16px 0;
    }
    .cantiere {
      min-width: 260px;
    }
    .spazio {
      flex: 1;
    }
    .avviso {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 12px 16px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
      font: var(--mat-sys-body-medium);
    }
    .scheletro {
      height: 240px;
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface-container);
    }
    .vuoto {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
      padding: 48px 16px;
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-large);
    }
    .vuoto mat-icon {
      width: 40px;
      height: 40px;
      font-size: 40px;
    }
    .cisterne {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
      gap: 16px;
    }
    .cisterna {
      display: flex;
      gap: 20px;
      padding: 20px;
      border-radius: var(--mat-sys-corner-extra-large);
      background: var(--mat-sys-surface-container-low);
      border: 1px solid var(--mat-sys-outline-variant);
    }
    .cisterna.riserva {
      border-color: var(--mat-sys-error);
    }
    /* La cisterna disegnata: il livello sale e scende con la giacenza, la tacca segna il 20%. */
    .livello {
      position: relative;
      flex: none;
      width: 56px;
      min-height: 168px;
      border-radius: 28px 28px var(--mat-sys-corner-medium) var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface-container-highest);
      overflow: hidden;
    }
    .pieno {
      position: absolute;
      inset: auto 0 0 0;
      background: var(--mat-sys-primary);
      transition: height 600ms cubic-bezier(0.2, 0, 0, 1);
    }
    .riserva .pieno {
      background: var(--mat-sys-error);
    }
    .tacca {
      position: absolute;
      left: 0;
      right: 0;
      border-top: 2px dashed var(--mat-sys-outline);
    }
    @media (prefers-reduced-motion: reduce) {
      .pieno {
        transition: none;
      }
    }
    .dati {
      flex: 1;
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .testa {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .testa h2 {
      margin: 0;
      font: var(--mat-sys-title-medium);
    }
    .giacenza {
      margin: 8px 0 0;
      font: var(--mat-sys-display-small);
      font-variant-numeric: tabular-nums;
      color: var(--mat-sys-on-surface);
    }
    .capacita {
      margin: 0;
      font: var(--mat-sys-body-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .etichetta-riserva {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      align-self: flex-start;
      margin: 12px 0 0;
      padding: 4px 12px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
      font: var(--mat-sys-label-large);
    }
    .etichetta-riserva mat-icon {
      width: 18px;
      height: 18px;
      font-size: 18px;
    }
    .azioni {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: auto;
      padding-top: 16px;
    }
    .colonne {
      display: grid;
      grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
      gap: 24px;
      margin-top: 32px;
    }
    @media (max-width: 900px) {
      .colonne {
        grid-template-columns: minmax(0, 1fr);
      }
    }
    .blocco h2 {
      margin: 0 0 8px;
      font: var(--mat-sys-title-large);
    }
    .elenco {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .elenco li {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 10px 0;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .icona {
      flex: none;
      color: var(--mat-sys-on-surface-variant);
    }
    .icona.carico {
      color: var(--mat-sys-primary);
    }
    .riga {
      flex: 1;
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .cosa {
      font: var(--mat-sys-body-large);
    }
    .dettaglio {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .quanto {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      font-variant-numeric: tabular-nums;
    }
    .litri {
      font: var(--mat-sys-title-small);
    }
    .prezzo {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .consumi {
      width: 100%;
      border-collapse: collapse;
      font: var(--mat-sys-body-medium);
      font-variant-numeric: tabular-nums;
    }
    .consumi th,
    .consumi td {
      padding: 8px 4px;
      text-align: right;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .consumi th:first-child {
      text-align: left;
    }
    .consumi thead th {
      font: var(--mat-sys-label-large);
      color: var(--mat-sys-on-surface-variant);
    }
  `,
})
export class GasolioPage implements OnInit {
  private readonly corrente = inject(CantiereCorrenteService);
  private readonly cantieriService = inject(CantieriService);
  private readonly attrezzature = inject(AttrezzatureService);
  private readonly service = inject(GasolioService);
  private readonly profilo = inject(ProfiloService);
  private readonly dialog = inject(MatDialog);
  private readonly avvisi = inject(AvvisiService);

  protected readonly soglia = SOGLIA_RISERVA;
  /** Il carico entra, il rifornimento esce, il travaso sposta il gasolio da una cisterna all'altra. */
  protected readonly icone: Record<TipoMovimento, string> = {
    load: 'south',
    refuel: 'north',
    transfer: 'swap_horiz',
  };
  protected readonly segni: Record<TipoMovimento, string> = {
    load: '+',
    refuel: '−',
    transfer: '',
  };
  protected readonly litri = litri;
  protected readonly quota = quota;
  protected readonly inRiserva = inRiserva;
  protected readonly dataIt = dataIt;
  protected readonly siteId = this.corrente.id;
  protected readonly mezzi = signal<Attrezzatura[]>([]);
  protected readonly cisterne = signal<Cisterna[]>([]);
  protected readonly movimenti = signal<MovimentoGasolio[]>([]);
  protected readonly offline = signal(false);
  protected readonly caricamento = signal(true);

  protected readonly puoRegistrare = computed(() =>
    this.profilo.permissions().has('attrezzature-gasolio:edit'),
  );
  protected readonly puoPrezzi = computed(() => this.profilo.permissions().has('fuel:price'));
  /** Corregge o cancella i carichi che hanno già il prezzo (risposta di Alex del 15/12/2026). */
  protected readonly puoCorreggere = computed(
    () => this.puoPrezzi() || this.profilo.permissions().has('fuel:correct'),
  );
  protected readonly puoCisterne = computed(() =>
    this.profilo.permissions().has('attrezzature-inventario:edit'),
  );
  /** Stessa regola del server: il prezzo lo vede chi lo inserisce e chi vede i costi delle attrezzature. */
  protected readonly vedePrezzi = computed(() => {
    const p = this.profilo.permissions();
    return (
      p.has('fuel:price') ||
      ['attrezzature-parco', 'attrezzature-noleggi'].some(
        (v) => p.has(`${v}:view`) || p.has(`${v}:edit`),
      )
    );
  });
  protected readonly consumiMezzi = computed(() =>
    consumi(this.movimenti()).sort((a, b) =>
      this.nomeMezzo(a.equipmentId).localeCompare(this.nomeMezzo(b.equipmentId), 'it'),
    ),
  );
  private readonly nomiMezzi = computed(
    () => new Map(this.mezzi().map((m) => [m.id, m.serial ? `${m.name} (${m.serial})` : m.name])),
  );

  constructor() {
    effect(() => {
      const siteId = this.siteId();
      if (siteId) {
        untracked(() => {
          this.cisterne.set([]);
          this.movimenti.set([]);
          void this.carica(siteId);
        });
      }
    });
  }

  async ngOnInit(): Promise<void> {
    await this.profilo.load();
    const [cantieri, mezzi] = await Promise.all([
      this.cantieriService.load(),
      this.attrezzature
        .load()
        .then((r) => r.attrezzature)
        .catch(() => [] as Attrezzatura[]),
    ]);
    this.mezzi.set(mezzi);
    if (!cantieri.length) {
      this.caricamento.set(false);
    }
  }

  protected percento(c: Cisterna): string {
    return `${Math.round(quota(c) * 100)}%`;
  }

  protected nomeMezzo(id: string | null): string {
    return (id && this.nomiMezzi().get(id)) || 'Mezzo';
  }

  protected nomeCisterna(id: string): string {
    return this.cisterne().find((c) => c.id === id)?.name ?? 'Cisterna';
  }

  protected prezzo(m: MovimentoGasolio): string {
    return m.unitPrice == null
      ? 'Senza prezzo'
      : `${EURO.format(m.unitPrice)}/l · ${EURO.format(m.unitPrice * m.liters)}`;
  }

  protected puoModificare(m: MovimentoGasolio): boolean {
    return this.puoRegistrare() || (this.puoPrezzi() && m.kind === 'load');
  }

  protected async cisterna(c?: Cisterna): Promise<void> {
    const siteId = this.siteId();
    if (!siteId) return;
    const dati = await firstValueFrom(
      this.dialog
        .open<CisternaDialog, DatiDialogoCisterna, DatiCisterna>(CisternaDialog, {
          data: { siteId, cisterna: c },
        })
        .afterClosed(),
    );
    if (!dati) return;
    if (c && dati.capacityLiters < c.stockLiters) {
      this.avvisi.avvisa(
        `In cisterna ci sono ${litri(c.stockLiters)}: la capacità non può essere minore`,
        'OK',
      );
      return;
    }
    await this.service.salvaCisterna(dati, c);
    await this.dopo(siteId, c ? 'Cisterna aggiornata' : 'Cisterna aggiunta');
  }

  protected async togliCisterna(c: Cisterna): Promise<void> {
    const siteId = this.siteId();
    if (!siteId) return;
    if (this.movimenti().some((m) => m.tankId === c.id)) {
      this.avvisi.avvisa('La cisterna ha dei movimenti: cancellali prima di toglierla', 'OK');
      return;
    }
    await this.service.cancellaCisterna(c);
    await this.dopo(siteId, 'Cisterna tolta');
  }

  protected async movimento(
    tipo: TipoMovimento,
    tankId: string,
    m?: MovimentoGasolio,
  ): Promise<void> {
    const siteId = this.siteId();
    if (!siteId) return;
    const dati = await firstValueFrom(
      this.dialog
        .open<MovimentoGasolioDialog, DatiDialogoMovimento, DatiMovimento>(MovimentoGasolioDialog, {
          data: {
            tipo,
            tankId,
            movimento: m,
            cisterne: this.cisterne(),
            mezzi: mezziConOre(this.mezzi(), siteId),
            prezzi: this.puoPrezzi(),
            registro: this.puoRegistrare(),
            corregge: this.puoCorreggere(),
          },
        })
        .afterClosed(),
    );
    if (!dati) return;
    await this.service.salvaMovimento(dati, siteId, m);
    await this.dopo(
      siteId,
      m
        ? 'Movimento aggiornato'
        : {
            load: 'Carico registrato',
            refuel: 'Rifornimento registrato',
            transfer: 'Travaso registrato',
          }[tipo],
    );
  }

  protected async cancella(m: MovimentoGasolio): Promise<void> {
    const siteId = this.siteId();
    if (!siteId) return;
    // Togliere un carico o un travaso toglie gasolio da una cisterna: deve esserci ancora.
    const daTogliere = m.kind === 'load' ? m.tankId : m.kind === 'transfer' ? m.targetTankId : null;
    if (daTogliere) {
      const c = this.cisterne().find((x) => x.id === daTogliere);
      if (c && c.stockLiters < m.liters) {
        this.avvisi.avvisa(
          'Questo gasolio è già stato dato ai mezzi: cancella prima i rifornimenti',
          'OK',
        );
        return;
      }
    }
    await this.service.cancellaMovimento(m);
    await this.dopo(siteId, 'Movimento cancellato');
  }

  protected async esporta(): Promise<void> {
    const cantiere = this.corrente.cantiere();
    const nome = cantiere
      ? `${cantiere.code ? cantiere.code + ' ' : ''}${cantiere.name}`
      : 'cantiere';
    await esportaGasolio(
      this.movimenti(),
      this.consumiMezzi(),
      (id) => this.nomeCisterna(id),
      (id) => this.nomeMezzo(id),
      this.vedePrezzi(),
      `Registro gasolio ${nome}.xlsx`,
    );
  }

  private async dopo(siteId: string, messaggio: string): Promise<void> {
    this.avvisi.avvisa(messaggio);
    await this.carica(siteId);
  }

  private async carica(siteId: string): Promise<void> {
    this.caricamento.set(!this.cisterne().length);
    try {
      const { cisterne, movimenti, offline } = await this.service.load(siteId);
      if (this.siteId() === siteId) {
        this.cisterne.set(cisterne);
        this.movimenti.set(movimenti);
        this.offline.set(offline);
      }
    } catch (e) {
      if (e instanceof HttpErrorResponse) {
        this.avvisi.avvisa('Registro gasolio non disponibile', 'OK');
      }
    } finally {
      this.caricamento.set(false);
    }
  }
}
