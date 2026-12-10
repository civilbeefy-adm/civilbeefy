import {
  CdkDrag,
  CdkDragDrop,
  CdkDragPlaceholder,
  CdkDropList,
  CdkDropListGroup,
} from '@angular/cdk/drag-drop';
import {
  Component,
  ElementRef,
  afterRenderEffect,
  computed,
  input,
  linkedSignal,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatIconModule } from '@angular/material/icon';
import {
  Livelli,
  abbassa,
  alza,
  indiceLivello,
  livelliDa,
  livelliPredefiniti,
  nuovoLivello,
  parentela,
  separa,
  spostaInLivello,
  uguali,
} from './gerarchia';
import { MatriceRuoli } from './matrice-ruoli.component';
import { PermessoConcedibile, Ruolo } from './ruoli.service';

interface Collegamento {
  d: string;
  da: string;
  a: string;
}

export type Vista = 'organigramma' | 'confronto' | 'corsie';

const ORIGINE: Record<Ruolo['kind'], string> = {
  system: 'Di sistema',
  standard: 'Standard',
  custom: 'Personalizzato',
};

/**
 * Schema vivo della gerarchia dei ruoli: un livello per riga, dal più alto al più basso, con i collegamenti tra un
 * livello e il successivo. Si riordina trascinando un ruolo su un livello (si affianca ai pari) o tra due livelli
 * (ne nasce uno nuovo); gli stessi spostamenti sono disponibili con i pulsanti, per tastiera. Passando su un ruolo
 * (o scegliendolo) si illumina la sua catena: chi sta sopra, chi sta sotto e i pari livello. La gerarchia è
 * organizzativa: non cambia i permessi dei ruoli.
 */
