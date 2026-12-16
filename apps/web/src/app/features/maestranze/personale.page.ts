import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatMenuModule } from '@angular/material/menu';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { firstValueFrom } from 'rxjs';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { openConfirm } from '../../shared/dialogo-conferma';
import { euro } from '../../shared/euro';
import { UtentiService } from '../utenti/utenti.service';
import { CantieriService } from '../cantieri/cantieri.service';
import { ImportaPersonaleDialog } from './importa-personale.dialog';
import { ContestoImport, RigaImportPersona, esportaPersonale } from './personale.excel';
import { DatiDialogoPersona, EsitoDialogoPersona, Opzione, PersonaDialog } from './persona.dialog';
import {
  Dove,
  Gruppo,
  conteggi,
  conteggiCantiere,
  filtra,
  statoImpegno,
  testoImpegno,
  testoSquadra,
} from './personale.filtri';
import {
  ETICHETTE_TIPO,
  Persona,
  PersonaleService,
  nomeCompleto,
  oggiIso,
} from './personale.service';

const GRUPPI: readonly { chiave: Exclude<Gruppo, ''>; etichetta: string }[] = [
  { chiave: 'company', etichetta: 'Ditta' },
  { chiave: 'subcontract', etichetta: 'Subappalto' },
  { chiave: 'piecework', etichetta: 'Cottimo' },
  { chiave: 'impegnati', etichetta: 'Impegnati' },
  { chiave: 'disponibili', etichetta: 'Disponibili' },
  { chiave: 'inattivi', etichetta: 'Non attivi' },
];

/**
 * Elenco personale (voce 1.12a): ricerca e filtri, scheda in sola lettura con «Modifica», «Aggiungi persona»,
 * «Impegna sul cantiere» e «Rilascia» anche su più persone selezionate. Dalla voce 1.12i: export e import in Excel,
 * filtri «In questo cantiere» e «In altri cantieri» rispetto al cantiere scelto.
 */
