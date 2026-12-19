import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { ActivatedRoute, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { CantiereCorrenteService } from '../../core/cantiere-corrente/cantiere-corrente.service';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { AvvisiService } from '../../shared/avvisi';
import { openConfirm } from '../../shared/dialogo-conferma';
import { MaterialiService } from '../materiali/materiali.service';
import {
  DatiDialogoDettaglio,
  DettaglioRichiestaDialog,
  EsitoDialogoDettaglio,
} from './dettaglio-richiesta.dialog';
import { FornitoriService } from './fornitori.service';
import {
  AziendaProposta,
  EventoRichiesta,
  RichiestaOfferta,
  aperta,
  contatori,
  inRitardo,
  ordina,
  ultimoMessaggio,
} from './offerte.model';
import { RichiesteOffertaService } from './offerte.service';
import { PassiRichiestaComponent } from './passi-richiesta.component';
import {
  DatiDialogoRichiesta,
  EsitoDialogoRichiesta,
  MaterialeScelta,
  RichiestaDialog,
} from './richiesta.dialog';

type Filtro = 'aperte' | 'nuove' | 'lavorazione' | 'ricevere' | 'ritardo' | 'chiuse';

/**
 * Richieste di offerta (voce 1.18b): il capocantiere chiede all'ufficio quello che gli serve e segue a che punto è;
 * l'ufficio approvvigionamenti le lavora fino all'ordine. In alto i numeri, che sono anche i filtri; sotto le schede,
 * prima quelle in ritardo, poi le urgenti, poi la data più vicina.
 */
@Component({
  selector: 'app-richieste-offerta',
  imports: [MatButtonModule, MatButtonToggleModule, MatIconModule, PassiRichiestaComponent],
  template: `
    <div class="page largo">
      <div class="page-header">
        <h1>Richieste di offerta</h1>
        <span class="spacer"></span>
        @if (ruolo().chiede) {
          <button
            mat-flat-button
            type="button"
            [disabled]="!corrente.id()"
            (click)="nuova(null)"
            data-testid="richiesta-nuova"
          >
            <mat-icon>add</mat-icon>Nuova richiesta
          </button>
        }
      </div>

      @if (offline()) {
        <p class="avviso" role="status">
          <mat-icon aria-hidden="true">cloud_off</mat-icon>Server non raggiungibile: vedi le
          richieste salvate sul dispositivo. Quelle nuove e i messaggi partono quando torna la rete.
        </p>
      }

      <div class="barra">
        <div class="filtri" role="group" aria-label="Mostra">
          @for (f of filtri(); track f.chiave) {
            <button
              type="button"
              class="filtro"
              [class.attivo]="filtro() === f.chiave"
              [class.allarme]="f.chiave === 'ritardo' && (f.numero ?? 0) > 0"
              [attr.aria-pressed]="filtro() === f.chiave"
              (click)="filtro.set(f.chiave)"
              [attr.data-testid]="'filtro-' + f.chiave"
            >
              @if (f.numero !== null) {
                <span class="numero">{{ f.numero }}</span>
              }
              <span>{{ f.etichetta }}</span>
            </button>
          }
        </div>
        @if (corrente.cantieri().length > 1) {
          <mat-button-toggle-group
            [value]="tutti() ? 'tutti' : 'questo'"
            (change)="tutti.set($event.value === 'tutti')"
            aria-label="Cantieri"
            hideSingleSelectionIndicator
          >
            <mat-button-toggle value="questo">{{
              corrente.cantiere()?.name ?? 'Questo cantiere'
            }}</mat-button-toggle>
            <mat-button-toggle value="tutti">Tutti i cantieri</mat-button-toggle>
          </mat-button-toggle-group>
        }
      </div>

      @if (!caricamento() && mostrate().length === 0) {
        <section class="vuoto">
          <mat-icon aria-hidden="true">request_quote</mat-icon>
          @if (richiesteDelCantiere().length === 0) {
            <h2>Nessuna richiesta di offerta</h2>
            <p>
              @if (ruolo().chiede) {
                Quando ti serve un materiale, un noleggio o una lavorazione, chiedilo all'ufficio da
                qui: vedrai a che punto è, dalle offerte fino all'arrivo in cantiere.
              } @else {
                Qui arrivano le richieste dei capocantiere: le prendi in carico, chiedi i prezzi
                alle aziende e ordini la più conveniente.
              }
            </p>
            @if (ruolo().chiede && corrente.id()) {
              <button mat-flat-button type="button" (click)="nuova(null)">
                <mat-icon>add</mat-icon>Chiedi un'offerta
              </button>
            }
          } @else {
            <h2>Niente da mostrare con questo filtro</h2>
            <button mat-button type="button" (click)="filtro.set('aperte')">
              Mostra le aperte
            </button>
          }
        </section>
      } @else {
        <ul class="schede">
          @for (r of mostrate(); track r.id) {
            @let ultimo = ultimoDi(r.id);
            <li>
              <button
                type="button"
                class="scheda"
                [class.ritardo]="ritardo(r)"
                [class.chiusa]="!aperta(r)"
                (click)="apri(r)"
                [attr.data-testid]="'richiesta-' + r.code"
              >
                <span class="riga-alta">
                  <span class="codice">{{ r.code }}</span>
                  @if (ritardo(r)) {
                    <span class="segno ritardo-segno"
                      ><mat-icon aria-hidden="true">schedule</mat-icon>In ritardo</span
                    >
                  }
                  @if (r.urgency === 'urgent' && aperta(r)) {
                    <span class="segno urgente"
                      ><mat-icon aria-hidden="true">priority_high</mat-icon>Urgente</span
                    >
                  }
                  <span class="spacer"></span>
                  @if (r.neededBy) {
                    <span class="entro">Serve entro {{ giorno(r.neededBy) }}</span>
                  }
                </span>
                <span class="descrizione">{{ r.description }}</span>
                <span class="sotto">
                  @if (tutti()) {
                    {{ nomeCantiere(r.siteId) }} ·
                  }
                  {{ righe(r) }}
                  @if (r.chosenSupplier && (r.status === 'ordered' || r.status === 'arrived')) {
                    · da {{ r.chosenSupplier }}
                    @if (r.status === 'ordered' && r.expectedDelivery) {
                      , consegna {{ giorno(r.expectedDelivery) }}
                    }
                  } @else if (r.offers.length > 0) {
                    · {{ r.offers.length === 1 ? '1 offerta' : r.offers.length + ' offerte' }}
                  }
                </span>
                <app-passi-richiesta [richiesta]="r" [compatto]="true" />
                @if (ultimo) {
                  <span class="ultimo">
                    <mat-icon aria-hidden="true">chat_bubble_outline</mat-icon>
                    <strong>{{ ultimo.authorName || 'Utente' }}:</strong> {{ ultimo.text }}
                  </span>
                }
              </button>
            </li>
          }
        </ul>
      }
    </div>
  `,
  styles: `
    .page-header {
      flex-wrap: wrap;
      gap: 8px;
    }
    .spacer {
      flex: 1;
    }
    .avviso {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 12px 16px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface-container-high);
    }
    .barra {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 16px;
    }
    .filtri {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .filtro {
      display: inline-flex;
      align-items: baseline;
      gap: 8px;
      min-height: 48px;
      padding: 6px 16px;
      border-radius: var(--mat-sys-corner-medium);
      border: 1px solid var(--mat-sys-outline-variant);
      background: var(--mat-sys-surface);
      color: var(--mat-sys-on-surface);
      font: var(--mat-sys-label-large);
      cursor: pointer;
    }
    .filtro .numero {
      font: var(--mat-sys-title-large);
      font-variant-numeric: tabular-nums;
    }
    .filtro.attivo {
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
      border-color: var(--mat-sys-secondary-container);
    }
    .filtro.allarme .numero {
      color: var(--mat-sys-error);
    }
    .filtro.allarme.attivo .numero {
      color: inherit;
    }
    .filtro:focus-visible,
    .scheda:focus-visible {
      outline: 3px solid var(--mat-sys-primary);
      outline-offset: 2px;
    }
    .schede {
      list-style: none;
      padding: 0;
      margin: 0;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .scheda {
      display: flex;
      flex-direction: column;
      gap: 6px;
      width: 100%;
      padding: 14px 16px 14px 20px;
      text-align: left;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface);
      color: var(--mat-sys-on-surface);
      font: var(--mat-sys-body-medium);
      cursor: pointer;
      position: relative;
      overflow: hidden;
    }
    .scheda:hover {
      background: var(--mat-sys-surface-container-low);
    }
    /* La riga gialla delle richieste in ritardo: un riempimento, mai il colore del testo. */
    .scheda.ritardo {
      background: color-mix(in srgb, var(--mat-sys-tertiary-container) 45%, var(--mat-sys-surface));
      border-color: var(--mat-sys-tertiary);
    }
    .scheda.ritardo::before {
      content: '';
      position: absolute;
      inset: 0 auto 0 0;
      width: 6px;
      background: var(--mat-sys-tertiary);
    }
    .scheda.chiusa {
      color: var(--mat-sys-on-surface-variant);
    }
    .riga-alta {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
    }
    .codice {
      font: var(--mat-sys-label-large);
      letter-spacing: 0.04em;
      font-variant-numeric: tabular-nums;
      color: var(--mat-sys-on-surface-variant);
    }
    .segno {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      padding: 0 8px;
      border-radius: var(--mat-sys-corner-full);
      font: var(--mat-sys-label-medium);
    }
    .segno mat-icon {
      font-size: 16px;
      width: 16px;
      height: 16px;
    }
    .urgente,
    .ritardo-segno {
      background: var(--mat-sys-tertiary);
      color: var(--mat-sys-on-tertiary);
    }
    .entro {
      font: var(--mat-sys-label-large);
      font-variant-numeric: tabular-nums;
    }
    .descrizione {
      font: var(--mat-sys-title-medium);
      overflow-wrap: anywhere;
    }
    .sotto,
    .ultimo {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .ultimo {
      display: flex;
      align-items: center;
      gap: 6px;
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
    }
    .ultimo mat-icon {
      font-size: 16px;
      width: 16px;
      height: 16px;
      flex: none;
    }
    .vuoto {
      max-width: 52ch;
      margin: 48px auto;
      text-align: center;
      color: var(--mat-sys-on-surface-variant);
    }
    .vuoto mat-icon {
      font-size: 48px;
      width: 48px;
      height: 48px;
    }
    .vuoto h2 {
      font: var(--mat-sys-title-large);
      color: var(--mat-sys-on-surface);
    }
  `,
})
export class RichiesteOffertaPage implements OnInit {
  private readonly service = inject(RichiesteOffertaService);
  private readonly materialiService = inject(MaterialiService);
  private readonly fornitori = inject(FornitoriService);
  private readonly profilo = inject(ProfiloService);
  private readonly dialog = inject(MatDialog);
  private readonly avvisi = inject(AvvisiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected readonly corrente = inject(CantiereCorrenteService);

  protected readonly aperta = aperta;
  protected readonly ruolo = this.service.ruolo;
  protected readonly richieste = signal<RichiestaOfferta[]>([]);
  private readonly eventi = signal<EventoRichiesta[]>([]);
  private readonly aziende = signal<AziendaProposta[]>([]);
  protected readonly offline = signal(false);
  protected readonly caricamento = signal(true);
  protected readonly filtro = signal<Filtro>('aperte');
  protected readonly tutti = signal(false);
  private readonly oggi = new Date().toLocaleDateString('sv-SE');

  protected readonly richiesteDelCantiere = computed(() =>
    this.tutti()
      ? this.richieste()
      : this.richieste().filter((r) => r.siteId === this.corrente.id()),
  );

  protected readonly filtri = computed(() => {
    const lista = this.richiesteDelCantiere();
    const n = contatori(lista, this.oggi);
    const gestisce = this.ruolo().gestisce;
    return [
      { chiave: 'aperte' as Filtro, etichetta: 'Aperte', numero: lista.filter(aperta).length },
      {
        chiave: 'nuove' as Filtro,
        etichetta: gestisce ? 'Da prendere in carico' : "In attesa dell'ufficio",
        numero: n.nuove,
      },
      { chiave: 'lavorazione' as Filtro, etichetta: 'In lavorazione', numero: n.inLavorazione },
      { chiave: 'ricevere' as Filtro, etichetta: 'Ordinate da ricevere', numero: n.daRicevere },
      { chiave: 'ritardo' as Filtro, etichetta: 'In ritardo', numero: n.inRitardo },
      { chiave: 'chiuse' as Filtro, etichetta: 'Chiuse', numero: null },
    ];
  });

  protected readonly mostrate = computed(() => {
    const prova: Record<Filtro, (r: RichiestaOfferta) => boolean> = {
      aperte: aperta,
      nuove: (r) => r.status === 'sent',
      lavorazione: (r) => ['taken', 'requested', 'received'].includes(r.status),
      ricevere: (r) => r.status === 'ordered',
      ritardo: (r) => inRitardo(r, this.oggi),
      chiuse: (r) => !aperta(r),
    };
    return ordina(this.richiesteDelCantiere().filter(prova[this.filtro()]), this.oggi);
  });

  private readonly nomiCantieri = computed(
    () => new Map(this.corrente.cantieri().map((c) => [c.id, c.name])),
  );

  async ngOnInit(): Promise<void> {
    await this.corrente.carica();
    // L'ufficio parte da tutti i cantieri, il capocantiere dal suo (ADR 0064).
    this.tutti.set(this.ruolo().gestisce);
    await this.carica();
    const fornitore = this.route.snapshot.queryParamMap.get('fornitore');
    if (fornitore && this.ruolo().chiede) {
      void this.router.navigate([], { queryParams: {}, replaceUrl: true });
      await this.nuova(null, fornitore);
    }
  }

  private async carica(): Promise<void> {
    const r = await this.service.load();
    this.richieste.set(r.richieste);
    this.eventi.set(r.eventi);
    this.offline.set(r.offline);
    this.caricamento.set(false);
  }

  private async caricaAziende(): Promise<void> {
    if (this.aziende().length || !this.profilo.permissions().has('fornitori-indagine:view')) return;
    const r = await this.fornitori.load().catch(() => ({ aziende: [] }));
    this.aziende.set(
      r.aziende
        .filter((a) => a.active)
        .map((a) => ({
          name: a.name,
          id: a.id,
          category: a.category,
          keywords: a.keywords,
          usedFor: a.usedFor,
        })),
    );
  }

  protected ritardo(r: RichiestaOfferta): boolean {
    return inRitardo(r, this.oggi);
  }

  protected ultimoDi(id: string): EventoRichiesta | null {
    return ultimoMessaggio(this.eventi(), id);
  }

  protected nomeCantiere(id: string): string {
    return this.nomiCantieri().get(id) ?? 'Cantiere';
  }

  protected giorno(iso: string): string {
    return new Date(`${iso}T00:00:00`).toLocaleDateString('it-IT', {
      day: 'numeric',
      month: 'short',
    });
  }

  protected righe(r: RichiestaOfferta): string {
    if (r.lines.length === 1) {
      const l = r.lines[0];
      return [
        l.description,
        l.quantity == null ? '' : `${l.quantity.toLocaleString('it-IT')} ${l.unit ?? ''}`,
      ]
        .filter(Boolean)
        .join(', ')
        .trim();
    }
    return `${r.lines.length} righe`;
  }

  private io(): { id: string; nome: string | null } {
    const me = this.profilo.me();
    return { id: me?.userId ?? '', nome: me?.name ?? null };
  }

  /** Nuova richiesta (o correzione di una esistente) sul cantiere corrente. */
  protected async nuova(
    r: RichiestaOfferta | null,
    fornitore: string | null = null,
  ): Promise<void> {
    const siteId = r?.siteId ?? this.corrente.id();
    if (!siteId) return;
    await this.caricaAziende();
    const materiali: MaterialeScelta[] = await this.materialiService
      .load(siteId)
      .then((m) =>
        m.materiali.filter((x) => x.active).map((x) => ({ id: x.id, name: x.name, unit: x.unit })),
      )
      .catch(() => []);
    const esito = await firstValueFrom(
      this.dialog
        .open<RichiestaDialog, DatiDialogoRichiesta, EsitoDialogoRichiesta>(RichiestaDialog, {
          data: {
            richiesta: r,
            siteId,
            nomeCantiere: this.nomeCantiere(siteId),
            materiali,
            aziende: this.aziende().map((a) => a.name),
            fornitore,
          },
          width: '760px',
          maxWidth: '96vw',
          autoFocus: 'first-tabbable',
        })
        .afterClosed(),
    );
    if (!esito) return;
    await this.service.save(esito.id, esito.dati, r, this.io());
    this.avvisi.avvisa(
      r ? 'Richiesta aggiornata' : `Richiesta ${esito.dati.code} inviata all'ufficio`,
    );
    await this.carica();
  }

  protected async apri(r: RichiestaOfferta): Promise<void> {
    await this.caricaAziende();
    const esito = await firstValueFrom(
      this.dialog
        .open<DettaglioRichiestaDialog, DatiDialogoDettaglio, EsitoDialogoDettaglio>(
          DettaglioRichiestaDialog,
          {
            data: {
              richiesta: r,
              eventi: this.eventi(),
              nomeCantiere: this.nomeCantiere(r.siteId),
              ruolo: this.ruolo(),
              io: this.io(),
              aziende: this.aziende(),
              oggi: this.oggi,
            },
            width: '880px',
            maxWidth: '96vw',
            autoFocus: false,
          },
        )
        .afterClosed(),
    );
    await this.carica();
    const aggiornata = this.richieste().find((x) => x.id === r.id) ?? r;
    if (esito === 'modifica') {
      await this.nuova(aggiornata);
    } else if (esito === 'elimina') {
      const ok = await openConfirm(this.dialog, {
        title: `Eliminare la richiesta ${r.code}?`,
        message:
          'Sparisce per tutti, con offerte e messaggi. Se il cantiere non la vuole più, è meglio che la annulli lui.',
        confirm: 'Elimina',
      });
      if (!ok) return;
      await this.service.remove(aggiornata);
      this.avvisi.avvisa('Richiesta eliminata');
      await this.carica();
    }
  }
}
