import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatExpansionModule } from '@angular/material/expansion';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatSnackBar } from '@angular/material/snack-bar';
import { firstValueFrom } from 'rxjs';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { openConfirm } from '../../shared/dialogo-conferma';
import { CantieriService } from '../cantieri/cantieri.service';
import { Persona, PersonaleService, nomeCompleto, oggiIso } from './personale.service';
import {
  DatiDialogoPeriodo,
  EsitoPeriodo,
  ModoPeriodo,
  SquadraPeriodoDialog,
} from './squadra-periodo.dialog';
import { DatiDialogoSquadra, SquadraFormDialog } from './squadra-form.dialog';
import {
  DatiSquadra,
  MembroSquadra,
  Squadra,
  contaAttivi,
  dataItaliana,
  periodiDi,
  personeLibere,
  raggruppaPerCantiere,
  statoPeriodo,
} from './squadre.model';
import { SquadreService } from './squadre.service';

interface CantiereOpzione {
  id: string;
  etichetta: string;
}

/**
 * Gestione squadre (voce 1.12n): per ogni cantiere le sue squadre, con caposquadra, persone in squadra oggi e
 * periodi dal–al (aggiungere, chiudere, cambiare squadra) e lo storico. Gestisce il capocantiere con i permessi
 * `maestranze-elenco:view` e `:edit`; le regole le applica il server (ADR 0060).
 */
