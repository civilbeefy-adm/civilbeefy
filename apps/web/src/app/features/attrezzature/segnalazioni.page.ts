import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { firstValueFrom } from 'rxjs';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { openConfirm } from '../../shared/dialogo-conferma';
import { CantieriService } from '../cantieri/cantieri.service';
import { Opzione } from './attrezzatura.dialog';
import {
  Attrezzatura,
  ETICHETTE_STATO_SEGNALAZIONE,
  ETICHETTE_TIPO_SEGNALAZIONE,
  Segnalazione,
  dataIt,
} from './attrezzature.model';
import { AttrezzatureService } from './attrezzature.service';
import {
  DatiDialogoSegnalazione,
  EsitoDialogoSegnalazione,
  SegnalazioneDialog,
} from './segnalazione.dialog';

const CHIAVE_CANTIERE = 'attrezzature.cantiere';

/**
 * Segnalazioni su attrezzature e mezzi (voce 1.16b). Dal telefono chiunque lavori in cantiere fa «Segnala un
 * problema» con foto; capocantiere e manager le vedono «Da gestire», le prendono in carico e le chiudono con l'esito.
 */
@Component({
  selector: 'app-segnalazioni',
  imports: [
    FormsModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatFormFieldModule,
    MatIconModule,
    MatSelectModule,
  ],
  template: `
    <div class="page">
      <div class="page-header">
        <h1>{{ gestore() ? 'Segnalazioni' : 'Segnala un problema' }}</h1>
        @if (gestore()) {
          <span class="subtitle">{{ daGestire().length }} da gestire</span>
        }
        <span class="spacer"></span>
        <button mat-flat-button class="segnala" (click)="nuova()" data-testid="new-report">
          <mat-icon>report_problem</mat-icon>Segnala un problema
        </button>
      </div>

      @if (offline()) {
        <p class="offline" role="status">
          <mat-icon aria-hidden="true">cloud_off</mat-icon>Sei offline: le segnalazioni partono
          quando torna la rete.
        </p>
      }

      @if (gestore() && segnalazioni().length > 0) {
        <div class="filtri">
          <mat-button-toggle-group
            aria-label="Da gestire o chiuse"
            hideSingleSelectionIndicator
            [value]="vista()"
            (change)="vista.set($event.value)"
          >
            <mat-button-toggle value="aperte"
              ><span class="conta">{{ daGestire().length }}</span> Da gestire</mat-button-toggle
            >
            <mat-button-toggle value="chiuse"
              ><span class="conta">{{ chiuse().length }}</span> Chiuse</mat-button-toggle
            >
          </mat-button-toggle-group>
          <mat-form-field subscriptSizing="dynamic" class="cantiere">
            <mat-label>Cantiere</mat-label>
            <mat-select [ngModel]="filtroCantiere()" (ngModelChange)="filtroCantiere.set($event)">
              <mat-option value="">Tutti</mat-option>
              @for (c of cantieri(); track c.id) {
                <mat-option [value]="c.id">{{ c.etichetta }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
        </div>
      }

      @if (caricamento()) {
        <div class="schede" aria-busy="true" aria-label="Caricamento delle segnalazioni">
          @for (n of [1, 2, 3]; track n) {
            <div class="scheda scheletro" aria-hidden="true"></div>
          }
        </div>
      } @else if (visibili().length === 0) {
        <section class="vuoto">
          <mat-icon aria-hidden="true">{{
            gestore() && vista() === 'aperte' ? 'task_alt' : 'report_problem'
          }}</mat-icon>
          @if (gestore() && vista() === 'aperte') {
            <h2>Nessuna segnalazione da gestire</h2>
            <p>
              Quando un operaio segnala un guasto o una manutenzione, la trovi qui e ricevi un
              avviso.
            </p>
          } @else if (gestore()) {
            <h2>Nessuna segnalazione chiusa</h2>
          } @else {
            <h2>Un mezzo non funziona?</h2>
            <p>
              Scegli il mezzo, scrivi cosa succede e scatta una foto: il capocantiere riceve subito
              l'avviso.
            </p>
            <button mat-flat-button (click)="nuova()">
              <mat-icon>report_problem</mat-icon>Segnala un problema
            </button>
          }
        </section>
      } @else {
        @if (!gestore()) {
          <h2 class="sezione">Le mie segnalazioni</h2>
        }
        <div class="schede" role="list">
          @for (s of visibili(); track s.id) {
            <article
              class="scheda"
              role="listitem"
              [class.guasto]="s.kind === 'fault' && s.status !== 'closed'"
            >
              <button type="button" class="corpo" (click)="apri(s)">
                <span class="riga-alta">
                  <span class="chip" [class.errore]="s.kind === 'fault'">{{ tipi[s.kind] }}</span>
                  <span class="stato" [class.taken]="s.status === 'taken'">
                    <mat-icon aria-hidden="true">{{ iconaStato[s.status] }}</mat-icon>{{
                      stati[s.status]
                    }}
                  </span>
                </span>
                <span class="mezzo">{{ nomeAttrezzatura(s.equipmentId) }}</span>
                <span class="descrizione">{{ s.description }}</span>
                <span class="sotto">
                  {{ nomeCantiere(s.siteId) }} · {{ data(s.createdAt)
                  }}{{ s.reportedByName ? ' · ' + s.reportedByName : '' }}
                </span>
                @if (s.status === 'closed' && s.outcome) {
                  <span class="esito"
                    ><mat-icon aria-hidden="true">task_alt</mat-icon>{{ s.outcome }}</span
                  >
                }
              </button>
              @if (gestore() && s.status !== 'closed') {
                <div class="azioni">
                  @if (s.status === 'open') {
                    <button mat-button (click)="prendi(s)">
                      <mat-icon>pan_tool</mat-icon>Prendi in carico
                    </button>
                  }
                  <button mat-stroked-button (click)="apri(s, 'chiudi')">
                    <mat-icon>task_alt</mat-icon>Chiudi con intervento
                  </button>
                </div>
              }
            </article>
          }
        </div>
      }
    </div>
  `,
  styles: `
    .spacer {
      flex: 1;
    }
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
    .filtri {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px;
      margin-bottom: 20px;
    }
    .cantiere {
      width: 280px;
    }
    .conta {
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      margin-right: 4px;
    }
    .sezione {
      margin: 0 0 12px;
      font: var(--mat-sys-title-medium);
    }
    .schede {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(340px, 1fr));
      gap: 16px;
    }
    .scheda {
      display: flex;
      flex-direction: column;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface);
      overflow: hidden;
      transition: border-color 150ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    .scheda:hover {
      border-color: var(--mat-sys-outline);
    }
    .scheda.guasto {
      border-left: 4px solid var(--mat-sys-error);
    }
    .scheletro {
      min-height: 150px;
      background: var(--mat-sys-surface-container);
    }
    .corpo {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 6px;
      padding: 16px 18px 12px;
      border: 0;
      background: none;
      color: inherit;
      text-align: left;
      font: inherit;
      cursor: pointer;
    }
    .corpo:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: -2px;
    }
    .riga-alta {
      display: flex;
      justify-content: space-between;
      align-items: center;
      width: 100%;
    }
    .chip {
      padding: 2px 10px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-tertiary);
      color: var(--mat-sys-on-tertiary);
      font: var(--mat-sys-label-medium);
    }
    .chip.errore {
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
    .stato {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font: var(--mat-sys-label-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .stato.taken {
      color: var(--mat-sys-primary);
    }
    .stato mat-icon {
      font-size: 16px;
      width: 16px;
      height: 16px;
    }
    .mezzo {
      font: var(--mat-sys-title-medium);
    }
    .descrizione {
      font: var(--mat-sys-body-medium);
      display: -webkit-box;
      -webkit-line-clamp: 3;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }
    .sotto {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .esito {
      display: flex;
      align-items: flex-start;
      gap: 6px;
      margin-top: 4px;
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-primary);
    }
    .esito mat-icon {
      font-size: 16px;
      width: 16px;
      height: 16px;
    }
    .azioni {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      gap: 8px;
      padding: 8px 12px 12px;
      margin-top: auto;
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
      max-width: 46ch;
    }
    @media (prefers-reduced-motion: reduce) {
      .scheda {
        transition: none;
      }
    }
    @media (max-width: 600px) {
      .schede {
        grid-template-columns: 1fr;
      }
      .segnala {
        width: 100%;
        height: 52px;
      }
      .page-header {
        flex-wrap: wrap;
      }
    }
  `,
})
export class SegnalazioniPage implements OnInit {
  private readonly service = inject(AttrezzatureService);
  private readonly cantieriService = inject(CantieriService);
  private readonly profile = inject(ProfiloService);
  private readonly dialog = inject(MatDialog);
  private readonly snack = inject(MatSnackBar);

