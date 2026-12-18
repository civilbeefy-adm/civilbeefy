import { Component, computed, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { Params, RouterLink } from '@angular/router';
import { ProfiloService } from '../../core/profilo/profilo.service';
import {
  APPROVA_ORE,
  DaGestireAttrezzatureService,
  GESTISCE_SEGNALAZIONI,
} from '../attrezzature/da-gestire.service';
import {
  OreDaVerificareService,
  PERMESSO_ORE_DA_VERIFICARE,
  PrimaDaVerificare,
} from '../maestranze/ore-da-verificare.service';
import { lettura } from './dati/lettura';
import { Oggi, Scadenza } from './dati/modelli';

/** Gravità di un elemento: decide l'ordine e il colore dell'icona; il testo la dice sempre anche a parole. */
export type Tono = 'critico' | 'attenzione' | 'info';

export interface ElementoDaFare {
  id: string;
  numero: number;
  testo: string;
  dettaglio: string;
  icona: string;
  tono: Tono;
  link: string;
  query?: Params;
}

/** Permessi delle pagine di arrivo: senza, l'elemento non compare (i numeri li filtra già il server). */
export const PERMESSI_CODA = {
  oreSubappalto: PERMESSO_ORE_DA_VERIFICARE,
  oreMezzi: APPROVA_ORE,
  paginaOreMezzi: 'attrezzature-ore:view',
  segnalazioni: GESTISCE_SEGNALAZIONI,
  scadenze: 'attrezzature-inventario:view',
  rapportini: 'rapportini-giorno:view',
  archivioRapportini: 'rapportini-archivio:view',
} as const;

export interface DatiCoda {
  permessi: ReadonlySet<string>;
  oreDaVerificare: number;
  primaDaVerificare: PrimaDaVerificare | null;
  oreMezziDaConfermare: number;
  segnalazioniNuove: number;
  scadenze: Scadenza[] | null;
  oggi: Oggi | null;
}

const NOMI_SCADENZA: Record<Scadenza['kind'], string> = {
  inspection: 'Revisione',
  insurance: 'Assicurazione',
  maintenance: 'Manutenzione',
  rental_end: 'Fine noleggio',
};

const ORDINE_TONO: Record<Tono, number> = { critico: 0, attenzione: 1, info: 2 };

const giornoCorto = (iso: string) =>
  new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'long' }).format(
    new Date(`${iso}T12:00:00`),
  );

/** Vero se l'utente ha almeno una delle code: senza nessuna, la sezione non si mostra affatto. */
export function haCoda(permessi: ReadonlySet<string>): boolean {
  return (
    permessi.has(PERMESSI_CODA.oreSubappalto) ||
    (permessi.has(PERMESSI_CODA.oreMezzi) && permessi.has(PERMESSI_CODA.paginaOreMezzi)) ||
    permessi.has(PERMESSI_CODA.segnalazioni) ||
    permessi.has(PERMESSI_CODA.scadenze) ||
    permessi.has(PERMESSI_CODA.rapportini)
  );
}

/**
 * La coda «Da fare adesso» (voce 4.8): ciò che aspetta l'utente, dal più grave, ognuno con il link alla pagina già
 * filtrata. Solo elementi con un numero e con il permesso della pagina di arrivo.
 */