@Component({
  selector: 'app-gestione-squadre',
  imports: [
    FormsModule,
    MatButtonModule,
    MatExpansionModule,
    MatFormFieldModule,
    MatIconModule,
    MatMenuModule,
    MatSelectModule,
    MatSlideToggleModule,
  ],
  template: `
    <div class="page">
      <div class="page-header">
        <h1>Gestione squadre</h1>
        <span class="subtitle">{{ attive() }} {{ attive() === 1 ? 'attiva' : 'attive' }}</span>
        <span class="spacer"></span>
        @if (puoModificare()) {
          <button
            mat-flat-button
            (click)="nuova()"
            [disabled]="cantieri().length === 0"
            data-testid="new-squad"
          >
            <mat-icon>group_add</mat-icon>Nuova squadra
          </button>
        }
      </div>

      @if (squadre().length > 0) {
        <div class="filtri">
          <mat-form-field subscriptSizing="dynamic" class="cantiere">
            <mat-label>Cantiere</mat-label>
            <mat-select [ngModel]="cantiere()" (ngModelChange)="cantiere.set($event)">
              <mat-option value="">Tutti</mat-option>
              @for (c of cantieri(); track c.id) {
                <mat-option [value]="c.id">{{ c.etichetta }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-slide-toggle
            [ngModel]="conDisattivate()"
            (ngModelChange)="conDisattivate.set($event)"
          >
            Mostra le squadre disattivate
          </mat-slide-toggle>
          <mat-slide-toggle [ngModel]="conStorico()" (ngModelChange)="conStorico.set($event)">
            Mostra lo storico
          </mat-slide-toggle>
        </div>
      }

      @if (caricamento()) {
        <div class="gruppo" aria-busy="true" aria-label="Caricamento delle squadre">
          <div class="scheletro" aria-hidden="true"></div>
          <div class="scheletro" aria-hidden="true"></div>
        </div>
      } @else if (squadre().length === 0) {
        <section class="vuoto">
          <mat-icon aria-hidden="true">groups</mat-icon>
          <h2>Nessuna squadra</h2>
          @if (puoModificare() && cantieri().length > 0) {
            <p>
              Una squadra lavora su un cantiere, ha un caposquadra e le persone della ditta con il
              periodo in cui ne fanno parte.
            </p>
            <button mat-flat-button (click)="nuova()">
              <mat-icon>group_add</mat-icon>Crea la prima squadra
            </button>
          } @else if (puoModificare()) {
            <p>Per creare una squadra serve almeno un cantiere visibile.</p>
          } @else {
            <p>Le squadre create dal capocantiere compariranno qui.</p>
          }
        </section>
      } @else if (gruppi().length === 0) {
        <section class="vuoto">
          <mat-icon aria-hidden="true">filter_alt_off</mat-icon>
          <h2>Nessuna squadra corrisponde ai filtri</h2>
          <button mat-button (click)="azzera()">Azzera i filtri</button>
        </section>
      } @else {
        @for (g of gruppi(); track g.siteId) {
          <section class="gruppo">
            <h2>{{ nomeCantiere(g.siteId) }}</h2>
            <mat-accordion multi>
              @for (s of g.squadre; track s.id) {
                <mat-expansion-panel
                  [class.spenta]="!s.active"
                  [expanded]="espansa().has(s.id)"
                  (opened)="apertura(s.id, true)"
                  (closed)="apertura(s.id, false)"
                >
                  <mat-expansion-panel-header>
                    <mat-panel-title>
                      <span class="nome">{{ s.name }}</span>
                      @if (!s.active) {
                        <span class="etichetta"
                          ><mat-icon aria-hidden="true">block</mat-icon>Disattivata</span
                        >
                      }
                    </mat-panel-title>
                    <mat-panel-description>
                      @if (s.leaderId) {
                        <span class="capo"
                          ><mat-icon aria-hidden="true">star</mat-icon
                          >{{ nomePersona(s.leaderId) }}</span
                        >
                      } @else {
                        <span class="capo senza"
                          ><mat-icon aria-hidden="true">star_border</mat-icon>Caposquadra da
                          impostare</span
                        >
                      }
                      <span class="num"
                        >{{ inSquadra(s) }} {{ inSquadra(s) === 1 ? 'persona' : 'persone' }}</span
                      >
                    </mat-panel-description>
                  </mat-expansion-panel-header>

                  @if (s.notes) {
                    <p class="note">{{ s.notes }}</p>
                  }
                  @if (!s.leaderId && s.active && puoModificare() && periodi(s).length > 0) {
                    <p class="nessuno" role="note">
                      Scegli chi guida la squadra dal menu di una persona, «Imposta caposquadra».
                      Può guidarla chi è segnato caposquadra nell'elenco personale.
                    </p>
                  }

                  @if (periodi(s).length === 0) {
                    <p class="nessuno">
                      Nessuna persona in squadra{{ conStorico() ? '' : ' oggi' }}.
                    </p>
                  } @else {
                    <div class="elenco" role="list">
                      <div class="intestazione">
                        <span>Persona</span><span>In squadra dal</span><span>Fino al</span
                        ><span>Stato</span><span></span>
                      </div>
                      @for (m of periodi(s); track m.id) {
                        <div class="riga" role="listitem" [class.chiuso]="stato(m) === 'chiuso'">
                          <span class="col-nome">
                            <span class="titolo">{{ nomePersona(m.workerId) }}</span>
                            @if (m.role === 'leader') {
                              <span class="etichetta"
                                ><mat-icon aria-hidden="true">star</mat-icon>Caposquadra</span
                              >
                            }
                          </span>
                          <span class="col-dal num"
                            ><span class="mobile">Dal </span>{{ data(m.validFrom) }}</span
                          >
                          <span class="col-al num">
                            @if (m.validUntil) {
                              <span class="mobile">Al </span>{{ data(m.validUntil) }}
                            } @else {
                              Senza fine
                            }
                          </span>
                          <span class="col-stato">{{ testoStato(m) }}</span>
                          <span class="col-azioni">
                            @if (
                              puoModificare() &&
                              stato(m) !== 'chiuso' &&
                              m.role === 'worker' &&
                              s.active
                            ) {
                              <button
                                mat-icon-button
                                [matMenuTriggerFor]="menuMembro"
                                [attr.aria-label]="'Azioni per ' + nomePersona(m.workerId)"
                              >
                                <mat-icon>more_vert</mat-icon>
                              </button>
                              <mat-menu #menuMembro="matMenu">
                                @if (puoGuidare(m) && stato(m) === 'in-corso') {
                                  <button mat-menu-item (click)="impostaCaposquadra(s, m)">
                                    <mat-icon>star</mat-icon>Imposta caposquadra
                                  </button>
                                }
                                <button mat-menu-item (click)="periodo('chiudi', s, m)">
                                  <mat-icon>event_busy</mat-icon>Chiudi il periodo
                                </button>
                                <button mat-menu-item (click)="periodo('cambia', s, m)">
                                  <mat-icon>swap_horiz</mat-icon>Cambia squadra
                                </button>
                              </mat-menu>
                            }
                          </span>
                        </div>
                      }
                    </div>
                  }

                  @if (puoModificare()) {
                    <div class="azioni-squadra">
                      @if (s.active) {
                        <button
                          mat-stroked-button
                          (click)="periodo('aggiungi', s)"
                          data-testid="add-member"
                        >
                          <mat-icon>person_add</mat-icon>Aggiungi persona
                        </button>
                      }
                      <span class="spacer"></span>
                      <button mat-button (click)="modifica(s)">
                        <mat-icon>edit</mat-icon>Modifica squadra
                      </button>
                      <button mat-button (click)="elimina(s)">
                        <mat-icon>delete</mat-icon>Elimina
                      </button>
                    </div>
                  }
                </mat-expansion-panel>
              }
            </mat-accordion>
          </section>
        }
      }
    </div>
  `,
  styles: `
    .filtri {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px 24px;
      margin-bottom: 20px;
    }
    .cantiere {
      width: 280px;
      max-width: 100%;
    }
    .spacer {
      flex: 1;
    }
    .gruppo {
      margin-bottom: 28px;
    }
    .gruppo h2 {
      margin: 0 0 12px;
      font: var(--mat-sys-title-medium);
    }
    .scheletro {
      height: 56px;
      margin-bottom: 8px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface-container-high);
    }
    mat-expansion-panel.spenta .nome {
      color: var(--mat-sys-on-surface-variant);
    }
    .nome,
    .titolo {
      overflow-wrap: anywhere;
    }
    .nome {
      font-weight: 600;
    }
    mat-panel-title {
      flex: 1 1 40%;
      align-items: center;
      gap: 12px;
    }
    mat-panel-description {
      flex: 1 1 60%;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
    }
    .capo {
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
    .capo.senza {
      color: var(--mat-sys-on-surface-variant);
    }
    .capo mat-icon,
    .etichetta mat-icon {
      font-size: 16px;
      width: 16px;
      height: 16px;
    }
    .etichetta {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 8px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-surface-container-highest);
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-label-small);
      font-weight: 400;
    }
    .num {
      font-variant-numeric: tabular-nums;
    }
    .note,
    .nessuno {
      margin: 0 0 12px;
      color: var(--mat-sys-on-surface-variant);
    }
    .elenco {
      display: flex;
      flex-direction: column;
      margin-bottom: 12px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-medium);
      overflow: hidden;
    }
    .intestazione,
    .riga {
      display: grid;
      grid-template-columns: minmax(180px, 2fr) 1fr 1fr 1fr 48px;
      align-items: center;
      gap: 12px;
      padding: 8px 12px 8px 16px;
    }
    .intestazione {
      background: var(--mat-sys-surface-container);
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-label-medium);
    }
    .riga {
      border-top: 1px solid var(--mat-sys-outline-variant);
      min-height: 48px;
    }
    .riga.chiuso {
      color: var(--mat-sys-on-surface-variant);
    }
    .col-nome {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }
    .titolo {
      font-weight: 500;
    }
    .mobile {
      display: none;
    }
    .azioni-squadra {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }
    .vuoto {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
      padding: 48px 16px;
      text-align: center;
      color: var(--mat-sys-on-surface-variant);
    }
    .vuoto mat-icon {
      font-size: 48px;
      width: 48px;
      height: 48px;
    }
    .vuoto h2 {
      margin: 0;
      font: var(--mat-sys-title-large);
      color: var(--mat-sys-on-surface);
    }
    .vuoto p {
      max-width: 52ch;
      margin: 0 0 8px;
    }
    @media (max-width: 900px) {
      mat-panel-title,
      mat-panel-description {
        flex: 1 1 0;
        min-width: 0;
      }
      mat-panel-description {
        flex-direction: column;
        align-items: flex-end;
        gap: 2px;
        text-align: right;
      }
      .intestazione {
        display: none;
      }
      .riga {
        grid-template-columns: 1fr auto;
        grid-template-areas:
          'nome azioni'
          'dal azioni'
          'al azioni'
          'stato azioni';
        gap: 2px 8px;
      }
      .col-nome {
        grid-area: nome;
      }
      .col-dal {
        grid-area: dal;
      }
      .col-al {
        grid-area: al;
      }
      .col-stato {
        grid-area: stato;
        color: var(--mat-sys-on-surface-variant);
        font: var(--mat-sys-body-small);
      }
      .col-azioni {
        grid-area: azioni;
        align-self: center;
      }
      .mobile {
        display: inline;
        color: var(--mat-sys-on-surface-variant);
      }
    }
  `,
})
export class GestioneSquadrePage implements OnInit {
  private readonly service = inject(SquadreService);
  private readonly personaleService = inject(PersonaleService);
  private readonly cantieriService = inject(CantieriService);
  private readonly profile = inject(ProfiloService);
  private readonly dialog = inject(MatDialog);
  private readonly snack = inject(MatSnackBar);

