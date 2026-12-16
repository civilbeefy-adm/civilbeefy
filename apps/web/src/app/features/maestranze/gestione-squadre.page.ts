import { Component, OnInit, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  MatAutocompleteModule,
  MatAutocompleteSelectedEvent,
} from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatMenuModule } from '@angular/material/menu';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { CantiereCorrenteService } from '../../core/cantiere-corrente/cantiere-corrente.service';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { openConfirm } from '../../shared/dialogo-conferma';
import { CompitiDelGiornoComponent } from './compiti-del-giorno.component';
import { SceltaGiornoComponent } from './ore-comandi';
import { CambioCapocantiere, daConfermare, datiCapocantiere } from './ore-squadre.model';
import {
  Ambito,
  DatiOperaio,
  OreService,
  PersonaOre,
  RigaOre,
  VistaOre,
  csvOre,
  giornoIso,
} from './ore.service';
import { ETICHETTE_TIPO, Persona, PersonaleService, nomeCompleto } from './personale.service';
import { RigaOreComponent } from './riga-ore.component';
import {
  SquadraDiCapo,
  assegnabile,
  corrisponde,
  nomeSquadra,
  personeSenzaSquadra,
  squadreDelCantiere,
} from './squadre.model';
import { SquadreService } from './squadre.service';

/** Quanti suggerimenti mostra l'autocompletamento. */
const SUGGERIMENTI = 8;

/**
 * Gestione squadre (voci 1.12q e 1.12r, ADR 0066 e 0067): squadre e ore del giorno nella stessa pagina.
 * - Chi vede l'elenco personale (il capocantiere): sul cantiere scelto nell'intestazione le squadre, una per riga
 *   a tutta larghezza, e sotto le persone senza squadra. Con `maestranze-elenco:edit` nomina e revoca i caposquadra
 *   e sposta le persone; con `maestranze-personale` vede le ore inviate, le corregge e le conferma (anche tutta la
 *   squadra) ed esporta il giorno in Excel.
 * - Gli altri (operai e caposquadra): solo la propria squadra di oggi. L'operaio scrive e invia la propria riga e dei
 *   compagni vede solo il nome; il caposquadra scrive e invia anche le righe della sua squadra. Sopra, i compiti del
 *   giorno della lista da fare.
 * Le regole le applica il server; le scritture passano dalla outbox.
 */