@Component({
  selector: 'app-personale',
  imports: [
    FormsModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatMenuModule,
    MatSelectModule,
  ],
  template: `
    <div class="page">
      <div class="page-header">
        <h1>Elenco personale</h1>
        <span class="subtitle">{{ conta().tutti }} attivi</span>
        <span class="spacer"></span>
        <button mat-stroked-button [matMenuTriggerFor]="menuExcel" data-testid="workers-excel">
          <mat-icon>table_view</mat-icon>Excel<mat-icon iconPositionEnd>arrow_drop_down</mat-icon>
        </button>
        <mat-menu #menuExcel="matMenu">
          <button mat-menu-item [disabled]="visibili().length === 0" (click)="esporta()">
            <mat-icon>download</mat-icon>
            <span
              >Esporta in Excel ({{ visibili().length }}
              {{ visibili().length === 1 ? 'persona' : 'persone' }})</span
            >
          </button>
          @if (puoModificare()) {
            <button mat-menu-item (click)="importa()" data-testid="import-workers">
              <mat-icon>upload</mat-icon><span>Importa da Excel</span>
            </button>
          }
        </mat-menu>
        @if (puoModificare()) {
          <button mat-flat-button (click)="apri()" data-testid="new-worker">
            <mat-icon>person_add</mat-icon>Aggiungi persona
          </button>
        }
      </div>

      @if (persone().length > 0) {
        <mat-button-toggle-group
          class="sintesi"
          aria-label="Filtra per gruppo"
          hideSingleSelectionIndicator
          [value]="gruppo()"
          (change)="gruppo.set($event.value ?? ''); selezione.set([])"
        >
          <mat-button-toggle value=""
            ><span class="conta">{{ conta().tutti }}</span> Tutti</mat-button-toggle
          >
          @for (g of gruppi; track g.chiave) {
            <mat-button-toggle [value]="g.chiave" [disabled]="conta()[g.chiave] === 0">
              <span class="conta">{{ conta()[g.chiave] }}</span> {{ g.etichetta }}
            </mat-button-toggle>
          }
        </mat-button-toggle-group>

        <div class="filtri">
          <mat-form-field subscriptSizing="dynamic" class="cerca">
            <mat-label>Cerca per nome, qualifica o ditta</mat-label>
            <input
              matInput
              [ngModel]="ricerca()"
              (ngModelChange)="ricerca.set($event)"
              data-testid="worker-search"
            />
            <mat-icon matSuffix aria-hidden="true">search</mat-icon>
          </mat-form-field>
          <mat-form-field subscriptSizing="dynamic" class="cantiere">
            <mat-label>Cantiere</mat-label>
            <mat-select
              [ngModel]="cantiere()"
              (ngModelChange)="cantiere.set($event); dove.set('questo')"
            >
              <mat-option value="">Tutti</mat-option>
              @for (c of cantieri(); track c.id) {
                <mat-option [value]="c.id">{{ c.etichetta }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          @if (cantiere()) {
            <mat-button-toggle-group
              class="dove"
              aria-label="Persone rispetto al cantiere scelto"
              hideSingleSelectionIndicator
              [value]="dove()"
              (change)="dove.set($event.value); selezione.set([])"
            >
              <mat-button-toggle value="questo"
                ><span class="conta">{{ contaCantiere().questo }}</span> In questo
                cantiere</mat-button-toggle
              >
              <mat-button-toggle value="altri"
                ><span class="conta">{{ contaCantiere().altri }}</span> In altri
                cantieri</mat-button-toggle
              >
            </mat-button-toggle-group>
          }
        </div>
      }

      @if (selezionate().length > 0) {
        <div class="azioni-multiple" role="toolbar" aria-label="Azioni sulle persone selezionate">
          <span
            ><strong>{{ selezionate().length }}</strong> selezionate</span
          >
          <span class="spacer"></span>
          <button
            mat-stroked-button
            [matMenuTriggerFor]="menuCantieri"
            [disabled]="cantieri().length === 0"
          >
            <mat-icon>construction</mat-icon>Impegna sul cantiere
          </button>
          <mat-menu #menuCantieri="matMenu">
            @for (c of cantieri(); track c.id) {
              <button mat-menu-item (click)="impegna(c.id)">{{ c.etichetta }}</button>
            }
          </mat-menu>
          <button mat-stroked-button (click)="impegna(null)">
            <mat-icon>logout</mat-icon>Rilascia
          </button>
          <button mat-icon-button (click)="selezione.set([])" aria-label="Annulla la selezione">
            <mat-icon>close</mat-icon>
          </button>
        </div>
      }

      @if (caricamento()) {
        <div class="elenco" aria-busy="true" aria-label="Caricamento del personale">
          @for (n of [1, 2, 3, 4]; track n) {
            <div class="riga scheletro" aria-hidden="true">
              <span></span><span></span><span></span>
            </div>
          }
        </div>
      } @else if (persone().length === 0) {
        <section class="vuoto">
          <mat-icon aria-hidden="true">engineering</mat-icon>
          <h2>Nessuna persona in elenco</h2>
          @if (puoModificare()) {
            <p>
              Aggiungi operai, capisquadra e personale dei subappaltatori: serviranno per segnare le
              ore in cantiere.
            </p>
            <button mat-flat-button (click)="apri()">
              <mat-icon>person_add</mat-icon>Aggiungi la prima persona
            </button>
          } @else {
            <p>Il personale inserito dall'ufficio comparirà qui.</p>
          }
        </section>
      } @else if (visibili().length === 0) {
        <section class="vuoto">
          <mat-icon aria-hidden="true">filter_alt_off</mat-icon>
          <h2>Nessuna persona corrisponde ai filtri</h2>
          <button mat-button (click)="azzera()">Azzera i filtri</button>
        </section>
      } @else {
        <div class="elenco" role="list">
          <div class="intestazione" [class.con-selezione]="puoModificare()">
            @if (puoModificare()) {
              <mat-checkbox
                [checked]="tutteSelezionate()"
                [indeterminate]="selezionate().length > 0 && !tutteSelezionate()"
                (change)="selezionaTutte($event.checked)"
                aria-label="Seleziona tutte"
              />
            }
            <span>Persona</span><span>Tipo</span><span>Cantiere</span
            ><span class="dx">Costo orario</span>
          </div>
          @for (p of visibili(); track p.id) {
            <div
              class="riga"
              role="listitem"
              [class.con-selezione]="puoModificare()"
              [class.spenta]="!p.active"
            >
              @if (puoModificare()) {
                <mat-checkbox
                  class="col-sel"
                  [checked]="selezione().includes(p.id)"
                  (change)="seleziona(p.id, $event.checked)"
                  [attr.aria-label]="'Seleziona ' + nome(p)"
                />
              }
              <button type="button" class="col-nome" (click)="apri(p)">
                <span class="titolo">
                  {{ nome(p) }}
                  @if (p.teamLeader) {
                    <span class="etichetta"
                      ><mat-icon aria-hidden="true">star</mat-icon>Caposquadra</span
                    >
                  }
                </span>
                <span class="sotto">{{ p.qualification || 'Qualifica non indicata' }}</span>
              </button>
              <span class="col-tipo">
                {{ tipi[p.kind] }}
                @if (p.companyName) {
                  <span class="sotto">{{ p.companyName }}</span>
                }
              </span>
              <span class="col-cantiere" [class.libero]="p.active && !p.siteId">
                @if (!p.active) {
                  Non attiva
                } @else if (p.siteId) {
                  {{ nomeCantiere(p.siteId) }}
                  <span class="sotto" [class.scaduto]="stato(p) === 'scaduto'">{{
                    impegno(p)
                  }}</span>
                } @else {
                  <mat-icon aria-hidden="true">event_available</mat-icon>Disponibile
                }
                @if (p.active && p.kind === 'company') {
                  <span class="sotto squadra" [class.senza]="!p.squadId">
                    <mat-icon aria-hidden="true">{{
                      p.squadId ? 'groups' : 'person_off'
                    }}</mat-icon>
                    {{ squadra(p) }}
                  </span>
                }
              </span>
              <span class="col-costo num">{{ euro(p.hourlyCost) }}/h</span>
            </div>
          }
        </div>
      }
    </div>
  `,
  styles: `
    .sintesi {
      display: flex;
      flex-wrap: wrap;
      width: fit-content;
      max-width: 100%;
      margin-bottom: 16px;
    }
    .sintesi mat-button-toggle {
      flex: 0 0 auto;
    }
    .conta {
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      margin-right: 4px;
    }
    .filtri {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      margin-bottom: 20px;
    }
    .cerca {
      flex: 1 1 280px;
    }
    .cantiere {
      width: 260px;
    }
    .dove {
      align-self: center;
    }
    .azioni-multiple {
      position: sticky;
      top: 0;
      z-index: 2;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      padding: 8px 12px 8px 20px;
      margin-bottom: 12px;
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .spacer {
      flex: 1;
    }

    .elenco {
      display: flex;
      flex-direction: column;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface);
      overflow: hidden;
    }
    .intestazione,
    .riga {
      display: grid;
      grid-template-columns: minmax(0, 2.2fr) minmax(110px, 1fr) minmax(150px, 1.4fr) minmax(
          110px,
          0.8fr
        );
      align-items: center;
      column-gap: 20px;
      padding: 0 20px;
      box-sizing: border-box;
    }
    .intestazione.con-selezione,
    .riga.con-selezione {
      grid-template-columns: 40px minmax(0, 2.2fr) minmax(110px, 1fr) minmax(150px, 1.4fr) minmax(
          110px,
          0.8fr
        );
      padding-left: 8px;
    }
    .intestazione {
      min-height: 44px;
      background: var(--mat-sys-surface-container-low);
      border-bottom: 1px solid var(--mat-sys-outline-variant);
      font: var(--mat-sys-label-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .dx {
      text-align: right;
    }
    .riga {
      min-height: 56px;
      padding-block: 10px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
      transition: background-color 150ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    .riga:last-child {
      border-bottom: 0;
    }
    .riga:hover {
      background: var(--mat-sys-surface-container-low);
    }
    .riga.spenta {
      color: var(--mat-sys-on-surface-variant);
    }
    .col-nome {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 2px;
      min-width: 0;
      padding: 4px 0;
      border: 0;
      background: none;
      color: inherit;
      text-align: left;
      cursor: pointer;
      font: inherit;
    }
    .col-nome:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 2px;
      border-radius: var(--mat-sys-corner-extra-small);
    }
    .titolo {
      display: flex;
      align-items: center;
      gap: 8px;
      font: var(--mat-sys-title-small);
    }
    .etichetta {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      padding: 0 8px 0 4px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-tertiary);
      color: var(--mat-sys-on-tertiary);
      font: var(--mat-sys-label-small);
    }
    .etichetta mat-icon {
      font-size: 14px;
      width: 14px;
      height: 14px;
    }
    .col-tipo,
    .col-cantiere {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }
    .col-cantiere.libero {
      flex-direction: row;
      align-items: center;
      gap: 4px;
      color: var(--mat-sys-primary);
      font-weight: 500;
    }
    .col-cantiere mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
    .sotto {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .sotto.scaduto {
      color: var(--mat-sys-error);
      font-weight: 500;
    }
    .sotto.squadra {
      display: flex;
      align-items: center;
      gap: 4px;
    }
    .sotto.squadra mat-icon {
      flex: none;
      font-size: 16px;
      width: 16px;
      height: 16px;
    }
    .num,
    .col-costo {
      font-variant-numeric: tabular-nums;
    }
    .col-costo {
      text-align: right;
    }

    .scheletro {
      min-height: 56px;
    }
    .scheletro span {
      height: 14px;
      border-radius: var(--mat-sys-corner-small);
      background: linear-gradient(
        90deg,
        var(--mat-sys-surface-container) 25%,
        var(--mat-sys-surface-container-high) 50%,
        var(--mat-sys-surface-container) 75%
      );
      background-size: 200% 100%;
      animation: luccica 1.4s linear infinite;
    }
    @keyframes luccica {
      to {
        background-position: -200% 0;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .scheletro span {
        animation: none;
      }
      .riga {
        transition: none;
      }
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

    @media (max-width: 900px) {
      .intestazione > span {
        display: none;
      }
      .intestazione {
        min-height: 40px;
      }
      .sintesi {
        flex-wrap: nowrap;
        overflow-x: auto;
        scrollbar-width: none;
      }
      .riga,
      .riga.con-selezione {
        grid-template-columns: auto 1fr auto;
        grid-template-areas:
          'sel nome costo'
          'sel tipo cantiere';
        row-gap: 6px;
        padding: 12px 16px 12px 8px;
      }
      .riga:not(.con-selezione) {
        grid-template-columns: 1fr auto;
        grid-template-areas:
          'nome costo'
          'tipo cantiere';
        padding-left: 16px;
      }
      .col-sel {
        grid-area: sel;
      }
      .col-nome {
        grid-area: nome;
      }
      .col-tipo {
        grid-area: tipo;
        font: var(--mat-sys-body-small);
      }
      .col-cantiere {
        grid-area: cantiere;
        justify-self: end;
        font: var(--mat-sys-body-small);
        text-align: right;
      }
      .col-costo {
        grid-area: costo;
      }
    }
  `,
})
export class PersonalePage implements OnInit {
  private readonly service = inject(PersonaleService);
  private readonly cantieriService = inject(CantieriService);
  private readonly utentiService = inject(UtentiService);
  private utenti: Opzione[] = [];
  private readonly profile = inject(ProfiloService);
  private readonly dialog = inject(MatDialog);
  private readonly snack = inject(MatSnackBar);

