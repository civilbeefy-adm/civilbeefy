import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatMenuModule } from '@angular/material/menu';
import { MatTooltipModule } from '@angular/material/tooltip';
import { RouterLink } from '@angular/router';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { AvvisiService } from '../../shared/avvisi';
import { AziendaDialog, DatiDialogoAzienda } from './azienda.dialog';
import { esportaExcel } from './fornitori.esporta';
import {
  Azienda,
  CATEGORIE,
  CategoriaAzienda,
  DatiAzienda,
  MODULI,
  cerca,
  conteggi,
  etichettaCategoria,
  linkSito,
  perIniziale,
} from './fornitori.regole';
import { FornitoriService } from './fornitori.service';

/**
 * Indagine di mercato (voce 1.18a, docs/moduli/fornitori.md): la rubrica di tutte le aziende con cui l'impresa lavora,
 * comprese quelle già scritte negli altri moduli («Scheda da completare»). Si cerca per parole chiave e si filtra per
 * categoria; l'elenco è raggruppato per iniziale, come una rubrica.
 */
@Component({
  selector: 'app-indagine-mercato',
  imports: [
    FormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatMenuModule,
    MatTooltipModule,
    RouterLink,
  ],
  template: `
    <div class="page">
      <div class="page-header">
        <div class="titolo">
          <h1>Indagine di mercato</h1>
          @if (!caricamento()) {
            <p class="sotto">
              {{ aziende().length }} {{ aziende().length === 1 ? 'azienda' : 'aziende' }}
              @if (daCompletare() > 0) {
                , di cui {{ daCompletare() }} con la scheda da completare
              }
            </p>
          }
        </div>
        <span class="spacer"></span>
        <button
          mat-stroked-button
          type="button"
          (click)="esporta()"
          [disabled]="filtrate().length === 0"
        >
          <mat-icon>download</mat-icon>Esporta in Excel
        </button>
        @if (modifica()) {
          <button mat-flat-button type="button" (click)="apri(null)" data-testid="azienda-nuova">
            <mat-icon>add_business</mat-icon>Aggiungi azienda
          </button>
        }
      </div>

      <mat-form-field class="cerca" subscriptSizing="dynamic" appearance="outline">
        <mat-label>Cerca un'azienda</mat-label>
        <mat-icon matIconPrefix>search</mat-icon>
        <input
          matInput
          [ngModel]="q()"
          (ngModelChange)="q.set($event)"
          placeholder="Nome, cosa fa, città o materiale: «tubi bari», «noleggio gru»"
        />
        @if (q()) {
          <button matIconSuffix mat-icon-button aria-label="Svuota la ricerca" (click)="q.set('')">
            <mat-icon>close</mat-icon>
          </button>
        }
      </mat-form-field>

      @if (offline()) {
        <p class="avviso" role="status">
          <mat-icon aria-hidden="true">cloud_off</mat-icon>Server non raggiungibile: vedi l'elenco
          salvato sul dispositivo.
        </p>
      }

      <div class="corpo">
        <nav class="categorie" aria-label="Categorie">
          <button
            type="button"
            class="categoria"
            [class.scelta]="categoria() === null && !soloDaCompletare()"
            [attr.aria-pressed]="categoria() === null && !soloDaCompletare()"
            (click)="scegli(null)"
          >
            <mat-icon aria-hidden="true">apps</mat-icon>
            <span class="nome-categoria">Tutte</span>
            <span class="conta">{{ cercate().length }}</span>
          </button>
          @for (c of categorie; track c.valore) {
            <button
              type="button"
              class="categoria"
              [class.scelta]="categoria() === c.valore"
              [attr.aria-pressed]="categoria() === c.valore"
              [disabled]="!conteggio().get(c.valore) && categoria() !== c.valore"
              (click)="scegli(c.valore)"
            >
              <mat-icon aria-hidden="true">{{ c.icona }}</mat-icon>
              <span class="nome-categoria">{{ c.etichetta }}</span>
              <span class="conta">{{ conteggio().get(c.valore) ?? 0 }}</span>
            </button>
          }
          @if (daCompletare() > 0) {
            <button
              type="button"
              class="categoria da-completare-filtro"
              [class.scelta]="soloDaCompletare()"
              [attr.aria-pressed]="soloDaCompletare()"
              (click)="soloDaCompletare.set(!soloDaCompletare())"
            >
              <mat-icon aria-hidden="true">edit_note</mat-icon>
              <span class="nome-categoria">Da completare</span>
              <span class="conta">{{ daCompletareCercate() }}</span>
            </button>
          }
        </nav>

        <section class="elenco" aria-live="polite">
          @if (caricamento()) {
            <div class="scheletro" aria-busy="true" aria-label="Caricamento delle aziende"></div>
          } @else if (filtrate().length === 0) {
            <div class="vuoto">
              <mat-icon aria-hidden="true">{{
                aziende().length ? 'search_off' : 'storefront'
              }}</mat-icon>
              @if (aziende().length === 0) {
                <h2>Ancora nessuna azienda</h2>
                <p>
                  Le aziende scritte in Materiali, DDT, Attrezzature, Gasolio, Maestranze e nei SAL
                  compaiono qui da sole. Le altre aggiungile a mano.
                </p>
                @if (modifica()) {
                  <button mat-flat-button type="button" (click)="apri(null)">
                    <mat-icon>add_business</mat-icon>Aggiungi azienda
                  </button>
                }
              } @else {
                <h2>Nessuna azienda trovata</h2>
                <p>Prova con meno parole o togli il filtro della categoria.</p>
                <button mat-stroked-button type="button" (click)="azzera()">Mostra tutte</button>
              }
            </div>
          } @else {
            @for (g of gruppi(); track g.lettera) {
              <h2 class="lettera" [attr.id]="'lettera-' + g.lettera">{{ g.lettera }}</h2>
              <ul class="righe" [attr.aria-labelledby]="'lettera-' + g.lettera">
                @for (a of g.aziende; track a.id ?? a.key) {
                  <li class="azienda" [class.spenta]="!a.active">
                    <div class="intestazione-azienda">
                      <button type="button" class="nome" (click)="apri(a)">{{ a.name }}</button>
                      @if (a.toComplete) {
                        <span class="badge da-completare">Scheda da completare</span>
                      } @else if (!a.active) {
                        <span class="badge spento">Non ci lavoriamo più</span>
                      }
                      @if (a.vatValid === false) {
                        <mat-icon
                          class="attenzione"
                          matTooltip="La cifra di controllo della partita IVA non torna"
                          aria-label="Partita IVA da verificare"
                          >error_outline</mat-icon
                        >
                      }
                    </div>
                    <p class="dati">
                      <span>{{ etichetta(a.category) }}</span>
                      @if (a.city) {
                        <span class="sep" aria-hidden="true"></span><span>{{ a.city }}</span>
                      }
                      @if (a.contactName) {
                        <span class="sep" aria-hidden="true"></span><span>{{ a.contactName }}</span>
                      }
                    </p>
                    @if (a.rating != null) {
                      <span
                        class="stelle"
                        role="img"
                        [attr.aria-label]="'Valutazione ' + a.rating + ' su 5'"
                      >
                        @for (n of [1, 2, 3, 4, 5]; track n) {
                          <mat-icon [class.piena]="a.rating >= n">{{
                            a.rating >= n ? 'star' : 'star_outline'
                          }}</mat-icon>
                        }
                      </span>
                    }
                    @if (a.keywords) {
                      <p class="attivita">{{ a.keywords }}</p>
                    }
                    @if (a.usedFor.length) {
                      <p class="usata">
                        <span class="voce">Già usata per</span> {{ a.usedFor.join(', ') }}
                      </p>
                    }
                    @if (a.foundIn.length) {
                      <p class="trovata">
                        <span class="voce">Trovata in</span>
                        @for (m of a.foundIn; track m) {
                          <span class="modulo">{{ modulo(m) }}</span>
                        }
                      </p>
                    }
                    <div class="azioni">
                      @if (a.phone) {
                        <a
                          mat-icon-button
                          [href]="'tel:' + a.phone"
                          [attr.aria-label]="'Chiama ' + a.name"
                          [matTooltip]="a.phone"
                          ><mat-icon>call</mat-icon></a
                        >
                      }
                      @if (a.email) {
                        <a
                          mat-icon-button
                          [href]="'mailto:' + a.email"
                          [attr.aria-label]="'Scrivi a ' + a.name"
                          [matTooltip]="a.email"
                          ><mat-icon>mail</mat-icon></a
                        >
                      }
                      @if (sito(a.website); as url) {
                        <a
                          mat-icon-button
                          [href]="url"
                          target="_blank"
                          rel="noopener noreferrer"
                          [attr.aria-label]="'Sito di ' + a.name"
                          ><mat-icon>language</mat-icon></a
                        >
                      }
                      @if (modifica() && a.toComplete) {
                        <button mat-stroked-button type="button" (click)="apri(a)">
                          Completa la scheda
                        </button>
                      } @else {
                        <button mat-button type="button" (click)="apri(a)">Apri</button>
                      }
                      @if (chiedeOfferte()) {
                        <a
                          mat-button
                          routerLink="/fornitori/offerte"
                          [queryParams]="{ fornitore: a.name }"
                          [attr.aria-label]="'Chiedi un’offerta a ' + a.name"
                          ><mat-icon>request_quote</mat-icon>Chiedi un'offerta</a
                        >
                      }
                      @if (modifica() && a.id) {
                        <button
                          mat-icon-button
                          type="button"
                          [matMenuTriggerFor]="altro"
                          [attr.aria-label]="'Altre azioni per ' + a.name"
                        >
                          <mat-icon>more_vert</mat-icon>
                        </button>
                        <mat-menu #altro="matMenu">
                          <button mat-menu-item type="button" (click)="togli(a)">
                            <mat-icon>playlist_remove</mat-icon>Togli dall'elenco
                          </button>
                        </mat-menu>
                      }
                    </div>
                  </li>
                }
              </ul>
            }
          }
        </section>
      </div>
    </div>
  `,
  styles: `
    .spacer {
      flex: 1;
    }
    .page-header {
      flex-wrap: wrap;
      gap: 8px;
      align-items: flex-end;
    }
    .titolo h1 {
      margin: 0;
    }
    .sotto {
      margin: 2px 0 0;
      font: var(--mat-sys-body-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .cerca {
      width: 100%;
      max-width: 720px;
      margin: 8px 0 16px;
    }
    .avviso {
      display: flex;
      align-items: center;
      gap: 12px;
      max-width: 720px;
      padding: 12px 16px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface-container-high);
    }
    .corpo {
      display: grid;
      grid-template-columns: 232px minmax(0, 1fr);
      gap: 32px;
      align-items: start;
      max-width: 1180px;
    }
    .categorie {
      position: sticky;
      top: 16px;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .categoria {
      display: grid;
      grid-template-columns: 24px 1fr auto;
      align-items: center;
      gap: 12px;
      min-height: 44px;
      padding: 0 12px 0 16px;
      border: 0;
      border-radius: var(--mat-sys-corner-full);
      background: transparent;
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-label-large);
      text-align: left;
      cursor: pointer;
    }
    .categoria:hover:not(:disabled) {
      background: var(--mat-sys-surface-container-high);
    }
    .categoria:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 2px;
    }
    .categoria:disabled {
      opacity: 0.45;
      cursor: default;
    }
    .categoria.scelta {
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .conta {
      font-variant-numeric: tabular-nums;
    }
    .da-completare-filtro {
      margin-top: 12px;
    }
    .lettera {
      position: sticky;
      top: 0;
      z-index: 1;
      margin: 0;
      padding: 12px 0 6px;
      background: var(--mat-sys-surface);
      color: var(--mat-sys-primary);
      font: var(--mat-sys-title-large);
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .righe {
      list-style: none;
      margin: 0 0 16px;
      padding: 0;
    }
    .azienda {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      column-gap: 16px;
      padding: 14px 0;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .azienda > :not(.azioni) {
      grid-column: 1;
    }
    .azienda.spenta .nome,
    .azienda.spenta .dati {
      color: var(--mat-sys-on-surface-variant);
    }
    .intestazione-azienda {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px 10px;
    }
    .nome {
      padding: 0;
      border: 0;
      background: none;
      color: var(--mat-sys-on-surface);
      font: var(--mat-sys-title-medium);
      text-align: left;
      cursor: pointer;
    }
    .nome:hover {
      text-decoration: underline;
    }
    .nome:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 2px;
    }
    .badge {
      padding: 2px 10px;
      border-radius: var(--mat-sys-corner-full);
      font: var(--mat-sys-label-medium);
    }
    .badge.da-completare {
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
    }
    .badge.spento {
      background: var(--mat-sys-surface-container-highest);
      color: var(--mat-sys-on-surface-variant);
    }
    .attenzione {
      color: var(--mat-sys-error);
      font-size: 20px;
      width: 20px;
      height: 20px;
    }
    .dati,
    .attivita,
    .usata,
    .trovata {
      margin: 4px 0 0;
      font: var(--mat-sys-body-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .dati {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0 8px;
    }
    .sep {
      width: 4px;
      height: 4px;
      border-radius: 50%;
      background: var(--mat-sys-outline);
    }
    .attivita {
      color: var(--mat-sys-on-surface);
    }
    .voce {
      font: var(--mat-sys-label-medium);
      color: var(--mat-sys-on-surface);
      margin-right: 4px;
    }
    .trovata {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
    }
    .modulo {
      padding: 1px 8px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-small);
      font: var(--mat-sys-label-small);
    }
    .stelle {
      display: inline-flex;
      margin-top: 4px;
    }
    .stelle mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
      color: var(--mat-sys-outline);
    }
    .stelle mat-icon.piena {
      color: var(--mat-sys-primary);
    }
    .azioni {
      grid-column: 2;
      grid-row: 1 / span 6;
      display: flex;
      align-items: center;
      align-self: start;
      gap: 2px;
    }
    .scheletro {
      height: 360px;
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface-container);
    }
    .vuoto {
      padding: 48px 16px;
      text-align: center;
      color: var(--mat-sys-on-surface-variant);
    }
    .vuoto mat-icon {
      font-size: 48px;
      width: 48px;
      height: 48px;
    }
    .vuoto p {
      max-width: 52ch;
      margin: 0 auto 16px;
    }
    @media (max-width: 900px) {
      .corpo {
        grid-template-columns: minmax(0, 1fr);
        gap: 8px;
      }
      .categorie {
        position: static;
        flex-direction: row;
        overflow-x: auto;
        padding-bottom: 4px;
      }
      .categoria {
        flex: none;
        grid-template-columns: 20px auto auto;
        gap: 6px;
        border: 1px solid var(--mat-sys-outline-variant);
      }
      .da-completare-filtro {
        margin-top: 0;
      }
    }
    @media (max-width: 600px) {
      .azienda {
        grid-template-columns: minmax(0, 1fr);
      }
      .azioni {
        grid-column: 1;
        grid-row: auto;
        margin-top: 4px;
        flex-wrap: wrap;
      }
    }
  `,
})
export class IndagineMercatoPage implements OnInit {
  private readonly service = inject(FornitoriService);
  private readonly profilo = inject(ProfiloService);
  private readonly dialog = inject(MatDialog);
  private readonly avvisi = inject(AvvisiService);