@Component({
  selector: 'app-gestione-squadre',
  imports: [
    CompitiDelGiornoComponent,
    FormsModule,
    MatAutocompleteModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatMenuModule,
    MatTooltipModule,
    RigaOreComponent,
    SceltaGiornoComponent,
  ],
  template: `
    <div class="page">
      <div class="page-header">
        <h1>Gestione squadre</h1>
        @if (capocantiere() && cantiere()) {
          <span class="subtitle">
            {{ squadre().length }} {{ squadre().length === 1 ? 'squadra' : 'squadre' }}
          </span>
          @if (vedeOre()) {
            <button mat-stroked-button class="esporta" (click)="esporta()" [disabled]="!vista()">
              <mat-icon>download</mat-icon>Esporta in Excel
            </button>
          }
        }
      </div>

      <app-scelta-giorno [(giorno)]="giorno" [massimo]="oggi" />
      @if (offline()) {
        <p class="avviso" role="status">
          <mat-icon aria-hidden="true">cloud_off</mat-icon>Senza connessione: vedi le ore salvate
          sul dispositivo, quelle che segni partono appena torna la rete.
        </p>
      }

      @if (caricamento()) {
        <div class="scheletro" aria-busy="true" aria-label="Caricamento"></div>
        <div class="scheletro" aria-hidden="true"></div>
      } @else if (capocantiere()) {
        @if (!cantiere()) {
          <p class="vuoto">Scegli un cantiere in alto per vederne le squadre.</p>
        } @else {
          <section aria-labelledby="t-squadre">
            <h2 id="t-squadre">Squadre</h2>
            @if (squadre().length === 0) {
              <p class="vuoto">
                Nessun caposquadra su questo cantiere.
                @if (puoModificare()) {
                  Nominane uno dall'elenco qui sotto.
                }
              </p>
            }
            @for (s of squadre(); track s.capo.id) {
              <article class="squadra" [attr.aria-label]="nome(s.capo)" data-testid="squad">
                <header>
                  <h3>{{ nome(s.capo) }}</h3>
                  @if (puoModificare() && !s.capo.userId) {
                    <mat-icon
                      class="senza-utente"
                      [matTooltip]="senzaUtente(s.capo)"
                      [attr.aria-label]="senzaUtente(s.capo)"
                      data-testid="leader-without-user"
                      >no_accounts</mat-icon
                    >
                  }
                  <span class="conta">
                    {{ s.membri.length + 1 }} {{ s.membri.length === 0 ? 'persona' : 'persone' }}
                  </span>
                  <span class="spazio"></span>
                  @if (puoModificare()) {
                    <mat-form-field class="aggiungi" subscriptSizing="dynamic">
                      <mat-label>Aggiungi persona</mat-label>
                      <mat-icon matPrefix>person_add</mat-icon>
                      <input
                        #campo
                        matInput
                        [matAutocomplete]="acSquadra"
                        (input)="scrivi(s.capo.id, campo.value)"
                        data-testid="add-member"
                      />
                      <mat-autocomplete
                        #acSquadra="matAutocomplete"
                        (optionSelected)="
                          aggiungi($event, s.capo); campo.value = ''; scrivi(s.capo.id, '')
                        "
                      >
                        @for (p of candidati(s.capo.id); track p.id) {
                          <mat-option [value]="p.id">
                            {{ nomeCompleto(p) }}
                            @if (p.qualification) {
                              <span class="opzione-dettaglio">{{ p.qualification }}</span>
                            }
                          </mat-option>
                        } @empty {
                          <mat-option disabled>Nessuna persona libera</mat-option>
                        }
                      </mat-autocomplete>
                    </mat-form-field>
                  }
                  @if (puoConfermare() && daConfermareIn(s).length) {
                    <button mat-flat-button (click)="confermaSquadra(s)" [disabled]="salvataggio()">
                      <mat-icon>done_all</mat-icon>Conferma la squadra ({{
                        daConfermareIn(s).length
                      }})
                    </button>
                  }
                  @if (puoModificare()) {
                    <button mat-button (click)="revoca(s)" data-testid="revoke">
                      Revoca caposquadra
                    </button>
                  }
                </header>
                @for (m of [s.capo].concat(s.membri); track m.id) {
                  <app-riga-ore
                    [class.appena]="appena() === m.id"
                    [persona]="m"
                    [riga]="rigaDi(m.id)"
                    [giorno]="giorno()"
                    [modo]="vedeOre() ? 'capocantiere' : 'nome'"
                    [capo]="m.id === s.capo.id"
                    [puoScrivere]="puoConfermare()"
                    (correggi)="correggi(m, $event)"
                  >
                    @if (puoModificare() && m.id !== s.capo.id) {
                      <button
                        mat-icon-button
                        (click)="togli(m)"
                        [attr.aria-label]="'Togli ' + nomeCompleto(m) + ' dalla squadra'"
                      >
                        <mat-icon>person_remove</mat-icon>
                      </button>
                    }
                  </app-riga-ore>
                }
              </article>
            }
          </section>

          <section aria-labelledby="t-libere">
            <h2 id="t-libere">Persone senza squadra</h2>
            <p class="aiuto">
              Le persone di questo cantiere e quelle disponibili che non sono in una squadra.
              @if (vedeOre()) {
                Per chi è della ditta e lavora qui puoi segnare anche le ore.
              }
            </p>
            <mat-form-field class="ricerca" subscriptSizing="dynamic">
              <mat-label>Cerca per nome, qualifica o ditta</mat-label>
              <mat-icon matPrefix>search</mat-icon>
              <input
                matInput
                [ngModel]="ricerca()"
                (ngModelChange)="ricerca.set($event)"
                [matAutocomplete]="acRicerca"
                data-testid="search"
              />
              @if (ricerca()) {
                <button
                  matSuffix
                  mat-icon-button
                  aria-label="Cancella la ricerca"
                  (click)="ricerca.set('')"
                >
                  <mat-icon>close</mat-icon>
                </button>
              }
              <mat-autocomplete #acRicerca="matAutocomplete">
                @for (p of suggerimenti(); track p.id) {
                  <mat-option [value]="nomeCompleto(p)">
                    {{ nomeCompleto(p) }}
                    <span class="opzione-dettaglio">{{ p.qualification || tipo(p) }}</span>
                  </mat-option>
                }
              </mat-autocomplete>
            </mat-form-field>

            <div class="elenco" role="list">
              @for (p of visibili(); track p.id) {
                <app-riga-ore
                  role="listitem"
                  [class.appena]="appena() === p.id"
                  [persona]="p"
                  [riga]="rigaDi(p.id)"
                  [giorno]="giorno()"
                  [modo]="conOre(p) ? 'capocantiere' : 'nome'"
                  [puoScrivere]="puoConfermare()"
                  [etichette]="etichetteDi(p)"
                  (correggi)="correggi(p, $event)"
                  data-testid="free-person"
                >
                  @if (puoModificare() && assegnabile(p)) {
                    <button
                      mat-icon-button
                      [matMenuTriggerFor]="menuPersona"
                      [attr.aria-label]="'Squadra di ' + nomeCompleto(p)"
                    >
                      <mat-icon>group_add</mat-icon>
                    </button>
                    <mat-menu #menuPersona="matMenu">
                      @for (s of squadre(); track s.capo.id) {
                        <button mat-menu-item (click)="assegna(p, s.capo)">
                          <mat-icon>group_add</mat-icon>Aggiungi alla
                          {{ nome(s.capo).toLowerCase() }}
                        </button>
                      }
                      <button mat-menu-item (click)="nomina(p)" data-testid="appoint">
                        <mat-icon>military_tech</mat-icon>Nomina caposquadra
                      </button>
                    </mat-menu>
                  }
                </app-riga-ore>
              } @empty {
                <p class="vuoto">
                  {{
                    ricerca()
                      ? 'Nessuna persona corrisponde alla ricerca.'
                      : 'Tutte le persone del cantiere sono in una squadra.'
                  }}
                </p>
              }
            </div>
          </section>
        }
      } @else {
        @if (miaVista()?.me; as me) {
          <app-compiti-del-giorno [giorno]="giorno()" [nome]="me.firstName + ' ' + me.lastName" />
          @if (!me.siteId) {
            <p class="vuoto">
              Non sei impegnato su un cantiere: chiedi al capocantiere di assegnarti.
            </p>
          } @else {
            <article class="squadra" aria-labelledby="t-mia">
              <header>
                <h2 id="t-mia">{{ me.squadName ?? 'La tua giornata' }}</h2>
                @if (cantiereMio(); as c) {
                  <span class="conta">{{ c }}</span>
                }
              </header>
              @for (p of miaVista()!.people; track p.id) {
                <app-riga-ore
                  [persona]="p"
                  [riga]="rigaDi(p.id)"
                  [giorno]="giorno()"
                  [modo]="guidoLaSquadra() || p.id === me.id ? 'operaio' : 'nome'"
                  [capo]="!!p.squadId && p.id === p.squadId"
                  [tu]="p.id === me.id"
                  (inviaOre)="invia(p, $event)"
                />
              }
            </article>
          }
        } @else {
          <section class="vuoto">
            <h2>Il tuo utente non è collegato all'elenco personale</h2>
            <p>Chiedi all'ufficio di collegarlo alla tua scheda per segnare le ore.</p>
          </section>
        }
      }
    </div>
  `,
  styles: `
    section {
      margin-bottom: 32px;
    }
    h2 {
      margin: 0 0 12px;
      font: var(--mat-sys-title-medium);
    }
    .page-header .esporta {
      margin-left: auto;
    }
    app-scelta-giorno {
      display: block;
      margin-bottom: 16px;
    }
    .avviso {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 8px 12px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface-container-high);
      font: var(--mat-sys-body-medium);
    }
    .aiuto,
    .vuoto {
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-medium);
    }
    .aiuto {
      margin: -4px 0 12px;
    }
    .scheletro {
      height: 160px;
      margin-bottom: 16px;
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface-container-high);
    }
    .squadra {
      margin-bottom: 16px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface-container-low);
      overflow: hidden;
    }
    .squadra header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 16px;
      padding: 10px 12px 10px 16px;
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
    }
    .squadra header h2,
    .squadra header h3 {
      margin: 0;
      font: var(--mat-sys-title-medium);
      white-space: nowrap;
    }
    .senza-utente {
      color: var(--mat-sys-error);
    }
    .conta {
      font: var(--mat-sys-body-medium);
    }
    .spazio {
      flex: 1;
    }
    .aggiungi {
      width: 240px;
    }
    .squadra app-riga-ore:first-of-type {
      border-top: none;
    }
    .opzione-dettaglio {
      margin-left: 8px;
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-small);
    }
    .ricerca {
      width: min(100%, 480px);
      margin-bottom: 12px;
    }
    .elenco {
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-medium);
      overflow: hidden;
    }
    .elenco app-riga-ore:first-child {
      border-top: none;
    }
    .elenco .vuoto {
      margin: 0;
      padding: 16px;
    }
    /* Chi ha appena cambiato posto si fa notare un momento: dice dove è finito. */
    .appena {
      animation: appena 1.2s ease-out;
    }
    @keyframes appena {
      from {
        background: var(--mat-sys-tertiary-container);
      }
      to {
        background: transparent;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .appena {
        animation: none;
      }
    }
  `,
})
export class GestioneSquadrePage implements OnInit {
  private readonly corrente = inject(CantiereCorrenteService);
  private readonly service = inject(SquadreService);
  private readonly personale = inject(PersonaleService);
  private readonly ore = inject(OreService);
  private readonly profile = inject(ProfiloService);
  private readonly dialog = inject(MatDialog);
  private readonly snack = inject(MatSnackBar);