  readonly oggi = oggiIso();
  readonly caricamento = signal(true);
  readonly squadre = signal<Squadra[]>([]);
  readonly membri = signal<MembroSquadra[]>([]);
  readonly persone = signal<Persona[]>([]);
  readonly cantieri = signal<CantiereOpzione[]>([]);
  readonly cantiere = signal('');
  readonly conDisattivate = signal(false);
  readonly conStorico = signal(false);
  readonly espansa = signal<Set<string>>(new Set());

  readonly attive = computed(() => this.squadre().filter((s) => s.active).length);
  readonly gruppi = computed(() => {
    const filtro = this.cantiere();
    const visibili = this.squadre().filter(
      (s) => (this.conDisattivate() || s.active) && (!filtro || s.siteId === filtro),
    );
    return raggruppaPerCantiere(
      visibili,
      this.cantieri().map((c) => c.id),
    );
  });

  puoModificare(): boolean {
    return this.profile.hasPermission('maestranze-elenco:edit');
  }

  async ngOnInit(): Promise<void> {
    try {
      const [dati, persone, cantieri] = await Promise.all([
        this.service.load(),
        this.personaleService.load(),
        this.caricaCantieri(),
      ]);
      this.squadre.set(dati.squadre);
      this.membri.set(dati.membri);
      this.persone.set(persone);
      this.cantieri.set(cantieri);
    } finally {
      this.caricamento.set(false);
    }
  }