export function codaDaFare(d: DatiCoda): ElementoDaFare[] {
  const p = d.permessi;
  const coda: ElementoDaFare[] = [];
  const plurale = (n: number, uno: string, molti: string) => (n === 1 ? uno : molti);

  if (p.has(PERMESSI_CODA.scadenze) && d.scadenze?.length) {
    const n = d.scadenze.length;
    const superate = d.scadenze.filter((s) => s.days < 0).length;
    const unica = n === 1 ? d.scadenze[0] : null;
    coda.push({
      id: 'scadenze',
      numero: n,
      testo: plurale(n, 'scadenza dei mezzi', 'scadenze dei mezzi'),
      dettaglio: unica
        ? `${NOMI_SCADENZA[unica.kind]} ${superate ? 'superata' : 'in arrivo'} · ${unica.equipmentName}`
        : superate === n
          ? 'Tutte già superate'
          : superate
            ? `${superate} già ${plurale(superate, 'superata', 'superate')}, ${n - superate} entro 30 giorni`
            : 'Entro 30 giorni',
      icona: superate ? 'event_busy' : 'event_upcoming',
      tono: superate ? 'critico' : 'attenzione',
      link: '/attrezzature/inventario',
      query: { filtro: 'scadenze' },
    });
  }
  if (p.has(PERMESSI_CODA.oreSubappalto) && d.oreDaVerificare > 0) {
    const n = d.oreDaVerificare;
    const prima = d.primaDaVerificare;
    coda.push({
      id: 'ore-subappalto',
      numero: n,
      testo: plurale(n, 'giornata di ore da verificare', 'giornate di ore da verificare'),
      dettaglio: prima
        ? `Subappalto e cottimo, ${plurale(n, 'del', 'dal')} ${giornoCorto(prima.giorno)}`
        : 'Subappalto e cottimo',
      icona: 'rate_review',
      tono: 'attenzione',
      link: '/maestranze/subappalto',
      query: prima
        ? { filtro: 'daVerificare', giorno: prima.giorno, cantiere: prima.cantiere }
        : { filtro: 'daVerificare' },
    });
  }
  if (
    p.has(PERMESSI_CODA.oreMezzi) &&
    p.has(PERMESSI_CODA.paginaOreMezzi) &&
    d.oreMezziDaConfermare > 0
  ) {
    const n = d.oreMezziDaConfermare;
    coda.push({
      id: 'ore-mezzi',
      numero: n,
      testo: plurale(
        n,
        'riga di ore dei mezzi da confermare',
        'righe di ore dei mezzi da confermare',
      ),
      dettaglio: 'Ore attrezzature',
      icona: 'more_time',
      tono: 'attenzione',
      link: '/attrezzature/ore',
    });
  }
  if (p.has(PERMESSI_CODA.segnalazioni) && d.segnalazioniNuove > 0) {
    const n = d.segnalazioniNuove;
    coda.push({
      id: 'segnalazioni',
      numero: n,
      testo: plurale(n, 'segnalazione aperta sui mezzi', 'segnalazioni aperte sui mezzi'),
      dettaglio: 'Da prendere in carico',
      icona: 'report_problem',
      tono: 'attenzione',
      link: '/attrezzature/segnalazioni',
    });
  }
  const rapportini = d.oggi?.reportsNotClosed ?? 0;
  if (p.has(PERMESSI_CODA.rapportini) && rapportini > 0) {
    const archivio = p.has(PERMESSI_CODA.archivioRapportini);
    coda.push({
      id: 'rapportini',
      numero: rapportini,
      testo: plurale(rapportini, 'rapportino da chiudere', 'rapportini da chiudere'),
      dettaglio: 'Dei giorni scorsi',
      icona: 'assignment_late',
      tono: 'info',
      link: archivio ? '/rapportini/archivio' : '/rapportini/giorno',
    });
  }
  return coda.sort((a, b) => ORDINE_TONO[a.tono] - ORDINE_TONO[b.tono]);
}

/**
 * «Da fare adesso» (voce 4.8): in testa alla dashboard, la coda delle cose che aspettano l'utente. Riusa i numeri
 * dei pallini del menu (ore da verificare, ore dei mezzi, segnalazioni) e due letture della dashboard (scadenze e
 * rapportini): ogni numero arriva da un endpoint che controlla già permessi e ambito dei cantieri.
 */