  readonly nomeCompleto = nomeCompleto;
  readonly nome = nomeSquadra;
  readonly assegnabile = assegnabile;

  readonly oggi = giornoIso();
  readonly giorno = signal(this.oggi);
  readonly caricamento = signal(true);
  readonly salvataggio = signal(false);
  readonly offline = signal(false);
  readonly persone = signal<Persona[]>([]);
  readonly vista = signal<VistaOre | null>(null);
  readonly ricerca = signal('');
  /** Testo dei campi «Aggiungi persona», per caposquadra. */
  private readonly testi = signal<Record<string, string>>({});
  /** L'ultima persona spostata: la si evidenzia dove è finita. */
  readonly appena = signal<string | null>(null);
  /** Per operaio e caposquadra: da dove vengono le ore («mine» o «team»). */
  private readonly ambito = signal<Ambito>({ tipo: 'mine' });

  /** Vista del capocantiere: chi vede l'elenco personale. Gli altri vedono la propria squadra. */
  readonly capocantiere = signal(false);
  /** Il cantiere scelto nell'intestazione (ADR 0064). */
  readonly cantiere = computed(() => this.corrente.id() ?? '');
  readonly squadre = computed(() => squadreDelCantiere(this.persone(), this.cantiere()));
  readonly libere = computed(() => personeSenzaSquadra(this.persone(), this.cantiere()));
  readonly visibili = computed(() => this.libere().filter((p) => corrisponde(p, this.ricerca())));
  readonly suggerimenti = computed(() =>
    this.ricerca().trim() ? this.visibili().slice(0, SUGGERIMENTI) : [],
  );
  readonly miaVista = computed(() => (this.capocantiere() ? null : this.vista()));
  readonly guidoLaSquadra = computed(() => this.ambito().tipo === 'team');
  readonly cantiereMio = computed(() => {
    const v = this.miaVista();
    const c = v?.sites.find((s) => s.id === v.me?.siteId);
    return c ? `${c.code ? c.code + ' · ' : ''}${c.name}` : '';
  });
  /** Righe del giorno, per persona. */
  private readonly righe = computed(() => {
    const perPersona = new Map<string, RigaOre>();
    for (const r of this.vista()?.rows ?? []) {
      if (r.workDate === this.giorno()) {
        perPersona.set(r.workerId, r);
      }
    }
    return perPersona;
  });