  /** Cantieri non chiusi; chi non vede i cantieri non può creare squadre né filtrarle per cantiere. */
  private async caricaCantieri(): Promise<CantiereOpzione[]> {
    if (!this.profile.hasPermission('cantieri-elenco:view')) {
      return [];
    }
    return (await this.cantieriService.load())
      .filter((c) => c.status !== 'closed')
      .map((c) => ({ id: c.id, etichetta: `${c.code ? c.code + ' · ' : ''}${c.name}` }));
  }

  nomeCantiere(id: string): string {
    return this.cantieri().find((c) => c.id === id)?.etichetta ?? 'Cantiere';
  }

  nomePersona(id: string): string {
    const p = this.persone().find((x) => x.id === id);
    return p ? nomeCompleto(p) : 'Persona non visibile';
  }

  data(iso: string): string {
    return dataItaliana(iso);
  }

  inSquadra(s: Squadra): number {
    return contaAttivi(this.membri(), s.id, this.oggi);
  }

  /** Periodi mostrati: quelli in corso e futuri, e con «Mostra lo storico» anche i chiusi. */
  periodi(s: Squadra): MembroSquadra[] {
    return periodiDi(this.membri(), s.id, this.oggi).filter(
      (m) => this.conStorico() || this.stato(m) !== 'chiuso',
    );
  }

  stato(m: MembroSquadra) {
    return statoPeriodo(m, this.oggi);
  }

  testoStato(m: MembroSquadra): string {
    return { 'in-corso': 'In squadra', futuro: 'Dal giorno indicato', chiuso: 'Storico' }[
      this.stato(m)
    ];
  }

  apertura(id: string, aperta: boolean): void {
    this.espansa.update((set) => {
      const nuovo = new Set(set);
      if (aperta) nuovo.add(id);
      else nuovo.delete(id);
      return nuovo;
    });
  }

  azzera(): void {
    this.cantiere.set('');
    this.conDisattivate.set(false);
  }

  /** Può guidare una squadra chi nell'elenco personale è segnato caposquadra (ditta, attivo). */
  puoGuidare(m: MembroSquadra): boolean {
    const p = this.persone().find((x) => x.id === m.workerId);
    return !!p && p.teamLeader && p.active && p.kind === 'company';
  }