  readonly euro = euro;
  readonly tipi = ETICHETTE_TIPO;
  readonly gruppi = GRUPPI;
  readonly nome = nomeCompleto;

  readonly ricerca = signal('');
  readonly gruppo = signal<Gruppo>('');
  readonly cantiere = signal('');
  readonly dove = signal<Dove>('questo');
  readonly caricamento = signal(true);
  readonly persone = signal<Persona[]>([]);
  readonly cantieri = signal<Opzione[]>([]);
  readonly selezione = signal<string[]>([]);

  readonly conta = computed(() => conteggi(this.persone()));
  readonly contaCantiere = computed(() => conteggiCantiere(this.persone(), this.cantiere()));
  readonly visibili = computed(() =>
    filtra(this.persone(), {
      gruppo: this.gruppo(),
      ricerca: this.ricerca(),
      cantiere: this.cantiere(),
      dove: this.dove(),
    }),
  );
  readonly selezionate = computed(() => {
    const ids = new Set(this.selezione());
    return this.visibili().filter((p) => ids.has(p.id));
  });
  readonly tutteSelezionate = computed(
    () => this.visibili().length > 0 && this.selezionate().length === this.visibili().length,
  );

  puoModificare(): boolean {
    return this.profile.hasPermission('maestranze-elenco:edit');
  }