  constructor() {
    // Cambiando giorno o cantiere si rileggono le ore.
    effect(() => {
      const giorno = this.giorno();
      const cantiere = this.cantiere();
      untracked(() => {
        if (!this.caricamento()) {
          void this.caricaOre(giorno, cantiere);
        }
      });
    });
  }

  vedeOre(): boolean {
    return this.profile.hasPermission('maestranze-personale:view');
  }

  puoConfermare(): boolean {
    return this.profile.hasPermission('maestranze-personale:edit');
  }

  puoModificare(): boolean {
    return this.profile.hasPermission('maestranze-elenco:edit');
  }

  async ngOnInit(): Promise<void> {
    try {
      await this.profile.load();
      this.capocantiere.set(this.profile.hasPermission('maestranze-elenco:view'));
      if (this.capocantiere()) {
        this.persone.set(await this.personale.load());
      } else {
        this.ambito.set({
          tipo: this.profile.hasPermission('maestranze-squadra:view') ? 'team' : 'mine',
        });
      }
      await this.caricaOre(this.giorno(), this.cantiere());
    } finally {
      this.caricamento.set(false);
    }
  }

  rigaDi(personaId: string): RigaOre | undefined {
    return this.righe().get(personaId);
  }

  /** Le ore delle persone senza squadra si segnano solo per chi è della ditta e lavora su questo cantiere. */
  conOre(p: Persona): boolean {
    return this.vedeOre() && p.kind === 'company' && p.siteId === this.cantiere();
  }