  protected readonly categorie = CATEGORIE;
  protected readonly aziende = signal<Azienda[]>([]);
  protected readonly q = signal('');
  protected readonly categoria = signal<CategoriaAzienda | null>(null);
  protected readonly soloDaCompletare = signal(false);
  protected readonly offline = signal(false);
  protected readonly caricamento = signal(true);

  protected readonly modifica = computed(() =>
    this.profilo.permissions().has('fornitori-indagine:edit'),
  );
  /** «Chiedi un'offerta» apre una richiesta con l'azienda suggerita (voce 1.18b): solo per chi chiede. */
  protected readonly chiedeOfferte = computed(() =>
    this.profilo.permissions().has('fornitori-offerte:edit'),
  );
  /** Aziende che rispondono alla ricerca: i conteggi delle categorie si fanno su queste. */
  protected readonly cercate = computed(() => cerca(this.aziende(), this.q()));
  protected readonly conteggio = computed(() => conteggi(this.cercate()));
  protected readonly daCompletare = computed(
    () => this.aziende().filter((a) => a.toComplete).length,
  );
  protected readonly daCompletareCercate = computed(
    () => this.cercate().filter((a) => a.toComplete).length,
  );
  protected readonly filtrate = computed(() =>
    this.cercate().filter(
      (a) =>
        (!this.categoria() || a.category === this.categoria()) &&
        (!this.soloDaCompletare() || a.toComplete),
    ),
  );
  protected readonly gruppi = computed(() => perIniziale(this.filtrate()));