  readonly oggi = oggiIso();

  stato(p: Persona) {
    return statoImpegno(p, this.oggi);
  }

  impegno(p: Persona): string {
    return testoImpegno(p, this.oggi);
  }

  squadra(p: Persona): string {
    return testoSquadra(p);
  }

  nomeCantiere(id: string): string {
    return this.cantieri().find((c) => c.id === id)?.etichetta ?? 'Cantiere non visibile';
  }

  seleziona(id: string, si: boolean): void {
    this.selezione.update((s) => (si ? [...s, id] : s.filter((x) => x !== id)));
  }

  selezionaTutte(si: boolean): void {
    this.selezione.set(si ? this.visibili().map((p) => p.id) : []);
  }

  azzera(): void {
    this.ricerca.set('');
    this.gruppo.set('');
    this.cantiere.set('');
    this.dove.set('questo');
  }

  /** Le persone mostrate (con i filtri) in un file .xlsx. */
  async esporta(): Promise<void> {
    await esportaPersonale(
      this.visibili(),
      (id) => this.nomeCantiere(id),
      `personale-${this.oggi}.xlsx`,
    );
  }

  /** Import da Excel con anteprima: le righe confermate si salvano in outbox come le modifiche a mano. */
  async importa(): Promise<void> {
    const data: ContestoImport = {
      persone: this.persone(),
      cantieri: this.cantieri(),
      nomeCantiere: (id) => this.nomeCantiere(id),
      oggi: this.oggi,
    };
    const ref = this.dialog.open<ImportaPersonaleDialog, ContestoImport, RigaImportPersona[]>(
      ImportaPersonaleDialog,
      { data, width: '720px', maxWidth: '95vw' },
    );
    const righe = await firstValueFrom(ref.afterClosed());
    if (!righe?.length) {
      return;
    }
    await this.service.importa(righe.map((r) => ({ esistente: r.esistente, dati: r.dati! })));
    this.persone.set(await this.service.load());
    const nuove = righe.filter((r) => r.esito === 'nuova').length;
    const aggiornate = righe.length - nuove;
    this.snack.open(
      [
        nuove ? `${nuove} ${nuove === 1 ? 'persona aggiunta' : 'persone aggiunte'}` : '',
        aggiornate
          ? `${aggiornate} ${aggiornate === 1 ? 'persona aggiornata' : 'persone aggiornate'}`
          : '',
      ]
        .filter(Boolean)
        .join(' · '),
      undefined,
      { duration: 4000 },
    );
  }