  etichetteDi(p: Persona): string[] {
    return [
      ...(p.kind === 'company' ? [] : [p.companyName || ETICHETTE_TIPO[p.kind]]),
      ...(p.siteId ? [] : ['Disponibile']),
    ];
  }

  daConfermareIn(s: SquadraDiCapo): RigaOre[] {
    return daConfermare([s.capo, ...s.membri].map((m) => this.rigaDi(m.id)));
  }

  tipo(p: Persona): string {
    return ETICHETTE_TIPO[p.kind];
  }

  scrivi(capoId: string, testo: string): void {
    this.testi.update((t) => ({ ...t, [capoId]: testo }));
  }

  /** Le persone libere della ditta che corrispondono a ciò che si scrive nel campo della squadra. */
  candidati(capoId: string): Persona[] {
    const testo = this.testi()[capoId] ?? '';
    return this.libere()
      .filter((p) => assegnabile(p) && corrisponde(p, testo))
      .slice(0, SUGGERIMENTI);
  }

  async aggiungi(evento: MatAutocompleteSelectedEvent, capo: Persona): Promise<void> {
    const p = this.persone().find((x) => x.id === evento.option.value);
    if (p) {
      await this.assegna(p, capo);
    }
  }

  async assegna(p: Persona, capo: Persona): Promise<void> {
    await this.service.assegna(p, capo);
    await this.dopo(p.id, `${nomeCompleto(p)} è nella ${nomeSquadra(capo).toLowerCase()}`);
  }

  async togli(p: Persona): Promise<void> {
    await this.service.togli(p);
    await this.dopo(p.id, `${nomeCompleto(p)} è tornato tra le persone senza squadra`);
  }

  async nomina(p: Persona): Promise<void> {
    await this.service.nomina(p, this.cantiere());
    // La nomina dà il ruolo «Caposquadra» all'utente della scheda (voce 1.12s): senza utente non entra come caposquadra.
    const senzaRuolo = p.userId
      ? ''
      : ', ma senza utente collegato non riceve il ruolo Caposquadra';
    await this.dopo(null, `${nomeCompleto(p)} è caposquadra${senzaRuolo}`);
  }

  senzaUtente(p: Persona): string {
    return `${nomeCompleto(p)} non ha un utente collegato: non riceve il ruolo Caposquadra`;
  }

  async revoca(s: SquadraDiCapo): Promise<void> {
    if (s.membri.length > 0) {
      const ok = await openConfirm(this.dialog, {
        title: 'Revocare il caposquadra?',
        message:
          `${nomeCompleto(s.capo)} non guiderà più la squadra. ` +
          `${s.membri.length === 1 ? 'La persona della squadra torna' : `Le ${s.membri.length} persone della squadra tornano`} ` +
          'tra quelle senza squadra.',
        confirm: 'Revoca caposquadra',
      });
      if (!ok) return;
    }
    await this.service.revoca(s.capo);
    await this.dopo(s.capo.id, `${nomeCompleto(s.capo)} non è più caposquadra`);
  }

