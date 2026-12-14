import { NgTemplateOutlet } from '@angular/common';
import { Component, HostListener, computed, inject, input, output, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { filter, map } from 'rxjs';
import { StatoPannello } from './layout.service';
import { VoceMenu } from './menu.config';
import { contieneRotta, idVoce, righeGruppo, vociNavigabili } from './menu.filter';
import { apriRicercaMenu } from './palette-comandi.dialog';

/**
 * Variante «pannello»: barra laterale tonale (colore del marchio) a tre stati, aperta, ridotta alle icone
 * o chiusa in un pulsante tondo, con una barra chiara sul bordo che riporta il nome del gruppo attivo.
 * Adattata dalla libreria `pa-sidebar` condivisa dal committente (ADR 0061): stesso schema di
 * interazione, ma solo componenti Material, colori del tema (`--mat-sys-*`) e i dati di `MENU`.
 */
@Component({
  selector: 'app-menu-pannello',
  host: { '[attr.data-stato]': 'stato()' },
  imports: [NgTemplateOutlet, MatIconModule, MatTooltipModule, RouterLink, RouterLinkActive],
  template: `
    <aside
      class="pannello"
      [class.ridotto]="stato() === 'ridotto'"
      [class.chiuso]="stato() === 'chiuso'"
    >
      <button
        type="button"
        class="pulsante-tondo"
        aria-label="Apri il menu"
        data-testid="pannello-apri"
        [attr.tabindex]="stato() === 'chiuso' ? 0 : -1"
        (click)="imposta('aperto')"
      >
        <mat-icon aria-hidden="true">menu</mat-icon>
        @if (badgeNotifiche() > 0) {
          <span class="puntino" aria-hidden="true"></span>
        }
      </button>

      <div class="colonna" [attr.inert]="stato() === 'chiuso' ? '' : null">
        <div class="testata">
          <button
            type="button"
            class="cerca"
            data-testid="menu-cerca"
            (click)="cerca()"
            [matTooltip]="stato() === 'ridotto' ? 'Cerca o vai a… (Ctrl K)' : ''"
            matTooltipPosition="right"
          >
            <mat-icon aria-hidden="true">search</mat-icon>
            @if (stato() === 'aperto') {
              <span class="testo">Cerca…</span>
              <kbd aria-hidden="true">Ctrl K</kbd>
            }
            <span class="solo-lettori">Cerca una pagina, scorciatoia Ctrl K</span>
          </button>
          @if (stato() === 'aperto') {
            <button
              type="button"
              class="tondo"
              aria-label="Riduci il menu a icone"
              data-testid="pannello-riduci"
              (click)="imposta('ridotto')"
            >
              <mat-icon aria-hidden="true">chevron_left</mat-icon>
            </button>
            <button
              type="button"
              class="tondo"
              aria-label="Chiudi il menu"
              data-testid="pannello-chiudi"
              (click)="imposta('chiuso')"
            >
              <mat-icon aria-hidden="true">close</mat-icon>
            </button>
          }
        </div>

        <nav aria-label="Menu principale" class="menu">
          @for (v of voci(); track v.etichetta) {
            @if (v.figli) {
              <button
                type="button"
                class="voce gruppo"
                [class.attiva]="contieneRotta(v, url())"
                [attr.aria-expanded]="aperto(v) && stato() === 'aperto'"
                [attr.aria-controls]="stato() === 'aperto' ? 'pannello-' + idDi(v) : null"
                [attr.aria-label]="stato() === 'ridotto' ? v.etichetta : null"
                [matTooltip]="stato() === 'ridotto' ? v.etichetta : ''"
                matTooltipPosition="right"
                (click)="clicGruppo(v)"
              >
                <mat-icon aria-hidden="true">{{ v.icona }}</mat-icon>
                @if (stato() === 'aperto') {
                  <span class="testo">{{ v.etichetta }}</span>
                  <mat-icon class="freccia" [class.su]="aperto(v)" aria-hidden="true"
                    >expand_more</mat-icon
                  >
                }
              </button>
              @if (aperto(v) && stato() === 'aperto') {
                <div
                  class="figli"
                  role="group"
                  [id]="'pannello-' + idDi(v)"
                  [attr.aria-label]="v.etichetta"
                >
                  @for (r of righe(v); track $index) {
                    @if (r.tipo === 'titolo') {
                      <span class="titolo">{{ r.etichetta }}</span>
                    } @else {
                      <ng-container
                        *ngTemplateOutlet="foglia; context: { $implicit: r.voce, figlio: true }"
                      />
                    }
                  }
                </div>
              }
            } @else {
              <ng-container *ngTemplateOutlet="foglia; context: { $implicit: v, figlio: false }" />
            }
          }
        </nav>
      </div>

      <div class="barra" [attr.inert]="stato() !== 'aperto' ? '' : null" aria-hidden="true">
        <span class="nome-gruppo">{{ gruppoAttivo() }}</span>
      </div>
    </aside>

    <ng-template #foglia let-v let-figlio="figlio">
      <a
        class="voce"
        [class.figlio]="figlio"
        [routerLink]="v.rotta"
        routerLinkActive="corrente"
        ariaCurrentWhenActive="page"
        [routerLinkActiveOptions]="{ exact: !v.prefisso }"
        [matTooltip]="stato() === 'ridotto' ? v.etichetta : ''"
        matTooltipPosition="right"
        [attr.aria-label]="stato() === 'ridotto' ? v.etichetta : null"
        (click)="scelta.emit()"
      >
        @if (v.icona) {
          <mat-icon aria-hidden="true">{{ v.icona }}</mat-icon>
        }
        @if (stato() === 'aperto' || figlio) {
          <span class="testo">{{ v.etichetta }}</span>
        }
        @if (v.rotta === '/notifiche' && badgeNotifiche() > 0) {
          <span class="conteggio" [class.puntino]="stato() === 'ridotto'">{{
            stato() === 'ridotto' ? '' : badgeNotifiche()
          }}</span>
        }
      </a>
    </ng-template>
  `,
  styles: `
    :host {
      --t1: color-mix(in srgb, var(--mat-sys-on-primary) 12%, transparent);
      --t2: color-mix(in srgb, var(--mat-sys-on-primary) 20%, transparent);
      --t3: color-mix(in srgb, var(--mat-sys-on-primary) 55%, transparent);
      display: block;
      height: 100%;
      box-sizing: border-box;
      padding: 12px 0 calc(12px + var(--app-safe-bottom)) calc(12px + var(--app-safe-left));
      color: var(--mat-sys-on-primary);
    }
    .pannello {
      position: relative;
      display: flex;
      width: 300px;
      height: 100%;
      border-radius: var(--mat-sys-corner-extra-large);
      background: linear-gradient(
        180deg,
        var(--mat-sys-primary),
        color-mix(in srgb, var(--mat-sys-primary) 70%, var(--mat-sys-scrim))
      );
      box-shadow: var(
        --mat-sys-level2,
        0 2px 8px color-mix(in srgb, var(--mat-sys-scrim) 30%, transparent)
      );
      overflow: hidden;
      transition:
        width 0.35s cubic-bezier(0.22, 1, 0.36, 1),
        height 0.35s cubic-bezier(0.22, 1, 0.36, 1);
    }
    .pannello.ridotto {
      width: 72px;
    }
    .pannello.chiuso {
      width: 56px;
      height: 56px;
      border-radius: 28px;
    }
    button,
    a {
      font-family: inherit;
      color: inherit;
      border: 0;
      background: none;
      text-decoration: none;
      cursor: pointer;
    }
    :focus-visible {
      outline: 2px solid var(--mat-sys-on-primary);
      outline-offset: 2px;
    }
    mat-icon {
      flex: none;
    }
    .solo-lettori {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }
    .colonna {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 12px;
      padding: 12px 8px 12px 12px;
      overflow: hidden;
      white-space: nowrap;
    }
    .pannello.chiuso .colonna {
      opacity: 0;
      pointer-events: none;
    }
    .pulsante-tondo {
      position: absolute;
      inset: 0;
      display: grid;
      place-items: center;
      border-radius: inherit;
      opacity: 0;
      pointer-events: none;
    }
    .chiuso .pulsante-tondo {
      opacity: 1;
      pointer-events: auto;
    }
    .puntino {
      position: absolute;
      top: 12px;
      right: 12px;
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: var(--mat-sys-tertiary);
      box-shadow: 0 0 0 2px var(--mat-sys-primary);
    }
    .testata {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .cerca,
    .voce {
      display: flex;
      align-items: center;
      gap: 12px;
      min-height: 42px;
      padding: 0 12px;
      box-sizing: border-box;
      border-radius: 21px;
      font: var(--mat-sys-label-large);
      text-align: left;
    }
    .cerca {
      flex: 1;
      min-width: 0;
      background: var(--t1);
      box-shadow: inset 0 0 0 1px var(--t2);
    }
    .ridotto .cerca {
      justify-content: center;
      padding: 0;
    }
    .testo {
      flex: 1;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    kbd {
      padding: 2px 6px;
      border-radius: 6px;
      background: var(--t2);
      font: var(--mat-sys-label-small);
    }
    .tondo {
      display: grid;
      place-items: center;
      width: 32px;
      height: 32px;
      flex: none;
      border-radius: 50%;
      background: var(--t1);
    }
    .tondo mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
    .menu {
      flex: 1;
      min-height: 0;
      display: flex;
      flex-direction: column;
      gap: 6px;
      overflow-y: auto;
      scrollbar-width: none;
    }
    .voce {
      position: relative;
      width: 100%;
      background: var(--t1);
      transition: background 0.15s;
    }
    .voce:hover {
      background: var(--t2);
    }
    .ridotto .voce {
      justify-content: center;
      padding: 0;
    }
    .voce.attiva,
    .voce.corrente:not(.figlio) {
      background: var(--mat-sys-surface);
      color: var(--mat-sys-on-surface);
      font-weight: 600;
    }
    .freccia {
      transition: transform 0.2s;
    }
    .freccia.su {
      transform: rotate(180deg);
    }
    .figli {
      display: flex;
      flex-direction: column;
      gap: 2px;
      margin-left: 22px;
      padding-left: 8px;
      border-left: 1px solid var(--t2);
    }
    .titolo {
      padding: 8px 12px 2px;
      color: var(--t3);
      font: var(--mat-sys-label-small);
      text-transform: uppercase;
      letter-spacing: 0.06em;
    }
    .voce.figlio {
      min-height: 36px;
      border-radius: 12px;
      background: none;
      font: var(--mat-sys-body-medium);
      opacity: 0.85;
    }
    .voce.figlio:hover {
      background: var(--t1);
      opacity: 1;
    }
    .voce.figlio.corrente {
      background: var(--t2);
      font-weight: 600;
      opacity: 1;
    }
    .conteggio {
      min-width: 20px;
      height: 20px;
      padding: 0 6px;
      box-sizing: border-box;
      border-radius: 10px;
      background: var(--mat-sys-tertiary);
      color: var(--mat-sys-on-tertiary);
      font: var(--mat-sys-label-small);
      line-height: 20px;
      text-align: center;
    }
    .conteggio.puntino {
      top: 6px;
      right: 8px;
      min-width: 0;
      width: 10px;
      height: 10px;
      padding: 0;
    }
    .barra {
      flex: none;
      display: flex;
      align-items: flex-end;
      justify-content: center;
      width: 44px;
      margin: 8px 8px 8px 0;
      padding-bottom: 16px;
      border-radius: 22px;
      background: var(--mat-sys-surface);
      color: var(--mat-sys-on-surface-variant);
      overflow: hidden;
      transition:
        width 0.35s,
        margin 0.35s,
        opacity 0.2s;
    }
    .ridotto .barra,
    .chiuso .barra {
      width: 0;
      margin: 0;
      opacity: 0;
    }
    .nome-gruppo {
      writing-mode: vertical-rl;
      transform: rotate(180deg);
      font: var(--mat-sys-label-small);
      letter-spacing: 0.3em;
      text-transform: uppercase;
    }
    @media (prefers-reduced-motion: reduce) {
      * {
        transition: none !important;
      }
    }
  `,
})
export class MenuPannelloComponent {
  readonly voci = input.required<VoceMenu[]>();
  readonly badgeNotifiche = input(0);
  readonly stato = input<StatoPannello>('aperto');
  /** Emesso quando si sceglie una voce (il menu a scomparsa si chiude). */
  readonly scelta = output<void>();
  readonly statoCambiato = output<StatoPannello>();

  protected readonly contieneRotta = contieneRotta;
  private readonly dialog = inject(MatDialog);
  private readonly router = inject(Router);
  protected readonly url = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );
  /** Scelte esplicite dell'utente; finché manca, un gruppo è aperto se contiene la pagina corrente. */
  private readonly scelte = signal<Record<string, boolean>>({});

  protected readonly gruppoAttivo = computed(
    () => this.voci().find((x) => contieneRotta(x, this.url()))?.etichetta ?? '',
  );

  /** Righe di ogni gruppo, calcolate una volta per cambio di menu e non a ogni controllo. */
  private readonly righePerGruppo = computed(
    () => new Map(this.voci().map((v) => [v, righeGruppo(v)] as const)),
  );

  protected righe(v: VoceMenu) {
    return this.righePerGruppo().get(v) ?? [];
  }

  protected aperto(v: VoceMenu): boolean {
    return this.scelte()[v.etichetta] ?? contieneRotta(v, this.url());
  }

  /** Da ridotta, un gruppo riapre il pannello aprendo quel gruppo; altrimenti lo apre o lo chiude. */
  protected clicGruppo(v: VoceMenu): void {
    if (this.stato() === 'ridotto') {
      this.scelte.update((s) => ({ ...s, [v.etichetta]: true }));
      this.imposta('aperto');
      return;
    }
    this.scelte.update((s) => ({ ...s, [v.etichetta]: !this.aperto(v) }));
  }

  protected imposta(stato: StatoPannello): void {
    this.statoCambiato.emit(stato);
  }

  protected readonly idDi = idVoce;

  /** Scorciatoia Ctrl+K (Cmd+K su Mac) da qualunque punto della pagina. */
  @HostListener('document:keydown', ['$event'])
  protected tastiera(evento: KeyboardEvent): void {
    if (evento.key.toLowerCase() === 'k' && (evento.ctrlKey || evento.metaKey)) {
      evento.preventDefault();
      this.cerca();
    }
  }

  protected cerca(): void {
    apriRicercaMenu(this.dialog, vociNavigabili(this.voci()));
  }
}