  async ngOnInit(): Promise<void> {
    try {
      if (this.puoModificare()) {
        await this.service.allineaDagliUtenti();
      }
      const [persone, cantieri, utenti] = await Promise.all([
        this.service.load(),
        this.caricaCantieri(),
        this.caricaUtenti(),
      ]);
      this.persone.set(persone);
      this.cantieri.set(cantieri);
      this.utenti = utenti;
    } finally {
      this.caricamento.set(false);
    }
  }

  /** Utenti collegabili alle schede: solo chi gestisce gli utenti può elencarli. */
  private async caricaUtenti(): Promise<Opzione[]> {
    if (!this.profile.hasPermission('users:manage')) {
      return [];
    }
    try {
      return (await this.utentiService.list())
        .filter((u) => u.enabled)
        .map((u) => ({
          id: u.id,
          etichetta: [u.firstName, u.lastName].filter(Boolean).join(' ').trim() || u.username,
        }));
    } catch {
      return [];
    }
  }

  /** Cantieri non chiusi (per impegnare le persone); chi non vede i cantieri ha un elenco vuoto. */
  private async caricaCantieri(): Promise<Opzione[]> {
    if (!this.profile.hasPermission('cantieri-elenco:view')) {
      return [];
    }
    return (await this.cantieriService.load())
      .filter((c) => c.status !== 'closed')
      .map((c) => ({
        id: c.id,
        etichetta: `${c.code ? c.code + ' · ' : ''}${c.name}`,
        fine: c.endDate,
      }));
  }