@Component({
  selector: 'app-gerarchia-ruoli',
  imports: [
    CdkDropListGroup,
    CdkDropList,
    CdkDrag,
    CdkDragPlaceholder,
    MatButtonModule,
    MatButtonToggleModule,
    MatIconModule,
    MatriceRuoli,
  ],
  template: `
    <section class="cornice" aria-labelledby="gerarchia-titolo" data-testid="hierarchy">
      <header class="testa">
        <div>
          <h2 id="gerarchia-titolo">Gerarchia dei ruoli</h2>
          <p class="muted">
            Scegli come vederla. Trascina un ruolo su un livello per affiancarlo ai pari, o tra due
            livelli per crearne uno nuovo. La gerarchia non cambia i permessi.
          </p>
        </div>
        <span class="spacer"></span>
        <button
          mat-button
          type="button"
          (click)="ripristina()"
          [disabled]="occupato() || isPredefinita()"
          data-testid="hierarchy-reset"
        >
          <mat-icon>restart_alt</mat-icon>Gerarchia predefinita
        </button>
      </header>

      <mat-button-toggle-group
        class="viste"
        [value]="vista()"
        (change)="vista.set($event.value)"
        hideSingleSelectionIndicator
        aria-label="Vista della gerarchia"
        data-testid="hierarchy-views"
      >
        <mat-button-toggle value="organigramma" data-testid="view-organigramma"
          ><mat-icon>account_tree</mat-icon>Organigramma</mat-button-toggle
        >
        <mat-button-toggle value="confronto" data-testid="view-confronto"
          ><mat-icon>grid_view</mat-icon>Confronto permessi</mat-button-toggle
        >
        <mat-button-toggle value="corsie" data-testid="view-corsie"
          ><mat-icon>view_list</mat-icon>Corsie</mat-button-toggle
        >
      </mat-button-toggle-group>

      @if (livelli().length === 0) {
        <p class="vuota muted">Nessun ruolo da disporre: crea il primo ruolo qui sotto.</p>
      } @else {
        @switch (vista()) {
          @case ('organigramma') {
            <div class="schema" cdkDropListGroup #schema (mouseleave)="passaSu(null)">
              <svg class="collegamenti" aria-hidden="true">
                @for (c of collegamenti(); track c.da + c.a) {
                  <path [attr.d]="c.d" [class.acceso]="acceso(c)" />
                }
              </svg>

              @for (livello of livelli(); track $index; let i = $index) {
                <div
                  class="varco"
                  cdkDropList
                  [cdkDropListData]="'varco-' + i"
                  (cdkDropListDropped)="rilascia($event)"
                  [attr.data-testid]="'gap-' + i"
                >
                  <span>Nuovo livello qui</span>
                </div>
                <div
                  class="livello"
                  [style.--profondita]="profondita(i)"
                  [style.--i]="i"
                  cdkDropList
                  cdkDropListOrientation="mixed"
                  cdkDropListSortingDisabled
                  [cdkDropListData]="i"
                  (cdkDropListDropped)="rilascia($event)"
                  [attr.aria-label]="'Livello ' + (i + 1)"
                  role="group"
                >
                  <span class="numero" aria-hidden="true">{{ i + 1 }}</span>
                  <div class="ruoli">
                    @for (code of livello; track code) {
                      @let r = ruolo(code);
                      @if (r) {
                        <div
                          class="nodo"
                          cdkDrag
                          [cdkDragData]="code"
                          [cdkDragDisabled]="occupato()"
                          [attr.data-code]="code"
                          [class.scelto]="code === selezionato()"
                          [class.sopra]="parenti().superiori.has(code)"
                          [class.sotto]="parenti().inferiori.has(code)"
                          [class.pari]="parenti().pari.has(code)"
                          [class.attenuato]="inCatena() && !nellaCatena(code)"
                        >
                          <button
                            type="button"
                            class="nodo-bottone"
                            (click)="scegli(code)"
                            (mouseenter)="passaSu(code)"
                            (focus)="passaSu(code)"
                            (blur)="passaSu(null)"
                            [attr.aria-pressed]="code === selezionato()"
                            [attr.data-testid]="'node-' + code"
                          >
                            <span
                              class="avatar"
                              [class.sistema]="r.kind === 'system'"
                              aria-hidden="true"
                              >{{ iniziali(r.label) }}</span
                            >
                            <span class="testo">
                              <span class="nome">{{ r.label }}</span>
                              <span class="dettaglio">
                                {{ r.userCount }} {{ r.userCount === 1 ? 'utente' : 'utenti' }},
                                {{ r.permissions.length }}
                                {{ r.permissions.length === 1 ? 'permesso' : 'permessi' }}
                              </span>
                            </span>
                          </button>
                          <span class="misura" aria-hidden="true">
                            <span [style.width.%]="percentualePermessi(r)"></span>
                          </span>
                          <div class="segnaposto" *cdkDragPlaceholder></div>
                        </div>
                      }
                    }
                  </div>
                </div>
              }
              <div
                class="varco"
                cdkDropList
                [cdkDropListData]="'varco-' + livelli().length"
                (cdkDropListDropped)="rilascia($event)"
                [attr.data-testid]="'gap-' + livelli().length"
              >
                <span>Nuovo livello qui</span>
              </div>
            </div>
          }
          @case ('confronto') {
            <app-matrice-ruoli
              [livelli]="livelli()"
              [ruoli]="ruoli()"
              [catalogo]="permessi()"
              [selezionato]="selezionato()"
              [attivo]="attivo()"
              (scegli)="scegli($event)"
              (passaSu)="passaSu($event)"
            />
          }
          @case ('corsie') {
            <div class="corsie" cdkDropListGroup>
              @for (livello of livelli(); track $index; let i = $index) {
                <div
                  class="varco"
                  cdkDropList
                  [cdkDropListData]="'varco-' + i"
                  (cdkDropListDropped)="rilascia($event)"
                >
                  <span>Nuovo livello qui</span>
                </div>
                <div
                  class="livello corsia"
                  [style.--profondita]="profondita(i)"
                  cdkDropList
                  cdkDropListOrientation="mixed"
                  cdkDropListSortingDisabled
                  [cdkDropListData]="i"
                  (cdkDropListDropped)="rilascia($event)"
                  role="group"
                  [attr.aria-label]="'Livello ' + (i + 1)"
                >
                  <span class="numero" aria-hidden="true">{{ i + 1 }}</span>
                  <div class="ruoli inizio">
                    @for (code of livello; track code) {
                      @let r = ruolo(code);
                      @if (r) {
                        <div
                          class="pastiglia"
                          cdkDrag
                          [cdkDragData]="code"
                          [cdkDragDisabled]="occupato()"
                          [class.scelto]="code === selezionato()"
                          [class.attenuato]="inCatena() && !nellaCatena(code)"
                        >
                          <button
                            type="button"
                            (click)="scegli(code)"
                            (mouseenter)="passaSu(code)"
                            (focus)="passaSu(code)"
                            (blur)="passaSu(null)"
                            [attr.aria-pressed]="code === selezionato()"
                            [attr.data-testid]="'lane-' + code"
                          >
                            <mat-icon aria-hidden="true">drag_indicator</mat-icon>
                            {{ r.label }}
                            <span class="conteggio">{{ r.userCount }}</span>
                          </button>
                          <div class="pastiglia-segnaposto" *cdkDragPlaceholder></div>
                        </div>
                      }
                    }
                  </div>
                </div>
              }
              <div
                class="varco"
                cdkDropList
                [cdkDropListData]="'varco-' + livelli().length"
                (cdkDropListDropped)="rilascia($event)"
              >
                <span>Nuovo livello qui</span>
              </div>
            </div>
          }
        }

        @if (sistema(); as sis) {
          <button
            type="button"
            class="sistema"
            [class.scelto]="sis.code === selezionato()"
            (click)="scegli(sis.code)"
            (mouseenter)="passaSu(sis.code)"
            (mouseleave)="passaSu(null)"
            (focus)="passaSu(sis.code)"
            (blur)="passaSu(null)"
            [attr.aria-pressed]="sis.code === selezionato()"
            data-testid="node-system"
          >
            <span class="avatar sistema" aria-hidden="true"
              ><mat-icon>shield_person</mat-icon></span
            >
            <span class="testo">
              <span class="nome">{{ sis.label }}</span>
              <span class="dettaglio">
                Ruolo di sistema, fuori dalla gerarchia: ha tutti i permessi e non dipende da
                nessuno.
                {{ sis.userCount }} {{ sis.userCount === 1 ? 'utente' : 'utenti' }}.
              </span>
            </span>
          </button>
        }

        <div class="scheda" aria-live="polite" data-testid="hierarchy-detail">
          @if (attivoRuolo(); as r) {
            @if (r.kind === 'system') {
              <div class="scheda-testo">
                <strong>{{ r.label }}</strong>
                <span class="muted">
                  Ruolo di sistema: ha l'intero catalogo, sta fuori dai livelli e non si sposta. Si
                  modifica solo assegnandolo agli utenti.
                </span>
              </div>
            } @else {
              <div class="scheda-testo">
                <strong>{{ r.label }}</strong>
                <span class="muted">
                  {{ origine[r.kind] }}. Livello {{ indiceAttivo() + 1 }} di {{ livelli().length }}.
                  {{
                    parenti().rispondeA.length
                      ? 'Risponde a ' + nomi(parenti().rispondeA) + '.'
                      : 'È al vertice.'
                  }}
                  {{
                    parenti().coordina.length
                      ? 'Coordina ' + nomi(parenti().coordina) + '.'
                      : 'Nessuno sotto di lui.'
                  }}
                  @if (parenti().pari.size) {
                    Pari livello: {{ nomi([...parenti().pari]) }}.
                  }
                </span>
              </div>
              <div class="mosse" role="group" aria-label="Sposta il ruolo">
                <button
                  mat-stroked-button
                  type="button"
                  (click)="muovi('alza')"
                  [disabled]="occupato() || indiceAttivo() <= 0"
                  data-testid="move-up"
                >
                  <mat-icon>arrow_upward</mat-icon>Alza
                </button>
                <button
                  mat-stroked-button
                  type="button"
                  (click)="muovi('abbassa')"
                  [disabled]="occupato() || indiceAttivo() >= livelli().length - 1"
                  data-testid="move-down"
                >
                  <mat-icon>arrow_downward</mat-icon>Abbassa
                </button>
                <button
                  mat-stroked-button
                  type="button"
                  (click)="muovi('separa')"
                  [disabled]="occupato() || parenti().pari.size === 0"
                  data-testid="move-split"
                >
                  <mat-icon>call_split</mat-icon>Livello proprio
                </button>
              </div>
            }
          } @else {
            <span class="muted">Scegli un ruolo per vedere da chi dipende e chi coordina.</span>
          }
        </div>

        @if (modificata()) {
          <div class="salvataggio" role="status" data-testid="hierarchy-dirty">
            <mat-icon>edit_note</mat-icon>
            <span>Modifiche alla gerarchia non ancora salvate.</span>
            <span class="spacer"></span>
            <button
              mat-button
              type="button"
              (click)="annulla()"
              [disabled]="occupato()"
              data-testid="hierarchy-cancel"
            >
              Annulla
            </button>
            <button
              mat-flat-button
              type="button"
              (click)="salva.emit(livelli())"
              [disabled]="occupato()"
              data-testid="hierarchy-save"
            >
              Salva gerarchia
            </button>
          </div>
        }
      }
      <p class="annuncio" aria-live="polite">{{ annuncio() }}</p>
    </section>
  `,
  styles: `
    :host {
      display: block;
      margin-bottom: 24px;
    }
    .cornice {
      padding: 20px 24px 16px;
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface-container-low);
      border: 1px solid var(--mat-sys-outline-variant);
    }
    .testa {
      display: flex;
      align-items: flex-start;
      gap: 16px;
      flex-wrap: wrap;
    }
    .testa h2 {
      margin: 0 0 4px;
      font: var(--mat-sys-title-large);
    }
    .testa p {
      margin: 0;
      max-width: 62ch;
    }
    .spacer {
      flex: 1;
    }
    .muted {
      color: var(--mat-sys-on-surface-variant);
    }
    .vuota {
      margin: 16px 0 0;
    }

    .viste {
      margin-top: 16px;
      max-inline-size: 100%;
      flex-wrap: wrap;
    }
    .schema,
    .corsie {
      position: relative;
      margin-top: 16px;
      display: flex;
      flex-direction: column;
    }
    .collegamenti {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      overflow: visible;
      pointer-events: none;
      z-index: 2;
    }
    .collegamenti path {
      fill: none;
      stroke: var(--mat-sys-outline-variant);
      stroke-width: 2;
      stroke-linecap: round;
      transition:
        stroke 0.2s,
        stroke-width 0.2s;
    }
    .collegamenti path.acceso {
      stroke: var(--mat-sys-primary);
      stroke-width: 3;
    }

    /* Ogni livello è una fascia: più si sale, più è marcata. */
    .livello {
      --forza: calc(14% - var(--profondita, 0) * 11%);
      position: relative;
      z-index: 1;
      display: flex;
      align-items: center;
      gap: 16px;
      min-height: 84px;
      padding: 12px 16px;
      border-radius: var(--mat-sys-corner-medium);
      background: color-mix(
        in srgb,
        var(--mat-sys-primary) var(--forza),
        var(--mat-sys-surface-container-lowest)
      );
      animation: sale 0.5s cubic-bezier(0.2, 0.8, 0.2, 1) both;
      animation-delay: calc(var(--i, 0) * 70ms);
    }
    .livello.cdk-drop-list-receiving {
      outline: 2px dashed var(--mat-sys-primary);
      outline-offset: -2px;
    }
    .numero {
      flex: none;
      display: grid;
      place-items: center;
      inline-size: 28px;
      block-size: 28px;
      border-radius: 50%;
      background: var(--mat-sys-surface-container-lowest);
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-label-large);
    }
    .ruoli {
      flex: 1;
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 12px;
    }

    /* Spazio tra i livelli: ospita i collegamenti e, durante il trascinamento, diventa un bersaglio. */
    .varco {
      position: relative;
      z-index: 1;
      display: grid;
      place-items: center;
      block-size: 32px;
      border-radius: var(--mat-sys-corner-small);
      color: transparent;
      font: var(--mat-sys-label-medium);
      transition:
        background 0.15s,
        color 0.15s;
    }
    .schema:has(.cdk-drag-dragging) .varco {
      background: color-mix(in srgb, var(--mat-sys-primary) 8%, transparent);
      color: var(--mat-sys-on-surface-variant);
      outline: 1px dashed var(--mat-sys-outline);
      outline-offset: -1px;
    }
    .varco.cdk-drop-list-dragging,
    .schema:has(.cdk-drag-dragging) .varco:hover {
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
    }

    .corsia {
      min-block-size: 52px;
      padding: 8px 12px;
      animation: none;
    }
    .ruoli.inizio {
      justify-content: flex-start;
    }
    .pastiglia {
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-surface-container-lowest);
      border: 1px solid var(--mat-sys-outline-variant);
      cursor: grab;
      transition: opacity 0.2s;
    }
    .pastiglia.scelto {
      border-color: var(--mat-sys-primary);
      box-shadow: 0 0 0 2px var(--mat-sys-primary);
    }
    .pastiglia.attenuato {
      opacity: 0.45;
    }
    .pastiglia button {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 6px 12px 6px 6px;
      border: 0;
      background: none;
      color: var(--mat-sys-on-surface);
      font: var(--mat-sys-label-large);
      cursor: inherit;
      border-radius: inherit;
    }
    .pastiglia button:focus-visible {
      outline: 3px solid var(--mat-sys-primary);
      outline-offset: 1px;
    }
    .pastiglia mat-icon {
      inline-size: 18px;
      block-size: 18px;
      font-size: 18px;
      color: var(--mat-sys-on-surface-variant);
    }
    .conteggio {
      min-inline-size: 22px;
      padding: 0 6px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
      font: var(--mat-sys-label-medium);
      text-align: center;
    }
    .pastiglia-segnaposto {
      min-inline-size: 120px;
      min-block-size: 36px;
      border-radius: var(--mat-sys-corner-full);
      border: 2px dashed var(--mat-sys-primary);
    }
    .sistema {
      display: flex;
      align-items: center;
      gap: 12px;
      inline-size: 100%;
      margin-top: 16px;
      padding: 10px 14px;
      border-radius: var(--mat-sys-corner-medium);
      border: 2px dashed var(--mat-sys-outline);
      background: none;
      color: var(--mat-sys-on-surface);
      font: inherit;
      text-align: start;
      cursor: pointer;
    }
    .sistema.scelto {
      border-style: solid;
      border-color: var(--mat-sys-primary);
    }
    .sistema:focus-visible {
      outline: 3px solid var(--mat-sys-primary);
      outline-offset: 2px;
    }
    .nodo {
      position: relative;
      min-inline-size: 190px;
      max-inline-size: 260px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface-container-lowest);
      border: 1px solid var(--mat-sys-outline-variant);
      cursor: grab;
      overflow: hidden;
      transition:
        opacity 0.2s,
        border-color 0.2s,
        box-shadow 0.2s,
        transform 0.2s;
    }
    .nodo:hover {
      transform: translateY(-2px);
    }
    .nodo.sopra,
    .nodo.sotto,
    .nodo.pari {
      border-color: var(--mat-sys-primary);
    }
    .nodo.pari {
      border-style: dashed;
    }
    .nodo.scelto {
      border-color: var(--mat-sys-primary);
      box-shadow: 0 0 0 2px var(--mat-sys-primary);
    }
    .nodo.attenuato {
      opacity: 0.45;
    }
    .nodo-bottone {
      display: flex;
      align-items: center;
      gap: 12px;
      inline-size: 100%;
      padding: 10px 14px 12px;
      border: 0;
      background: none;
      color: var(--mat-sys-on-surface);
      font: inherit;
      text-align: start;
      cursor: inherit;
    }
    .nodo-bottone:focus-visible {
      outline: 3px solid var(--mat-sys-primary);
      outline-offset: -3px;
    }
    .avatar {
      flex: none;
      display: grid;
      place-items: center;
      inline-size: 36px;
      block-size: 36px;
      border-radius: 50%;
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
      font: var(--mat-sys-label-large);
    }
    .avatar.sistema {
      background: var(--mat-sys-tertiary);
      color: var(--mat-sys-on-tertiary);
    }
    .testo {
      display: flex;
      flex-direction: column;
      min-inline-size: 0;
    }
    .nome {
      font: var(--mat-sys-title-small);
    }
    .dettaglio {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .misura {
      position: absolute;
      inset: auto 0 0 0;
      block-size: 4px;
      background: var(--mat-sys-surface-container-high);
    }
    .misura span {
      display: block;
      block-size: 100%;
      background: var(--mat-sys-primary);
      transition: width 0.4s;
    }
    .segnaposto {
      min-inline-size: 190px;
      min-block-size: 62px;
      border-radius: var(--mat-sys-corner-medium);
      border: 2px dashed var(--mat-sys-primary);
    }

    .scheda {
      display: flex;
      align-items: center;
      gap: 16px;
      flex-wrap: wrap;
      margin-top: 16px;
      padding: 12px 16px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface-container);
      min-block-size: 64px;
    }
    .scheda-testo {
      flex: 1;
      min-inline-size: 240px;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .mosse {
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
    }
    .salvataggio {
      display: flex;
      align-items: center;
      gap: 12px;
      margin-top: 12px;
      padding: 8px 8px 8px 16px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .annuncio {
      position: absolute;
      inline-size: 1px;
      block-size: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }

    @keyframes sale {
      from {
        opacity: 0;
        transform: translateY(12px);
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .livello {
        animation: none;
      }
      .nodo,
      .misura span,
      .collegamenti path {
        transition: none;
      }
    }
    @media (max-width: 600px) {
      .cornice {
        padding: 16px 12px;
      }
      .livello {
        padding: 8px;
        gap: 8px;
      }
      .nodo {
        min-inline-size: 0;
        inline-size: 100%;
        max-inline-size: none;
      }
    }
  `,
})
export class GerarchiaRuoli {
  readonly ruoli = input.required<Ruolo[]>();
  /** Catalogo dei permessi, per la vista «Confronto permessi». */
  readonly permessi = input<PermessoConcedibile[]>([]);
  readonly selezionato = input<string | null>(null);
  readonly occupato = input(false);