  /** Sceglie chi guida la squadra: se ce n'era un altro, esce dalla squadra (si rimette come persona se serve). */
  async impostaCaposquadra(s: Squadra, m: MembroSquadra): Promise<void> {
    if (s.leaderId && s.leaderId !== m.workerId) {
      const ok = await openConfirm(this.dialog, {
        title: 'Cambiare il caposquadra?',
        message: `${this.nomePersona(s.leaderId)} non guiderà più ${s.name} e uscirà dalla squadra da oggi. Per tenerlo in squadra aggiungilo come persona.`,
        confirm: 'Cambia caposquadra',
      });
      if (!ok) return;
    }
    await this.service.impostaCaposquadra(s, m.workerId);
    await this.ricarica();
    this.snack.open(`${this.nomePersona(m.workerId)} guida ${s.name}`, undefined, {
      duration: 3000,
    });
  }

  async nuova(): Promise<void> {
    await this.apriForm();
  }

  async modifica(s: Squadra): Promise<void> {
    await this.apriForm(s);
  }

  private async apriForm(squadra?: Squadra): Promise<void> {
    const data: DatiDialogoSquadra = {
      squadra,
      cantieri: this.cantieri(),
      siteId: this.cantiere() || undefined,
      membriAttivi: squadra ? this.inSquadra(squadra) : 0,
    };
    const ref = this.dialog.open<SquadraFormDialog, DatiDialogoSquadra, DatiSquadra>(
      SquadraFormDialog,
      { data, width: '560px', maxWidth: '95vw', autoFocus: 'first-tabbable' },
    );
    const dati = await firstValueFrom(ref.afterClosed());
    if (!dati) return;
    const creata = await this.service.salvaSquadra(dati, squadra);
    this.apertura(creata.id, true);
    await this.ricarica();
    this.snack.open(squadra ? 'Squadra salvata' : 'Squadra creata', undefined, { duration: 3000 });
  }

  async elimina(s: Squadra): Promise<void> {
    const ok = await openConfirm(this.dialog, {
      title: 'Eliminare questa squadra?',
      message: `${s.name} e i periodi dei suoi membri spariscono dall'elenco. Per tenere lo storico disattivala.`,
      confirm: 'Elimina',
    });
    if (!ok) return;
    await this.service.eliminaSquadra(s);
    await this.ricarica();
    this.snack.open('Squadra eliminata', undefined, { duration: 3000 });
  }

  async periodo(modo: ModoPeriodo, s: Squadra, m?: MembroSquadra): Promise<void> {
    const data: DatiDialogoPeriodo = {
      modo,
      oggi: this.oggi,
      squadraId: s.id,
      squadraNome: s.name,
      periodo: m,
      nomePersona: m ? this.nomePersona(m.workerId) : undefined,
      // Solo persone libere: chi ha già un periodo in corso o futuro in una squadra non compare.
      persone: personeLibere(this.persone(), this.membri(), this.oggi).map((p) => ({
        id: p.id,
        etichetta: nomeCompleto(p),
      })),
      altreSquadre: this.squadre()
        .filter((x) => x.active && x.id !== s.id)
        .map((x) => ({ id: x.id, etichetta: `${x.name} · ${this.nomeCantiere(x.siteId)}` })),
      membri: this.membri(),
    };
    const ref = this.dialog.open<SquadraPeriodoDialog, DatiDialogoPeriodo, EsitoPeriodo>(
      SquadraPeriodoDialog,
      { data, width: '520px', maxWidth: '95vw', autoFocus: 'first-tabbable' },
    );
    const esito = await firstValueFrom(ref.afterClosed());
    if (!esito) return;
    let messaggio = 'Persona aggiunta alla squadra';
    if (esito.modo === 'aggiungi') {
      await this.service.aggiungiMembro({
        squadId: s.id,
        workerId: esito.workerId,
        validFrom: esito.dal,
        validUntil: esito.al,
        role: 'worker',
      });
    } else if (esito.modo === 'chiudi' && m) {
      await this.service.chiudiPeriodo(m, esito.ultimoGiorno);
      messaggio = 'Periodo chiuso';
    } else if (esito.modo === 'cambia' && m) {
      await this.service.cambiaSquadra(m, esito.squadraId, esito.ultimoGiorno);
      messaggio = 'Squadra cambiata';
    }
    await this.ricarica();
    this.snack.open(messaggio, undefined, { duration: 3000 });
  }

  private async ricarica(): Promise<void> {
    const dati = await this.service.load();
    this.squadre.set(dati.squadre);
    this.membri.set(dati.membri);
  }
}