  readonly data = dataIt;
  readonly tipi = ETICHETTE_TIPO_SEGNALAZIONE;
  readonly stati = ETICHETTE_STATO_SEGNALAZIONE;
  readonly iconaStato = { open: 'schedule', taken: 'pan_tool', closed: 'task_alt' } as const;

  readonly caricamento = signal(true);
  readonly offline = signal(false);
  readonly segnalazioni = signal<Segnalazione[]>([]);
  readonly attrezzature = signal<Attrezzatura[]>([]);
  readonly cantieri = signal<Opzione[]>([]);
  readonly vista = signal<'aperte' | 'chiuse'>('aperte');
  readonly filtroCantiere = signal('');

  readonly gestore = computed(() => this.profile.hasPermission('attrezzature-segnalazioni:edit'));
  private readonly perCantiere = computed(() =>
    this.segnalazioni().filter((s) => !this.filtroCantiere() || s.siteId === this.filtroCantiere()),
  );
  readonly daGestire = computed(() => this.perCantiere().filter((s) => s.status !== 'closed'));
  readonly chiuse = computed(() => this.perCantiere().filter((s) => s.status === 'closed'));
  readonly visibili = computed(() => {
    if (!this.gestore()) return this.segnalazioni();
    return this.vista() === 'aperte' ? this.daGestire() : this.chiuse();
  });

