import { Component, OnInit, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDividerModule } from '@angular/material/divider';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatTooltipModule } from '@angular/material/tooltip';
import { RouterLink } from '@angular/router';
import { ProfiloService } from '../profilo/profilo.service';
import { CantiereCorrenteService } from './cantiere-corrente.service';

/**
 * Cantiere corrente nell'intestazione (ADR 0064). Con un solo cantiere è un'etichetta; con più cantieri
 * apre un menu per passare a un altro. Senza cantieri (azienda appena creata) invita a crearne uno a chi può.
 */
@Component({
  selector: 'app-selettore-cantiere',
  imports: [
    MatButtonModule,
    MatDividerModule,
    MatIconModule,
    MatMenuModule,
    MatTooltipModule,
    RouterLink,
  ],
  template: `
    @if (corrente.cantiere(); as c) {
      @if (corrente.cantieri().length > 1) {
        <button
          type="button"
          class="cantiere scegli"
          data-testid="cantiere-corrente"
          [matMenuTriggerFor]="menu"
          [attr.aria-label]="'Cantiere corrente: ' + c.name + '. Apri per cambiarlo'"
        >
          <span class="segno" aria-hidden="true"><mat-icon>location_city</mat-icon></span>
          <span class="testo">
            <span class="etichetta">Cantiere{{ c.code ? ' ' + c.code : '' }}</span>
            <span class="nome">{{ c.name }}</span>
          </span>
          <mat-icon aria-hidden="true" class="freccia">expand_more</mat-icon>
        </button>
        <mat-menu #menu="matMenu" class="menu-cantieri">
          <div class="titolo" aria-hidden="true">Cambia cantiere</div>
          @for (x of corrente.cantieri(); track x.id) {
            <button
              mat-menu-item
              type="button"
              [class.attivo]="x.id === c.id"
              [attr.aria-current]="x.id === c.id ? 'true' : null"
              (click)="corrente.scegli(x.id)"
            >
              <mat-icon>{{ x.id === c.id ? 'check' : 'location_city' }}</mat-icon>
              <span>{{ x.code ? x.code + ' · ' : '' }}{{ x.name }}</span>
              @if (x.status === 'closed') {
                <span class="chiuso">chiuso</span>
              }
            </button>
          }
          @if (profilo.hasPermission('cantieri-elenco:view')) {
            <mat-divider />
            <a mat-menu-item routerLink="/cantieri"><mat-icon>tune</mat-icon>Gestisci i cantieri</a>
          }
        </mat-menu>
      } @else {
        <span class="cantiere" data-testid="cantiere-corrente" [matTooltip]="c.name">
          <span class="segno" aria-hidden="true"><mat-icon>location_city</mat-icon></span>
          <span class="testo">
            <span class="etichetta">Cantiere{{ c.code ? ' ' + c.code : '' }}</span>
            <span class="nome">{{ c.name }}</span>
          </span>
        </span>
      }
    } @else if (corrente.pronto() && profilo.hasPermission('cantieri-elenco:view')) {
      <a mat-button routerLink="/cantieri" class="crea" data-testid="cantiere-corrente">
        <mat-icon>add_location_alt</mat-icon>Nessun cantiere: crealo
      </a>
    }
  `,
  styles: `
    :host {
      display: flex;
      align-items: center;
      min-width: 0;
    }
    /*
     * Il cantiere corrente cambia il significato di ogni pagina (voce 4.7a): è l'elemento più evidente
     * della barra, con l'etichetta che dice cos'è e il segno sull'accento del marchio.
     */
    .cantiere {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
      max-width: 340px;
      height: 44px;
      box-sizing: border-box;
      padding: 0 10px 0 6px;
      border: 1px solid var(--mat-sys-outline);
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface);
      color: var(--mat-sys-on-surface);
      text-align: left;
    }
    .scegli {
      appearance: none;
      cursor: pointer;
      transition: background-color 120ms ease;
    }
    .scegli:hover {
      background: var(--mat-sys-surface-container);
    }
    .scegli:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 2px;
    }
    .segno {
      display: grid;
      place-items: center;
      flex: none;
      width: 30px;
      height: 30px;
      border-radius: var(--mat-sys-corner-small);
      background: var(--mat-sys-tertiary);
    }
    .segno mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
      color: var(--mat-sys-on-tertiary);
    }
    .testo {
      display: flex;
      flex-direction: column;
      min-width: 0;
      line-height: 1.2;
    }
    .etichetta {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font: var(--mat-sys-label-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .nome {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font: var(--mat-sys-title-small);
    }
    mat-icon {
      flex: none;
      color: var(--mat-sys-primary);
    }
    .freccia {
      color: var(--mat-sys-on-surface-variant);
    }
    .titolo {
      padding: 8px 16px 4px;
      font: var(--mat-sys-label-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .attivo {
      font-weight: 600;
    }
    .chiuso {
      margin-left: 8px;
      font: var(--mat-sys-label-small);
      color: var(--mat-sys-on-surface-variant);
    }
    @media (prefers-reduced-motion: reduce) {
      .scegli {
        transition: none;
      }
    }
    @media (max-width: 599px) {
      .cantiere {
        max-width: 170px;
        gap: 8px;
        padding: 0 6px 0 4px;
      }
      .segno {
        width: 26px;
        height: 26px;
      }
      .freccia {
        display: none;
      }
      /* Sul telefono conta il nome: l'etichetta e il codice restano nel nome accessibile e nel menu. */
      .etichetta {
        display: none;
      }
    }
  `,
})
export class SelettoreCantiereComponent implements OnInit {
  protected readonly corrente = inject(CantiereCorrenteService);
  protected readonly profilo = inject(ProfiloService);

  ngOnInit(): void {
    void this.corrente.carica();
  }
}
