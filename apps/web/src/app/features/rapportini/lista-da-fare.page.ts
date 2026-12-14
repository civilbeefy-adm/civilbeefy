import { NgTemplateOutlet } from '@angular/common';
import { Component, OnInit, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { ActivatedRoute, Router } from '@angular/router';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { openConfirm } from '../../shared/dialogo-conferma';
import { AttrezzatureService } from '../attrezzature/attrezzature.service';
import { sulCantiere } from '../attrezzature/attrezzature.model';
import { Cantiere, CantieriService } from '../cantieri/cantieri.service';
import { SceltaGiornoComponent } from '../maestranze/ore-comandi';
import { giornoIso } from '../maestranze/ore.service';
import { PersonaleService, nomeCompleto } from '../maestranze/personale.service';
import { SquadreService } from '../maestranze/squadre.service';
import { CompitoDialog, DatiDialogoCompito, EsitoDialogoCompito, Opzione } from './compito.dialog';
import {
  CompitiService,
  Compito,
  DatiCompito,
  ENTITA_FOTO_COMPITI,
  ENTITA_FOTO_ESITI,
  EsitoCompito,
  linkMappa,
} from './compiti.service';
import { DatiDialogoFoto, FotoDialog } from './foto.dialog';

const FORMATO_GIORNO = new Intl.DateTimeFormat('it-IT', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});

function datiDi(c: Compito): DatiCompito {
  return {
    siteId: c.siteId,
    title: c.title,
    details: c.details,
    dueDate: c.dueDate,
    latitude: c.latitude,
    longitude: c.longitude,
    assigneeWorkers: c.assigneeWorkers,
    assigneeTeams: c.assigneeTeams,
    equipmentIds: c.equipmentIds,
    stage: c.stage,
    status: c.status,
    forwardedFrom: c.forwardedFrom,
  };
}

/**
 * Lista da fare del cantiere (voce 1.13c): il capocantiere assegna i lavori del giorno a squadre e persone, con
 * attrezzature, foto e posizione, e vede gli esiti che arrivano con le ore; il Manager prepara compiti per il
 * capocantiere, che li gira alle squadre. Un compito aperto dei giorni prima resta in cima finché non si chiude.
 */