  async ngOnInit(): Promise<void> {
    await this.carica();
  }

  protected async carica(): Promise<void> {
    const r = await this.service.load();
    this.aziende.set(r.aziende);
    this.offline.set(r.offline);
    this.caricamento.set(false);
  }

  protected scegli(c: CategoriaAzienda | null): void {
    this.categoria.set(this.categoria() === c ? null : c);
    if (c === null) this.soloDaCompletare.set(false);
  }

  protected azzera(): void {
    this.q.set('');
    this.categoria.set(null);
    this.soloDaCompletare.set(false);
  }

  protected etichetta(c: string): string {
    return etichettaCategoria(c);
  }

  protected modulo(m: string): string {
    return MODULI[m] ?? m;
  }

  protected sito(s: string | null): string | null {
    return linkSito(s);
  }

  protected async apri(a: Azienda | null): Promise<void> {
    const data: DatiDialogoAzienda = {
      azienda: a,
      modifica: this.modifica(),
      aziende: this.aziende(),
    };
    const dati = await new Promise<DatiAzienda | undefined>((ok) =>
      this.dialog
        .open(AziendaDialog, { data, width: '640px', maxWidth: '95vw', autoFocus: 'dialog' })
        .afterClosed()
        .subscribe(ok),
    );
    if (!dati) return;
    if (a?.id) {
      await this.service.save(a, dati);
    } else {
      await this.service.create(dati, a?.toComplete ? a : null);
    }
    await this.carica();
  }

  protected async togli(a: Azienda): Promise<void> {
    // Niente conferma preventiva: si annulla dal messaggio (voce 4.2b).
    const rimozione = await this.service.remove(a);
    if (!rimozione) return;
    await this.carica();
    const resta = a.foundIn.length
      ? ': resta tra le aziende da completare perché compare in altri moduli'
      : '';
    const annullata = await this.avvisi.annullabile(
      `«${a.name}» tolta dall'elenco${resta}`,
      () => this.service.annullaRimozione(rimozione),
      `«${a.name}» rimessa nell'elenco`,
    );
    if (annullata) await this.carica();
  }

  protected async esporta(): Promise<void> {
    await esportaExcel(this.filtrate());
  }
}