  async ngOnInit(): Promise<void> {
    try {
      const [segnalazioni, attrezzature, cantieri] = await Promise.all([
        this.service.segnalazioni(),
        this.service.load(),
        this.caricaCantieri(),
      ]);
      this.segnalazioni.set(segnalazioni.segnalazioni);
      this.offline.set(segnalazioni.offline);
      this.attrezzature.set(attrezzature.attrezzature);
      this.cantieri.set(cantieri);
    } finally {
      this.caricamento.set(false);
    }
  }

  private async caricaCantieri(): Promise<Opzione[]> {
    if (!this.profile.hasPermission('cantieri-elenco:view')) return [];
    try {
      return (await this.cantieriService.load())
        .filter((c) => c.status !== 'closed')
        .map((c) => ({ id: c.id, etichetta: `${c.code ? c.code + ' · ' : ''}${c.name}` }));
    } catch {
      return [];
    }
  }

  private async ricarica(): Promise<void> {
    const r = await this.service.segnalazioni();
    this.segnalazioni.set(r.segnalazioni);
    this.offline.set(r.offline);
  }

  nomeAttrezzatura(id: string): string {
    const a = this.attrezzature().find((x) => x.id === id);
    return a ? `${a.name}${a.serial ? ' · ' + a.serial : ''}` : 'Attrezzatura';
  }

  nomeCantiere(id: string | null): string {
    return this.cantieri().find((c) => c.id === id)?.etichetta ?? 'Cantiere non indicato';
  }

  private datiDialogo(
    s: Segnalazione | undefined,
    modo: DatiDialogoSegnalazione['modo'],
  ): DatiDialogoSegnalazione {
    const me = this.profile.me();
    return {
      segnalazione: s,
      modo,
      attrezzature: this.attrezzature(),
      cantieri: this.cantieri(),
      cantiere: localStorage.getItem(CHIAVE_CANTIERE),
      gestore: this.gestore(),
      autore: !!s && s.reportedBy === me?.userId,
      costi:
        this.profile.hasPermission('attrezzature-noleggi:view') ||
        this.profile.hasPermission('attrezzature-parco:view'),
    };
  }

  async nuova(): Promise<void> {
    await this.apriDialogo(undefined, 'nuova');
  }

  async apri(s: Segnalazione, modo: 'vedi' | 'chiudi' = 'vedi'): Promise<void> {
    await this.apriDialogo(s, modo);
  }

  async prendi(s: Segnalazione): Promise<void> {
    await this.service.aggiornaSegnalazione(s, {
      equipmentId: s.equipmentId,
      siteId: s.siteId,
      kind: s.kind,
      description: s.description,
      status: 'taken',
      outcome: s.outcome,
      cost: s.cost,
      conditionAfter: s.conditionAfter,
    });
    this.snack.open('Presa in carico', undefined, { duration: 3000 });
    await this.ricarica();
  }

  private async apriDialogo(
    s: Segnalazione | undefined,
    modo: DatiDialogoSegnalazione['modo'],
  ): Promise<void> {
    const ref = this.dialog.open<
      SegnalazioneDialog,
      DatiDialogoSegnalazione,
      EsitoDialogoSegnalazione
    >(SegnalazioneDialog, {
      data: this.datiDialogo(s, modo),
      width: '600px',
      maxWidth: '95vw',
      autoFocus: 'first-tabbable',
    });
    const esito = await firstValueFrom(ref.afterClosed());
    if (!esito) return;
    if (esito.azione === 'nuova') {
      const me = this.profile.me();
      if (esito.dati.siteId) localStorage.setItem(CHIAVE_CANTIERE, esito.dati.siteId);
      await this.service.segnala(esito.id, esito.dati, {
        id: me?.userId ?? '',
        nome: me?.name ?? null,
      });
      this.snack.open('Segnalazione inviata al capocantiere', undefined, { duration: 4000 });
    } else if (esito.azione === 'aggiorna' && s) {
      await this.service.aggiornaSegnalazione(s, esito.dati);
      this.snack.open(
        esito.dati.status === 'closed' ? 'Intervento registrato' : 'Salvato',
        undefined,
        {
          duration: 3000,
        },
      );
    } else if (esito.azione === 'elimina' && s) {
      const ok = await openConfirm(this.dialog, {
        title: 'Eliminare la segnalazione?',
        message: 'Non comparirà più tra le segnalazioni né nella storia del mezzo.',
        confirm: 'Elimina',
      });
      if (!ok) return;
      await this.service.eliminaSegnalazione(s);
    }
    await this.ricarica();
  }
}
