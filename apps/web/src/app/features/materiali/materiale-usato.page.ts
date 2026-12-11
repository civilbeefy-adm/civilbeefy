import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { CampoDataComponent } from '../../shared/campo-data.component';
import { openConfirm } from '../../shared/dialogo-conferma';
import { CantieriService } from '../cantieri/cantieri.service';
import { DdtService, Materiale, MaterialiService, VoceWbs } from './materiali.service';
import { MaterialeUsato, MaterialeUsatoService } from './materiale-usato.service';

const CHIAVE_CANTIERE = 'materiali.usato.cantiere';

interface Opzione {
  id: string;
  etichetta: string;
}

function oggi(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function dataIt(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

/**
 * «Materiale usato» (voce 1.14c), pensata per il telefono: cantiere, materiale, quantità, voce WBS facoltativa e
 * «Registra». Sotto, gli ultimi registrati: i propri per l'operaio, tutti quelli del cantiere per chi controlla i DDT
 * (che li può correggere). Ogni scarico toglie dalla giacenza del cantiere.
 */
@Component({
  selector: 'app-materiale-usato',
  imports: [
    CampoDataComponent,
    FormsModule,
    MatAutocompleteModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
  ],
  template: `
    <div class="page">
      <div class="page-header">
        <h1>Materiale usato</h1>
        <span class="subtitle">Toglie dalla giacenza del cantiere</span>
      </div>

      @if (offline()) {
        <p class="offline" role="status">
          <mat-icon aria-hidden="true">cloud_off</mat-icon>Sei offline: quello che registri parte
          quando torna la rete.
        </p>
      }

      <section
        class="modulo"
        [class.in-modifica]="inModifica()"
        aria-label="Registra il materiale usato"
      >
        @if (inModifica()) {
          <p class="avviso-modifica">
            <mat-icon aria-hidden="true">edit</mat-icon>Stai correggendo una riga
          </p>
        }
        <mat-form-field>
          <mat-label>Cantiere</mat-label>
          <mat-select
            [ngModel]="cantiere()"
            (ngModelChange)="scegliCantiere($event)"
            data-testid="used-site"
          >
            @for (c of cantieri(); track c.id) {
              <mat-option [value]="c.id">{{ c.etichetta }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
        <mat-form-field>
          <mat-label>Materiale</mat-label>
          <input
            matInput
            [ngModel]="materiale() ?? ricerca()"
            (ngModelChange)="cercaMateriale($event)"
            [matAutocomplete]="auto"
            data-testid="used-material"
          />
          <mat-icon matSuffix aria-hidden="true">search</mat-icon>
          <mat-autocomplete #auto="matAutocomplete" [displayWith]="nomeDi">
            @for (m of materialiFiltrati(); track m.id) {
              <mat-option [value]="m">
                {{ m.name }}
                <span class="giacenza">
                  · in cantiere {{ numero(m.quantityStock) }} {{ m.unit }}</span
                >
              </mat-option>
            }
          </mat-autocomplete>
          @if (materiale(); as m) {
            <mat-hint>In cantiere: {{ numero(m.quantityStock) }} {{ m.unit }}</mat-hint>
          }
        </mat-form-field>
        <div class="due">
          <mat-form-field>
            <mat-label>Quantità usata</mat-label>
            <input
              matInput
              type="number"
              inputmode="decimal"
              min="0"
              step="any"
              [(ngModel)]="quantita"
              data-testid="used-quantity"
            />
            <span matTextSuffix>{{ materiale()?.unit ?? '' }}</span>
          </mat-form-field>
          <app-campo-data etichetta="Giorno" [(valore)]="giorno" />
        </div>
        <mat-form-field>
          <mat-label>Voce WBS (facoltativa)</mat-label>
          <mat-select [(ngModel)]="wbs">
            <mat-option [value]="null">Nessuna</mat-option>
            @for (v of vociWbs(); track v.id) {
              <mat-option [value]="v.id">{{ v.code }} {{ v.name }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
        <mat-form-field>
          <mat-label>Nota</mat-label>
          <input
            matInput
            [(ngModel)]="nota"
            maxlength="1000"
            placeholder="Es. getto solaio piano primo"
          />
        </mat-form-field>
        <div class="azioni">
          @if (inModifica()) {
            <button mat-button (click)="annulla()">Annulla</button>
          }
          <button
            mat-flat-button
            class="registra"
            [disabled]="!valido()"
            (click)="registra()"
            data-testid="used-save"
          >
            <mat-icon>{{ inModifica() ? 'save' : 'remove_circle_outline' }}</mat-icon>{{
              inModifica() ? 'Salva la correzione' : 'Registra'
            }}
          </button>
        </div>
      </section>

      <h2 class="sezione">{{ tutti() ? 'Registrati nei cantieri' : 'Registrati da te' }}</h2>
      @if (caricamento()) {
        <p class="sotto">Caricamento…</p>
      } @else if (righeVisibili().length === 0) {
        <section class="vuoto">
          <mat-icon aria-hidden="true">inventory_2</mat-icon>
          <h3>Ancora niente</h3>
          <p>Quello che registri compare qui, raggruppato per giorno.</p>
        </section>
      } @else {
        @for (g of perGiorno(); track g.giorno) {
          <h3 class="giorno">{{ data(g.giorno) }}</h3>
          <ul class="righe">
            @for (r of g.righe; track r.id) {
              <li>
                <span class="cosa">
                  <strong>{{ nomeMateriale(r.materialId) }}</strong>
                  <span class="sotto">
                    {{ nomeCantiere(r.siteId) }}{{ r.note ? ' · ' + r.note : '' }}
                  </span>
                </span>
                <span class="qta num">{{ numero(r.quantity) }} {{ unita(r.materialId) }}</span>
                @if (puoCorreggere(r)) {
                  <span class="comandi">
                    <button
                      mat-icon-button
                      (click)="modifica(r)"
                      [attr.aria-label]="'Correggi ' + nomeMateriale(r.materialId)"
                    >
                      <mat-icon>edit</mat-icon>
                    </button>
                    <button
                      mat-icon-button
                      (click)="elimina(r)"
                      [attr.aria-label]="'Elimina ' + nomeMateriale(r.materialId)"
                    >
                      <mat-icon>delete_outline</mat-icon>
                    </button>
                  </span>
                }
              </li>
            }
          </ul>
        }
      }
    </div>
  `,
  styles: `
    .offline {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 10px 16px;
      margin: 0 0 16px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface-container-high);
      color: var(--mat-sys-on-surface-variant);
    }
    .modulo {
      display: flex;
      flex-direction: column;
      gap: 4px;
      max-width: 640px;
      padding: 20px 20px 16px;
      margin-bottom: 28px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface-container-low);
    }
    .modulo.in-modifica {
      border-color: var(--mat-sys-primary);
    }
    .avviso-modifica {
      display: flex;
      align-items: center;
      gap: 6px;
      margin: 0 0 8px;
      color: var(--mat-sys-primary);
      font: var(--mat-sys-label-large);
    }
    .due {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
    }
    .giacenza {
      color: var(--mat-sys-on-surface-variant);
    }
    .azioni {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
    }
    .registra {
      min-width: 180px;
      height: 48px;
    }
    .sezione {
      margin: 0 0 8px;
      font: var(--mat-sys-title-medium);
    }
    .giorno {
      margin: 16px 0 6px;
      font: var(--mat-sys-label-large);
      color: var(--mat-sys-on-surface-variant);
    }
    .righe {
      list-style: none;
      max-width: 820px;
      margin: 0;
      padding: 0;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface);
      overflow: hidden;
    }
    .righe li {
      display: grid;
      grid-template-columns: 1fr auto auto;
      align-items: center;
      gap: 12px;
      min-height: 56px;
      padding: 6px 8px 6px 16px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .righe li:last-child {
      border-bottom: 0;
    }
    .cosa {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .sotto {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .qta {
      font: var(--mat-sys-title-small);
    }
    .num {
      font-variant-numeric: tabular-nums;
    }
    .comandi {
      display: flex;
    }
    .vuoto {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 6px;
      max-width: 640px;
      padding: 40px 24px;
      text-align: center;
      border: 1px dashed var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
      color: var(--mat-sys-on-surface-variant);
    }
    .vuoto mat-icon {
      font-size: 36px;
      width: 36px;
      height: 36px;
      color: var(--mat-sys-primary);
    }
    .vuoto h3 {
      margin: 0;
      font: var(--mat-sys-title-small);
      color: var(--mat-sys-on-surface);
    }
    .vuoto p {
      margin: 0;
    }
    @media (max-width: 600px) {
      .modulo {
        padding: 16px 12px 12px;
      }
      .registra {
        width: 100%;
      }
      .due {
        grid-template-columns: 1fr;
        gap: 0;
      }
    }
  `,
})
export class MaterialeUsatoPage implements OnInit {
  private readonly service = inject(MaterialeUsatoService);
  private readonly materialiService = inject(MaterialiService);
  private readonly ddt = inject(DdtService);
  private readonly cantieriService = inject(CantieriService);
  private readonly profile = inject(ProfiloService);
  private readonly dialog = inject(MatDialog);
  private readonly snack = inject(MatSnackBar);

  readonly data = dataIt;
  readonly caricamento = signal(true);
  readonly offline = signal(false);
  readonly cantieri = signal<Opzione[]>([]);
  readonly cantiere = signal('');
  readonly materiali = signal<Materiale[]>([]);
  readonly vociWbs = signal<VoceWbs[]>([]);
  readonly righe = signal<MaterialeUsato[]>([]);
  readonly ricerca = signal('');
  readonly materialeId = signal<string | null>(null);
  readonly inModifica = signal<MaterialeUsato | null>(null);

  quantita: number | null = null;
  giorno = oggi();
  wbs: string | null = null;
  nota = '';

  /** Chi controlla i DDT vede e corregge le righe di tutti. */
  readonly tutti = computed(() => this.profile.hasPermission('materiali-ddt:edit'));
  readonly materiale = computed(() => this.materiali().find((m) => m.id === this.materialeId()));
  readonly materialiFiltrati = computed(() => {
    const q = this.ricerca().trim().toLocaleLowerCase('it');
    return this.materiali()
      .filter((m) => m.active && (!q || m.name.toLocaleLowerCase('it').includes(q)))
      .sort((a, b) => Number(b.quantityStock > 0) - Number(a.quantityStock > 0))
      .slice(0, 50);
  });
  readonly righeVisibili = computed(() =>
    this.righe().filter((r) => !this.tutti() || !this.cantiere() || r.siteId === this.cantiere()),
  );
  readonly perGiorno = computed(() => {
    const gruppi = new Map<string, MaterialeUsato[]>();
    for (const r of this.righeVisibili()) {
      gruppi.set(r.movementDate, [...(gruppi.get(r.movementDate) ?? []), r]);
    }
    return [...gruppi.entries()].map(([giorno, righe]) => ({ giorno, righe }));
  });

  numero(n: number | null | undefined): string {
    return (n ?? 0).toLocaleString('it-IT', { maximumFractionDigits: 3 });
  }

  async ngOnInit(): Promise<void> {
    try {
      const [cantieri, righe] = await Promise.all([this.caricaCantieri(), this.service.load()]);
      this.cantieri.set(cantieri);
      this.righe.set(righe.righe);
      this.offline.set(righe.offline);
      const ricordato = localStorage.getItem(CHIAVE_CANTIERE);
      const scelto = cantieri.find((c) => c.id === ricordato) ?? cantieri[0];
      if (scelto) await this.scegliCantiere(scelto.id);
    } finally {
      this.caricamento.set(false);
    }
  }

  private async caricaCantieri(): Promise<Opzione[]> {
    try {
      return (await this.cantieriService.load())
        .filter((c) => c.status !== 'closed')
        .map((c) => ({ id: c.id, etichetta: `${c.code ? c.code + ' · ' : ''}${c.name}` }));
    } catch {
      return [];
    }
  }

  async scegliCantiere(id: string): Promise<void> {
    this.cantiere.set(id);
    localStorage.setItem(CHIAVE_CANTIERE, id);
    this.wbs = null;
    const [materiali, wbs] = await Promise.all([
      this.materialiService.load(id).catch(() => ({ materiali: [] as Materiale[], offline: true })),
      this.ddt.wbs(id).catch(() => [] as VoceWbs[]),
    ]);
    this.materiali.set(materiali.materiali);
    this.vociWbs.set(wbs);
  }

  /** Il campo riceve il testo scritto oppure, scelta un'opzione, il materiale. */
  cercaMateriale(valore: string | Materiale | null): void {
    if (valore && typeof valore === 'object') {
      this.materialeId.set(valore.id);
      this.ricerca.set('');
      return;
    }
    this.ricerca.set(valore ?? '');
    this.materialeId.set(null);
  }

  readonly nomeDi = (v: string | Materiale | null): string =>
    v && typeof v === 'object' ? v.name : (v ?? '');

  nomeMateriale(id: string): string {
    return this.materiali().find((m) => m.id === id)?.name ?? 'Materiale';
  }

  unita(id: string): string {
    return this.materiali().find((m) => m.id === id)?.unit ?? '';
  }

  nomeCantiere(id: string): string {
    return this.cantieri().find((c) => c.id === id)?.etichetta ?? '';
  }

  puoCorreggere(r: MaterialeUsato): boolean {
    return this.tutti() || r.createdBy === this.profile.me()?.userId;
  }

  valido(): boolean {
    const q = Number(this.quantita);
    return !!this.cantiere() && !!this.materialeId() && q > 0 && !!this.giorno;
  }

  async registra(): Promise<void> {
    if (!this.valido()) return;
    const dati = {
      siteId: this.cantiere(),
      materialId: this.materialeId()!,
      quantity: Number(this.quantita),
      wbsTaskId: this.wbs,
      movementDate: this.giorno,
      note: this.nota.trim() || null,
    };
    const riga = this.inModifica();
    if (riga) {
      await this.service.salva(riga, dati);
      this.snack.open('Correzione salvata', undefined, { duration: 3000 });
    } else {
      await this.service.registra(dati);
      const m = this.materiale();
      this.snack.open(
        `Registrato: ${this.numero(dati.quantity)} ${m?.unit ?? ''} di ${m?.name ?? ''}`,
        undefined,
        {
          duration: 3000,
        },
      );
    }
    this.annulla();
    await this.ricarica();
  }

  modifica(r: MaterialeUsato): void {
    this.inModifica.set(r);
    void this.scegliCantiere(r.siteId).then(() => {
      this.materialeId.set(r.materialId);
      this.wbs = r.wbsTaskId;
    });
    this.quantita = r.quantity;
    this.giorno = r.movementDate;
    this.nota = r.note ?? '';
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  annulla(): void {
    this.inModifica.set(null);
    this.materialeId.set(null);
    this.ricerca.set('');
    this.quantita = null;
    this.nota = '';
    this.giorno = oggi();
  }

  async elimina(r: MaterialeUsato): Promise<void> {
    const ok = await openConfirm(this.dialog, {
      title: 'Eliminare questa riga?',
      message: `${this.numero(r.quantity)} ${this.unita(r.materialId)} di ${this.nomeMateriale(r.materialId)} tornano nella giacenza.`,
      confirm: 'Elimina',
    });
    if (!ok) return;
    await this.service.elimina(r);
    await this.ricarica();
  }

  private async ricarica(): Promise<void> {
    const [righe, materiali] = await Promise.all([
      this.service.load(),
      this.materialiService.load(this.cantiere()).catch(() => null),
    ]);
    this.righe.set(righe.righe);
    this.offline.set(righe.offline);
    if (materiali) this.materiali.set(materiali.materiali);
  }
}