@Component({
  selector: 'app-lista-da-fare',
  imports: [
    FormsModule,
    NgTemplateOutlet,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatMenuModule,
    MatSelectModule,
    SceltaGiornoComponent,
  ],
  template: `
    <div class="page">
      <div class="page-header">
        <h1>Lista da fare</h1>
        <span class="subtitle">{{ cantiere()?.name }}</span>
        <span class="spacer"></span>
        @if (puoModificare() && siteId()) {
          <button mat-flat-button type="button" (click)="nuovo()" data-testid="new-task">
            <mat-icon>add</mat-icon>Nuovo compito
          </button>
        }
      </div>

      @if (cantieri().length === 0 && !caricamento()) {
        <section class="vuoto">
          <mat-icon aria-hidden="true">construction</mat-icon>
          <h2>Nessun cantiere</h2>
          <p>La lista da fare si scrive sui cantieri in corso di cui sei responsabile.</p>
        </section>
      } @else {
        <div class="filtri">
          <mat-form-field subscriptSizing="dynamic" class="cantiere">
            <mat-label>Cantiere</mat-label>
            <mat-select [ngModel]="siteId()" (ngModelChange)="siteId.set($event)">
              @for (c of cantieri(); track c.id) {
                <mat-option [value]="c.id"
                  >{{ c.code ? c.code + ' · ' : '' }}{{ c.name }}</mat-option
                >
              }
            </mat-select>
          </mat-form-field>
          <app-scelta-giorno [(giorno)]="giorno" [conCalendario]="true" />
        </div>

        @if (offline()) {
          <p class="avviso" role="status">
            <mat-icon aria-hidden="true">cloud_off</mat-icon>Server non raggiungibile: vedi la lista
            salvata sul dispositivo, le modifiche partono appena torna la rete.
          </p>
        }

        @if (caricamento()) {
          <div class="scheletro" aria-busy="true" aria-label="Caricamento della lista"></div>
        } @else {
          @if (daGirare().length) {
            <section class="blocco" aria-labelledby="t-girare">
              <h2 id="t-girare">Dal Manager, da girare alle squadre</h2>
              @for (c of daGirare(); track c.id) {
                <ng-container *ngTemplateOutlet="scheda; context: { $implicit: c }"></ng-container>
              }
            </section>
          }

          <section class="blocco" aria-labelledby="t-fare">
            <div class="titolo-blocco">
              <h2 id="t-fare">Da fare</h2>
              <span class="conta">{{ daFare().length }}</span>
            </div>
            @for (c of daFare(); track c.id) {
              <ng-container *ngTemplateOutlet="scheda; context: { $implicit: c }"></ng-container>
            } @empty {
              <div class="vuoto piccolo">
                <mat-icon aria-hidden="true">checklist</mat-icon>
                <p>Niente da fare per {{ etichettaGiorno() }}.</p>
                @if (puoModificare()) {
                  <button mat-button type="button" (click)="nuovo()">
                    <mat-icon>add</mat-icon>Aggiungi il primo compito
                  </button>
                }
              </div>
            }
          </section>

          @if (fatti().length) {
            <section class="blocco" aria-labelledby="t-fatti">
              <div class="titolo-blocco">
                <h2 id="t-fatti">Fatti</h2>
                <span class="conta">{{ fatti().length }}</span>
              </div>
              @for (c of fatti(); track c.id) {
                <ng-container *ngTemplateOutlet="scheda; context: { $implicit: c }"></ng-container>
              }
            </section>
          }
        }
      }
    </div>

    <ng-template #scheda let-c>
      <article
        class="compito"
        [class.fatto]="c.status === 'done'"
        [class.manager]="c.stage === 'to_site_manager'"
        [attr.aria-label]="c.title"
      >
        <header>
          <div class="titolo">
            <h3>{{ c.title }}</h3>
            <div class="segni">
              @if (c.stage === 'to_site_manager') {
                <span class="segno manager">Dal Manager</span>
                @if (c.forwards) {
                  <span class="segno"
                    >Girato {{ c.forwards === 1 ? '1 volta' : c.forwards + ' volte' }}</span
                  >
                }
              } @else if (c.status === 'done') {
                <span class="segno ok"><mat-icon aria-hidden="true">task_alt</mat-icon>Fatto</span>
              } @else if (c.dueDate < giorno()) {
                <span class="segno ritardo"
                  ><mat-icon aria-hidden="true">history</mat-icon>Da
                  {{ giornoBreve(c.dueDate) }}</span
                >
              }
              @if (c.dueDate > giorno()) {
                <span class="segno">Per {{ giornoBreve(c.dueDate) }}</span>
              }
            </div>
          </div>
          @if (puoModificare()) {
            <button
              mat-icon-button
              type="button"
              [matMenuTriggerFor]="menu"
              aria-label="Altre azioni"
            >
              <mat-icon>more_vert</mat-icon>
            </button>
            <mat-menu #menu="matMenu">
              <button mat-menu-item type="button" (click)="modifica(c)">
                <mat-icon>edit</mat-icon>Modifica
              </button>
              @if (c.status === 'open' && c.stage === 'assigned') {
                <button mat-menu-item type="button" (click)="spostaADomani(c)">
                  <mat-icon>event_repeat</mat-icon>Sposta a domani
                </button>
              }
              <button mat-menu-item type="button" (click)="elimina(c)">
                <mat-icon>delete_outline</mat-icon>Elimina
              </button>
            </mat-menu>
          }
        </header>

        @if (c.details) {
          <p class="dettagli">{{ c.details }}</p>
        }

        <dl class="info">
          @if (c.assignees.length) {
            <div>
              <dt>
                <mat-icon aria-hidden="true">groups</mat-icon><span class="sr-only">A chi</span>
              </dt>
              <dd>{{ nomi(c.assignees) }}</dd>
            </div>
          }
          @if (c.equipment.length) {
            <div>
              <dt>
                <mat-icon aria-hidden="true">construction</mat-icon
                ><span class="sr-only">Attrezzature</span>
              </dt>
              <dd>{{ nomi(c.equipment) }}</dd>
            </div>
          }
          @if (mappa(c); as url) {
            <div>
              <dt>
                <mat-icon aria-hidden="true">location_on</mat-icon
                ><span class="sr-only">Posizione</span>
              </dt>
              <dd>
                <a [href]="url" target="_blank" rel="noopener">Apri la posizione sulla mappa</a>
              </dd>
            </div>
          }
          @if (c.createdByName) {
            <div>
              <dt><mat-icon aria-hidden="true">person</mat-icon><span class="sr-only">Da</span></dt>
              <dd class="sotto">Scritto da {{ c.createdByName }}</dd>
            </div>
          }
        </dl>

        @if (c.outcomes.length) {
          <ul class="esiti" aria-label="Esiti">
            @for (e of c.outcomes; track e.id) {
              <li [class.no]="!e.done">
                <mat-icon aria-hidden="true">{{ e.done ? 'check_circle' : 'cancel' }}</mat-icon>
                <span class="esito-testo">
                  <strong>{{ e.workerName }}: {{ e.done ? 'fatto' : 'non fatto' }}</strong>
                  @if (e.note) {
                    <span>{{ e.note }}</span>
                  }
                </span>
                <button
                  mat-icon-button
                  type="button"
                  (click)="fotoEsito(c, e)"
                  aria-label="Foto dell'esito"
                >
                  <mat-icon>photo_library</mat-icon>
                </button>
              </li>
            }
          </ul>
        }

        <div class="azioni">
          <button mat-button type="button" (click)="foto(c)">
            <mat-icon>photo_library</mat-icon>Foto
          </button>
          <span class="spacer"></span>
          @if (puoModificare()) {
            @if (c.stage === 'to_site_manager') {
              <button mat-flat-button type="button" (click)="gira(c)" data-testid="forward-task">
                <mat-icon>call_split</mat-icon
                >{{ c.forwards ? 'Gira di nuovo' : 'Gira alle squadre' }}
              </button>
            } @else if (c.status === 'open') {
              <button
                mat-stroked-button
                type="button"
                (click)="segna(c, 'done')"
                data-testid="task-done"
              >
                <mat-icon>task_alt</mat-icon>Segna come fatto
              </button>
            } @else {
              <button mat-button type="button" (click)="segna(c, 'open')">
                <mat-icon>undo</mat-icon>Segna come da fare
              </button>
            }
          }
        </div>
      </article>
    </ng-template>
  `,
  styles: `
    .spacer {
      flex: 1;
    }
    .filtri {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px;
      margin-bottom: 16px;
    }
    .cantiere {
      width: 300px;
    }
    .avviso {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 12px 16px;
      margin: 0 0 16px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface-container-high);
    }
    .scheletro {
      height: 320px;
      max-width: 880px;
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface-container);
    }
    .blocco {
      max-width: 880px;
      margin-bottom: 28px;
    }
    .blocco h2 {
      font: var(--mat-sys-title-medium);
      margin: 0 0 12px;
    }
    .titolo-blocco {
      display: flex;
      align-items: baseline;
      gap: 10px;
      margin-bottom: 12px;
    }
    .titolo-blocco h2 {
      margin: 0;
    }
    .conta {
      font: var(--mat-sys-label-large);
      color: var(--mat-sys-on-surface-variant);
      font-variant-numeric: tabular-nums;
    }
    .compito {
      padding: 14px 16px 8px 20px;
      margin-bottom: 12px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-left: 4px solid var(--mat-sys-outline);
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface);
    }
    .compito.fatto {
      border-left-color: var(--mat-sys-primary);
      background: var(--mat-sys-surface-container-low);
    }
    .compito.manager {
      border-left-color: var(--mat-sys-tertiary);
    }
    .compito header {
      display: flex;
      align-items: flex-start;
      gap: 8px;
    }
    .titolo {
      flex: 1;
      min-width: 0;
    }
    .compito h3 {
      font: var(--mat-sys-title-medium);
      margin: 4px 0 6px;
    }
    .compito.fatto h3 {
      color: var(--mat-sys-on-surface-variant);
    }
    .segni {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .segno {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 10px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-surface-container-high);
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-label-medium);
    }
    .segno mat-icon {
      font-size: 16px;
      width: 16px;
      height: 16px;
    }
    .segno.ok {
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .segno.ritardo {
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
    .segno.manager {
      background: var(--mat-sys-tertiary);
      color: var(--mat-sys-on-tertiary);
    }
    .dettagli {
      margin: 4px 0 8px;
      font: var(--mat-sys-body-medium);
      white-space: pre-line;
    }
    .info {
      display: flex;
      flex-direction: column;
      gap: 4px;
      margin: 8px 0;
    }
    .info div {
      display: flex;
      align-items: flex-start;
      gap: 8px;
    }
    .info dt mat-icon {
      font-size: 20px;
      width: 20px;
      height: 20px;
      color: var(--mat-sys-on-surface-variant);
    }
    .info dd {
      margin: 0;
      font: var(--mat-sys-body-medium);
    }
    .info a {
      color: var(--mat-sys-primary);
    }
    .sotto {
      color: var(--mat-sys-on-surface-variant);
    }
    .esiti {
      list-style: none;
      padding: 0;
      margin: 8px 0;
      border-top: 1px solid var(--mat-sys-outline-variant);
    }
    .esiti li {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 6px 0;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .esiti li > mat-icon {
      color: var(--mat-sys-primary);
    }
    .esiti li.no > mat-icon {
      color: var(--mat-sys-error);
    }
    .esito-testo {
      display: flex;
      flex-direction: column;
      flex: 1;
      min-width: 0;
      font: var(--mat-sys-body-medium);
    }
    .azioni {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      padding-top: 4px;
    }
    .vuoto {
      text-align: center;
      padding: 40px 16px;
    }
    .vuoto.piccolo {
      padding: 24px 16px;
      border: 1px dashed var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
    }
    .vuoto mat-icon {
      font-size: 40px;
      width: 40px;
      height: 40px;
      color: var(--mat-sys-on-surface-variant);
    }
    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
    }
    @media (max-width: 760px) {
      .cantiere {
        width: 100%;
      }
      .compito {
        padding: 12px 12px 6px 14px;
      }
    }
  `,
})
export class ListaDaFarePage implements OnInit {
  private readonly service = inject(CompitiService);
  private readonly cantieriService = inject(CantieriService);
  private readonly personale = inject(PersonaleService);
  private readonly squadreService = inject(SquadreService);
  private readonly attrezzatureService = inject(AttrezzatureService);
  private readonly profilo = inject(ProfiloService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly dialog = inject(MatDialog);
  private readonly snack = inject(MatSnackBar);

  protected readonly cantieri = signal<Cantiere[]>([]);
  protected readonly siteId = signal<string | null>(null);
  protected readonly giorno = signal(giornoIso());
  protected readonly compiti = signal<Compito[]>([]);
  protected readonly offline = signal(false);
  protected readonly caricamento = signal(true);

  protected readonly cantiere = computed(() => this.cantieri().find((c) => c.id === this.siteId()));
  protected readonly puoModificare = computed(() =>
    this.profilo.permissions().has('rapportini-lista:edit'),
  );
  protected readonly daGirare = computed(() =>
    this.ordinati().filter((c) => c.stage === 'to_site_manager'),
  );
  protected readonly daFare = computed(() =>
    this.ordinati().filter((c) => c.stage === 'assigned' && c.status === 'open'),
  );
  protected readonly fatti = computed(() =>
    this.ordinati().filter((c) => c.stage === 'assigned' && c.status === 'done'),
  );
  protected readonly etichettaGiorno = computed(() =>
    this.giorno() === giornoIso()
      ? 'oggi'
      : FORMATO_GIORNO.format(new Date(`${this.giorno()}T12:00:00`)),
  );
  /** Prima i compiti dei giorni prima (i più vecchi in cima), poi quelli del giorno per ora di creazione. */
  private readonly ordinati = computed(() =>
    [...this.compiti()].sort(
      (a, b) => a.dueDate.localeCompare(b.dueDate) || a.createdAt.localeCompare(b.createdAt),
    ),
  );

  constructor() {
    effect(() => {
      const siteId = this.siteId();
      const giorno = this.giorno();
      untracked(() => {
        if (siteId) {
          void this.carica(siteId, giorno);
          void this.router.navigate([], {
            queryParams: { site: siteId, date: giorno },
            replaceUrl: true,
          });
        }
      });
    });
  }

  async ngOnInit(): Promise<void> {
    await this.profilo.load();
    const query = this.route.snapshot.queryParamMap;
    const data = query.get('date');
    if (data && /^\d{4}-\d{2}-\d{2}$/.test(data)) {
      this.giorno.set(data);
    }
    const cantieri = (await this.cantieriService.load()).filter((c) => c.status !== 'closed');
    this.cantieri.set(cantieri);
    const scelto = cantieri.find((c) => c.id === query.get('site')) ?? cantieri[0];
    if (scelto) {
      this.siteId.set(scelto.id);
    } else {
      this.caricamento.set(false);
    }
  }

  protected giornoBreve(iso: string): string {
    if (iso === giornoIso(giornoIso(), -1)) {
      return 'ieri';
    }
    if (iso === giornoIso(giornoIso(), 1)) {
      return 'domani';
    }
    return new Date(`${iso}T12:00:00`).toLocaleDateString('it-IT', {
      day: 'numeric',
      month: 'short',
    });
  }

  protected nomi(l: { label?: string; name?: string }[]): string {
    return l.map((x) => x.label ?? x.name).join(', ');
  }

  protected mappa(c: Compito): string | null {
    return linkMappa(c);
  }

  protected async nuovo(): Promise<void> {
    await this.apri({});
  }

  protected async modifica(c: Compito): Promise<void> {
    await this.apri({ compito: c });
  }

  protected async gira(c: Compito): Promise<void> {
    await this.apri({ compito: c, gira: true });
  }

  protected async segna(c: Compito, status: 'open' | 'done'): Promise<void> {
    await this.salva(c.id, { ...datiDi(c), status }, c);
    this.snack.open(status === 'done' ? 'Segnato come fatto' : 'Segnato come da fare', undefined, {
      duration: 2500,
    });
  }

  protected async spostaADomani(c: Compito): Promise<void> {
    const domani = giornoIso(giornoIso(), 1);
    await this.salva(
      c.id,
      { ...datiDi(c), dueDate: domani > c.dueDate ? domani : giornoIso(c.dueDate, 1) },
      c,
    );
    this.snack.open('Spostato a domani', undefined, { duration: 2500 });
  }

  protected async elimina(c: Compito): Promise<void> {
    const ok = await openConfirm(this.dialog, {
      title: 'Eliminare il compito?',
      message: `«${c.title}» sparisce dalla lista e da «Le mie ore» di chi lo aveva.`,
      confirm: 'Elimina',
    });
    if (ok) {
      await this.service.elimina(c);
      this.compiti.update((l) => l.filter((x) => x.id !== c.id));
    }
  }

  protected foto(c: Compito): void {
    this.apriFoto({
      titolo: 'Foto del compito',
      sottotitolo: c.title,
      entityType: ENTITA_FOTO_COMPITI,
      entityId: c.id,
    });
  }

  protected fotoEsito(c: Compito, e: EsitoCompito): void {
    this.apriFoto({
      titolo: `Foto di ${e.workerName}`,
      sottotitolo: c.title,
      entityType: ENTITA_FOTO_ESITI,
      entityId: e.id,
    });
  }

  private apriFoto(data: DatiDialogoFoto): void {
    this.dialog.open(FotoDialog, { data, width: '560px', maxWidth: '100vw' });
  }

  private async apri(parte: Pick<DatiDialogoCompito, 'compito' | 'gira'>): Promise<void> {
    const siteId = this.siteId();
    if (!siteId) {
      return;
    }
    const [persone, { squadre }, { attrezzature }] = await Promise.all([
      this.personale.load().catch(() => []),
      this.squadreService.load().catch(() => ({ squadre: [], membri: [] })),
      this.attrezzatureService.load().catch(() => ({ attrezzature: [], offline: true })),
    ]);
    const sulPosto = persone.filter((p) => p.active && p.siteId === siteId);
    const ruoli = this.profilo.me()?.roles ?? [];
    const data: DatiDialogoCompito = {
      siteId,
      giorno: this.giorno() < giornoIso() ? giornoIso() : this.giorno(),
      ...parte,
      // Le squadre del cantiere (voce 1.12o): l'id della squadra, non più quello del caposquadra.
      squadre: squadre
        .filter((q) => q.active && q.siteId === siteId)
        .map<Opzione>((q) => ({ id: q.id, etichetta: q.name })),
      persone: sulPosto.map<Opzione>((p) => ({
        id: p.id,
        etichetta: nomeCompleto(p),
        dettaglio: p.qualification ?? p.companyName ?? undefined,
      })),
      attrezzature: attrezzature
        .filter((a) => a.siteId === siteId || sulCantiere(a, siteId) > 0)
        .map<Opzione>((a) => ({ id: a.id, etichetta: a.name })),
      alCapocantiere: ruoli.includes('manager') || ruoli.includes('proprieta'),
    };
    const esito = await new Promise<EsitoDialogoCompito | undefined>((risolvi) =>
      this.dialog
        .open(CompitoDialog, {
          data,
          width: '620px',
          maxWidth: '100vw',
          autoFocus: 'first-tabbable',
        })
        .afterClosed()
        .subscribe(risolvi),
    );
    if (!esito) {
      return;
    }
    const prima = parte.gira ? undefined : parte.compito;
    await this.salva(esito.id, esito.dati, prima);
    this.snack.open(
      esito.dati.stage === 'to_site_manager'
        ? 'Inviato al capocantiere'
        : parte.gira
          ? 'Girato alle squadre'
          : prima
            ? 'Compito salvato'
            : 'Compito assegnato',
      undefined,
      { duration: 2500 },
    );
    // Dal server tornano nomi, esiti e giri aggiornati.
    void this.carica(siteId, this.giorno());
  }

  private async salva(id: string, dati: DatiCompito, prima?: Compito): Promise<void> {
    const c = await this.service.salva(id, dati, prima);
    this.compiti.update((l) => [...l.filter((x) => x.id !== id), c]);
  }

  private async carica(siteId: string, giorno: string): Promise<void> {
    this.caricamento.set(this.compiti().length === 0);
    try {
      const { compiti, offline } = await this.service.lista(siteId, giorno);
      if (this.siteId() === siteId && this.giorno() === giorno) {
        this.compiti.set(compiti);
        this.offline.set(offline);
      }
    } finally {
      this.caricamento.set(false);
    }
  }
}