  /** Il capocantiere corregge o conferma le ore di una persona. */
  async correggi(p: Persona, cambio: CambioCapocantiere): Promise<void> {
    const prima = this.rigaDi(p.id);
    const siteId = prima?.siteId ?? this.cantiere();
    if (!siteId) {
      return;
    }
    const riga = await this.ore.salvaCapocantiere(
      p.id,
      siteId,
      this.giorno(),
      datiCapocantiere(prima, cambio),
    );
    this.sostituisci([riga]);
    if (cambio.confirmed) {
      this.snack.open(`Ore di ${nomeCompleto(p)} confermate`, undefined, { duration: 2500 });
    }
  }

  async confermaSquadra(s: SquadraDiCapo): Promise<void> {
    const righe = this.daConfermareIn(s);
    this.salvataggio.set(true);
    try {
      const nuove: RigaOre[] = [];
      for (const r of righe) {
        nuove.push(
          await this.ore.salvaCapocantiere(
            r.workerId,
            r.siteId,
            r.workDate,
            datiCapocantiere(r, { confirmed: true }),
          ),
        );
      }
      this.sostituisci(nuove);
      this.snack.open(
        `Confermate le ore di ${nuove.length} ${nuove.length === 1 ? 'persona' : 'persone'}`,
        undefined,
        { duration: 3000 },
      );
    } finally {
      this.salvataggio.set(false);
    }
  }

  /** L'operaio (o il caposquadra per lui) invia le ore al capocantiere. */
  async invia(p: PersonaOre, dati: DatiOperaio): Promise<void> {
    const siteId = this.rigaDi(p.id)?.siteId ?? p.siteId;
    if (!siteId) {
      this.snack.open(`${p.firstName} non è impegnato su un cantiere`, 'OK');
      return;
    }
    const riga = await this.ore.salvaOperaio(p.id, siteId, this.giorno(), dati);
    this.sostituisci([riga]);
    this.snack.open('Ore inviate al capocantiere', undefined, { duration: 2500 });
  }

  esporta(): void {
    const v = this.vista();
    if (!v) {
      return;
    }
    const ditta = new Set(v.people.filter((p) => p.kind === 'company').map((p) => p.id));
    const righe = v.rows.filter((r) => ditta.has(r.workerId));
    const blob = new Blob(['﻿' + csvOre(v, righe)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const c = this.corrente.cantiere();
    a.href = url;
    a.download = `ore-${c?.code ?? 'cantiere'}-${this.giorno()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  private async caricaOre(giorno: string, cantiere: string): Promise<void> {
    let ambito: Ambito | null = this.ambito();
    if (this.capocantiere()) {
      ambito = this.vedeOre() && cantiere ? { tipo: 'site', siteId: cantiere } : null;
    }
    if (!ambito) {
      this.vista.set(null);
      return;
    }
    let { vista, offline } = await this.ore.load(ambito, giorno, giorno);
    // Chi ha il permesso della squadra ma oggi non ne guida una scrive solo la propria riga.
    if (ambito.tipo === 'team' && !vista.me) {
      this.ambito.set({ tipo: 'mine' });
      ({ vista, offline } = await this.ore.load({ tipo: 'mine' }, giorno, giorno));
    }
    // Una risposta arrivata dopo un cambio di giorno o di cantiere non vale più.
    if (this.giorno() === giorno && this.cantiere() === cantiere) {
      this.vista.set(vista);
      this.offline.set(offline);
    }
  }

  private sostituisci(nuove: RigaOre[]): void {
    const id = new Set(nuove.map((r) => r.id));
    this.vista.update((v) =>
      v ? { ...v, rows: [...v.rows.filter((r) => !id.has(r.id)), ...nuove] } : v,
    );
  }

  private async dopo(spostata: string | null, messaggio: string): Promise<void> {
    this.persone.set(await this.personale.load());
    this.appena.set(spostata);
    this.snack.open(messaggio, 'OK', { duration: 3000 });
  }
}