  async apri(persona?: Persona): Promise<void> {
    const data: DatiDialogoPersona = {
      persona,
      cantieri: this.cantieri(),
      utenti: this.utenti,
      puoModificare: this.puoModificare(),
    };
    const ref = this.dialog.open<PersonaDialog, DatiDialogoPersona, EsitoDialogoPersona>(
      PersonaDialog,
      {
        data,
        width: '640px',
        maxWidth: '95vw',
        autoFocus: persona ? 'dialog' : 'first-tabbable',
      },
    );
    const esito = await firstValueFrom(ref.afterClosed());
    if (!esito) {
      return;
    }
    if (esito.azione === 'elimina' && persona) {
      const ok = await openConfirm(this.dialog, {
        title: 'Eliminare questa persona?',
        message: `${nomeCompleto(persona)} non comparirà più nell'elenco.`,
        confirm: 'Elimina',
      });
      if (ok) {
        await this.service.remove(persona);
        this.snack.open('Persona eliminata', undefined, { duration: 3000 });
      }
    } else if (esito.azione === 'salva') {
      if (persona) {
        await this.service.save(persona, esito.dati);
      } else {
        await this.service.create(esito.dati);
      }
      this.snack.open('Salvato', undefined, { duration: 3000 });
    }
    this.persone.set(await this.service.load());
  }

  async impegna(siteId: string | null): Promise<void> {
    // Chi è in squadra ha il cantiere della squadra: si sposta dalla pagina Gestione squadre.
    const attive = this.selezionate().filter((p) => p.active);
    const scelte = attive.filter((p) => !p.squadId);
    const inSquadra = attive.length - scelte.length;
    const fine = this.cantieri().find((c) => c.id === siteId)?.fine ?? null;
    await this.service.assegnaCantiere(scelte, siteId, fine);
    this.selezione.set([]);
    this.persone.set(await this.service.load());
    if (scelte.length === 0) {
      this.snack.open(
        inSquadra === 1
          ? 'La persona è in una squadra: il cantiere si cambia da Gestione squadre'
          : 'Sono in una squadra: il cantiere si cambia da Gestione squadre',
        undefined,
        { duration: 5000 },
      );
      return;
    }
    const una = scelte.length === 1;
    const chi = una ? '1 persona' : `${scelte.length} persone`;
    const cosa = siteId
      ? una
        ? 'impegnata sul cantiere'
        : 'impegnate sul cantiere'
      : una
        ? 'rilasciata'
        : 'rilasciate';
    const saltate =
      inSquadra > 0 ? ` (${inSquadra} in squadra: si cambiano da Gestione squadre)` : '';
    this.snack.open(`${chi} ${cosa}${saltate}`, undefined, {
      duration: inSquadra > 0 ? 5000 : 3000,
    });
  }
}