  readonly selezione = output<string>();
  readonly salva = output<Livelli>();

  readonly origine = ORIGINE;
  readonly vista = signal<Vista>('organigramma');
  /** Livelli in modifica: ripartono da quelli salvati ogni volta che arrivano nuovi dati. */
  readonly livelli = linkedSignal<Livelli>(() => livelliDa(this.ruoli()));
  readonly modificata = computed(() => !uguali(this.livelli(), livelliDa(this.ruoli())));
  readonly isPredefinita = computed(() => uguali(this.livelli(), livelliPredefiniti(this.ruoli())));
  readonly annuncio = signal('');

  private readonly sopra = signal<string | null>(null);
  /** Il ruolo illuminato: quello sotto il puntatore o, in sua assenza, quello scelto. */
  readonly attivo = computed(() => this.sopra() ?? this.selezionato());
  readonly attivoRuolo = computed(() => this.ruolo(this.attivo()));
  readonly sistema = computed(() => this.ruoli().find((r) => r.kind === 'system'));
  /** C'è una catena da evidenziare: il ruolo di sistema sta fuori dalla gerarchia e non ne ha. */
  readonly inCatena = computed(
    () => this.attivo() !== null && this.attivoRuolo()?.kind !== 'system',
  );
  readonly indiceAttivo = computed(() => indiceLivello(this.livelli(), this.attivo() ?? ''));
  readonly parenti = computed(() => parentela(this.livelli(), this.attivo() ?? ''));
  readonly collegamenti = signal<Collegamento[]>([]);