@Component({
  selector: 'app-da-fare-adesso',
  imports: [MatButtonModule, MatIconModule, RouterLink],
  template: `
    @if (visibile()) {
      <section class="coda" aria-labelledby="da-fare-titolo" data-testid="da-fare-adesso">
        <div class="titolo">
          <h2 id="da-fare-titolo">Da fare adesso</h2>
          <span class="sintesi" role="status">{{ sintesi() }}</span>
        </div>

        @if (caricamento()) {
          <ul class="elenco" aria-hidden="true">
            @for (x of [1, 2, 3]; track x) {
              <li class="scheletro"></li>
            }
          </ul>
        } @else if (elementi().length === 0) {
          <div class="vuoto" data-testid="da-fare-niente">
            <span class="segno" aria-hidden="true"><mat-icon>check</mat-icon></span>
            <div>
              <h3>Niente in sospeso</h3>
              <p>
                Nessuna ora da verificare, segnalazione da prendere in carico, scadenza dei mezzi o
                rapportino da chiudere. Le novità compariranno qui.
              </p>
            </div>
            @if (puoAprireRapportino()) {
              <a mat-stroked-button routerLink="/rapportini/giorno">
                <mat-icon>edit_note</mat-icon>Apri il rapportino di oggi
              </a>
            }
          </div>
        } @else {
          <ul class="elenco">
            @for (e of elementi(); track e.id) {
              <li>
                <a
                  class="azione"
                  [routerLink]="e.link"
                  [queryParams]="e.query"
                  [attr.data-tono]="e.tono"
                  [attr.data-testid]="'da-fare-' + e.id"
                >
                  <span class="icona" aria-hidden="true"
                    ><mat-icon>{{ e.icona }}</mat-icon></span
                  >
                  <span class="testi">
                    <span class="riga"
                      ><b>{{ e.numero }}</b> {{ e.testo }}</span
                    >
                    <span class="dettaglio">{{ e.dettaglio }}</span>
                  </span>
                  <mat-icon class="vai" aria-hidden="true">chevron_right</mat-icon>
                </a>
              </li>
            }
          </ul>
        }

        @if (incompleta()) {
          <p class="nota" role="alert">
            <mat-icon aria-hidden="true">sync_problem</mat-icon>
            Alcuni numeri non sono arrivati dal server.
            <button mat-button type="button" (click)="riprova()">Riprova</button>
          </p>
        } @else if (senzaRete()) {
          <p class="nota">
            <mat-icon aria-hidden="true">cloud_off</mat-icon>
            Senza rete: numeri dell'ultimo aggiornamento.
          </p>
        }
      </section>
    }
  `,
  styles: `
    .coda {
      margin: 0 0 28px;
    }
    .titolo {
      display: flex;
      align-items: baseline;
      flex-wrap: wrap;
      gap: 4px 12px;
      margin: 0 0 12px;
    }
    h2 {
      margin: 0;
      font: var(--mat-sys-title-large);
      font-stretch: 88%;
      font-weight: 650;
    }
    .sintesi {
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-medium);
    }
    .elenco {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr));
      gap: 12px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .azione {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr) auto;
      align-items: center;
      gap: 14px;
      height: 100%;
      box-sizing: border-box;
      min-height: 72px;
      padding: 14px 12px 14px 14px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface-container-lowest);
      color: var(--mat-sys-on-surface);
      text-decoration: none;
      touch-action: manipulation;
      transition:
        border-color 150ms ease-out,
        box-shadow 150ms ease-out,
        transform 150ms ease-out;
    }
    .azione:hover {
      border-color: var(--mat-sys-outline);
      box-shadow: var(--mat-sys-level1);
      transform: translateY(-1px);
    }
    .azione:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 2px;
    }
    .icona {
      display: grid;
      place-items: center;
      width: 40px;
      height: 40px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
    }
    [data-tono='critico'] .icona {
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
    [data-tono='attenzione'] .icona {
      background: var(--app-warning-container);
      color: var(--app-on-warning-container);
    }
    .testi {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }
    .riga {
      font: var(--mat-sys-body-large);
      text-wrap: pretty;
    }
    .riga b {
      font: var(--mat-sys-title-large);
      font-stretch: 88%;
      font-weight: 650;
      font-variant-numeric: tabular-nums;
    }
    .dettaglio {
      overflow-wrap: anywhere;
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-small);
    }
    .vai {
      color: var(--mat-sys-on-surface-variant);
    }
    .scheletro {
      height: 72px;
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface-container);
    }
    .vuoto {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 16px 20px;
      padding: 20px 24px;
      border: 1px dashed var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface-container-lowest);
    }
    .vuoto > div {
      flex: 1 1 320px;
    }
    .segno {
      display: grid;
      place-items: center;
      width: 48px;
      height: 48px;
      border-radius: var(--mat-sys-corner-large);
      background: var(--app-success-container);
      color: var(--app-on-success-container);
    }
    .vuoto h3 {
      margin: 0 0 4px;
      font: var(--mat-sys-title-medium);
    }
    .vuoto p {
      max-width: 65ch;
      margin: 0;
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-medium);
    }
    .nota {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
      margin: 8px 0 0;
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-small);
    }
    @media (prefers-reduced-motion: reduce) {
      .azione {
        transition: none;
      }
      .azione:hover {
        transform: none;
      }
    }
  `,
})
export class DaFareAdessoComponent {
  private readonly profilo = inject(ProfiloService);
  private readonly oreDaVerificare = inject(OreDaVerificareService);
  private readonly mezzi = inject(DaGestireAttrezzatureService);
  private readonly oggi = lettura<Oggi>('today');
  private readonly scadenze = lettura<Scadenza[]>('deadlines');

  private readonly permessi = this.profilo.permissions;
  protected readonly visibile = computed(() => haCoda(this.permessi()));
  protected readonly puoAprireRapportino = computed(() =>
    this.permessi().has(PERMESSI_CODA.rapportini),
  );

  protected readonly elementi = computed(() =>
    codaDaFare({
      permessi: this.permessi(),
      oreDaVerificare: this.oreDaVerificare.conteggio(),
      primaDaVerificare: this.oreDaVerificare.prima(),
      oreMezziDaConfermare: this.mezzi.oreDaConfermare(),
      segnalazioniNuove: this.mezzi.segnalazioniAperte(),
      scadenze: this.scadenze.dati(),
      oggi: this.oggi.dati(),
    }),
  );

  private readonly letture = computed(() => {
    const p = this.permessi();
    return [
      ...(p.has(PERMESSI_CODA.scadenze) ? [this.scadenze] : []),
      ...(p.has(PERMESSI_CODA.rapportini) ? [this.oggi] : []),
    ];
  });

  protected readonly caricamento = computed(
    () =>
      !this.oreDaVerificare.pronto() ||
      !this.mezzi.pronto() ||
      this.letture().some((l) => l.stato() === 'caricamento'),
  );
  protected readonly incompleta = computed(() =>
    this.letture().some((l) => l.stato() === 'errore' || l.stato() === 'vuoto-offline'),
  );
  protected readonly senzaRete = computed(() => this.letture().some((l) => l.offline()));

  protected readonly sintesi = computed(() => {
    if (this.caricamento()) {
      return 'Controllo cosa aspetta te…';
    }
    const n = this.elementi().length;
    return n === 0 ? 'Tutto in pari' : n === 1 ? '1 cosa aspetta te' : `${n} cose aspettano te`;
  });

  constructor() {
    // Idempotenti: la cornice li ha già avviati per i pallini del menu.
    this.oreDaVerificare.avvia();
    this.mezzi.avvia();
    void this.riprova();
  }

  protected async riprova(): Promise<void> {
    await this.profilo.load();
    await Promise.all(this.letture().map((l) => l.carica()));
  }
}