  private readonly schema = viewChild<ElementRef<HTMLElement>>('schema');
  private readonly permessiMax = computed(() =>
    Math.max(1, ...this.ruoli().map((r) => r.permissions.length)),
  );

  constructor() {
    // Dopo ogni disegno si rimisurano i nodi e si ritracciano i collegamenti; il ridimensionamento fa lo stesso.
    afterRenderEffect(() => {
      this.livelli();
      this.ruoli();
      this.misura();
    });
    afterRenderEffect((onCleanup) => {
      const el = this.schema()?.nativeElement;
      if (el && typeof ResizeObserver !== 'undefined') {
        const osservatore = new ResizeObserver(() => this.misura());
        osservatore.observe(el);
        onCleanup(() => osservatore.disconnect());
      }
    });
  }

  ruolo(code: string | null): Ruolo | undefined {
    return code ? this.ruoli().find((r) => r.code === code) : undefined;
  }

  iniziali(etichetta: string): string {
    return (
      etichetta
        .split(/[\s/]+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((p) => p[0].toUpperCase())
        .join('') || '?'
    );
  }

  nomi(codici: string[]): string {
    return codici.map((c) => this.ruolo(c)?.label ?? c).join(', ');
  }

  profondita(indice: number): number {
    const n = this.livelli().length;
    return n > 1 ? indice / (n - 1) : 0;
  }

  percentualePermessi(r: Ruolo): number {
    return Math.round((r.permissions.length / this.permessiMax()) * 100);
  }

  nellaCatena(code: string): boolean {
    const a = this.attivo();
    const p = this.parenti();
    return code === a || p.superiori.has(code) || p.inferiori.has(code) || p.pari.has(code);
  }

  /** Un collegamento si accende quando entrambi i capi stanno nella catena del ruolo illuminato. */
  acceso(c: Collegamento): boolean {
    return this.inCatena() && this.nellaCatena(c.da) && this.nellaCatena(c.a);
  }

  passaSu(code: string | null): void {
    this.sopra.set(code);
  }

  scegli(code: string): void {
    this.selezione.emit(code);
  }

  rilascia(evento: CdkDragDrop<any>): void {
    const code = evento.item.data as string;
    const destinazione = evento.container.data as number | string;
    const prima = this.livelli();
    const dopo =
      typeof destinazione === 'number'
        ? spostaInLivello(prima, code, destinazione)
        : nuovoLivello(prima, code, Number(destinazione.slice('varco-'.length)));
    this.applica(dopo, code);
  }

  muovi(mossa: 'alza' | 'abbassa' | 'separa'): void {
    const code = this.attivo();
    if (!code) {
      return;
    }
    const azioni = { alza, abbassa, separa };
    this.applica(azioni[mossa](this.livelli(), code), code);
  }

  ripristina(): void {
    this.livelli.set(livelliPredefiniti(this.ruoli()));
    this.annuncio.set('Gerarchia predefinita ripristinata: ricordati di salvarla.');
  }

  annulla(): void {
    this.livelli.set(livelliDa(this.ruoli()));
    this.annuncio.set('Modifiche annullate.');
  }

  private applica(livelli: Livelli, code: string): void {
    if (livelli === this.livelli() || uguali(livelli, this.livelli())) {
      return;
    }
    this.livelli.set(livelli);
    this.annuncio.set(
      `${this.ruolo(code)?.label ?? code} ora è al livello ${indiceLivello(livelli, code) + 1} di ${livelli.length}.`,
    );
  }

  /** Traccia una curva dal fondo di ogni ruolo alla cima di ogni ruolo del livello successivo. */
  private misura(): void {
    const contenitore = this.schema()?.nativeElement;
    if (!contenitore) {
      this.collegamenti.set([]);
      return;
    }
    const base = contenitore.getBoundingClientRect();
    const nodi = new Map<string, DOMRect>();
    contenitore.querySelectorAll<HTMLElement>('[data-code]').forEach((el) => {
      nodi.set(el.dataset['code']!, el.getBoundingClientRect());
    });
    const livelli = this.livelli();
    const percorsi: Collegamento[] = [];
    for (let i = 0; i < livelli.length - 1; i++) {
      for (const da of livelli[i]) {
        for (const a of livelli[i + 1]) {
          const r1 = nodi.get(da);
          const r2 = nodi.get(a);
          if (!r1 || !r2 || (r1.width === 0 && r2.width === 0)) {
            continue;
          }
          const x1 = r1.left + r1.width / 2 - base.left;
          const y1 = r1.bottom - base.top;
          const x2 = r2.left + r2.width / 2 - base.left;
          const y2 = r2.top - base.top;
          const m = (y2 - y1) / 2;
          percorsi.push({
            da,
            a,
            d: `M ${x1} ${y1} C ${x1} ${y1 + m}, ${x2} ${y2 - m}, ${x2} ${y2}`,
          });
        }
      }
    }
    const attuali = this.collegamenti();
    if (percorsi.length !== attuali.length || percorsi.some((p, k) => p.d !== attuali[k].d)) {
      this.collegamenti.set(percorsi);
    }
  }
}
