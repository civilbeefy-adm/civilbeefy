import { Component, computed, inject, input } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatDividerModule } from '@angular/material/divider';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { RouterLink } from '@angular/router';
import { DatiAziendaDialog } from '../../features/azienda/dati-azienda.dialog';
import { AutenticazioneService } from '../autenticazione/autenticazione.service';
import { LogoutService } from '../autenticazione/logout.service';
import { isPackagedDesktopApp } from '../platform';
import { ProfiloService, ROLE_LABELS } from '../profilo/profilo.service';
import { TEMI, TemaService } from '../tema/tema.service';
import { DISPOSIZIONI, LayoutService } from './layout.service';

/**
 * Menu del profilo in alto a destra (voce 4.7a): persona e azienda, poi le preferenze usate di rado
 * (tema e disposizione del menu, ADR 0039) e i collegamenti personali. Le preferenze stanno qui e non
 * nella barra superiore, che resta per ciò che si guarda ogni giorno.
 */
@Component({
  selector: 'app-menu-profilo',
  imports: [MatButtonModule, MatDividerModule, MatIconModule, MatMenuModule, RouterLink],
  template: `
    @if (compatto()) {
      <!-- Sul telefono il nome non c'è: un pulsante tondo, che non esce dallo schermo. -->
      <button
        mat-icon-button
        [matMenuTriggerFor]="menu"
        class="user"
        data-testid="user-menu"
        [attr.aria-label]="'Profilo di ' + nome()"
      >
        <mat-icon>account_circle</mat-icon>
      </button>
    } @else {
      <button mat-button [matMenuTriggerFor]="menu" class="user" data-testid="user-menu">
        <mat-icon>account_circle</mat-icon>
        <span class="user-text">
          <span class="user-name">{{ nome() }}</span>
          @if (ruoli()) {
            <span class="user-role" data-testid="user-role">{{ ruoli() }}</span>
          }
        </span>
      </button>
    }

    <mat-menu #menu="matMenu" xPosition="before">
      <div class="intestazione">
        <strong>{{ nome() }}</strong>
        @if (ruoli()) {
          <span class="muted">{{ ruoli() }}</span>
        }
        @if (azienda(); as a) {
          <span class="azienda" data-testid="tenant">
            <mat-icon aria-hidden="true">apartment</mat-icon>{{ a }}
          </span>
        }
      </div>
      <mat-divider />
      @if (azienda() && profilo.hasPermission('company:manage')) {
        <button mat-menu-item type="button" (click)="apriDatiAzienda()" data-testid="dati-azienda">
          <mat-icon>edit</mat-icon>Dati dell'azienda
        </button>
      }
      <button mat-menu-item type="button" [matMenuTriggerFor]="menuTema" data-testid="tema">
        <mat-icon>{{ temaCorrente().icon }}</mat-icon>
        <span class="voce-scelta"
          >Tema <span class="valore">{{ temaCorrente().label }}</span></span
        >
      </button>
      @if (!compatto()) {
        <button
          mat-menu-item
          type="button"
          [matMenuTriggerFor]="menuDisposizione"
          data-testid="selettore-layout"
        >
          <mat-icon>{{ disposizioneCorrente().icona }}</mat-icon>
          <span class="voce-scelta"
            >Menu <span class="valore">{{ disposizioneCorrente().etichetta }}</span></span
          >
        </button>
      }
      <mat-divider />
      <a mat-menu-item routerLink="/profilo"><mat-icon>person</mat-icon>Profilo</a>
      <a mat-menu-item [href]="auth.accountUrl()" target="_blank" rel="noopener">
        <mat-icon>manage_accounts</mat-icon>Account e password
      </a>
      @if (!desktop) {
        <a mat-menu-item routerLink="/app-desktop"
          ><mat-icon>devices</mat-icon>App per Windows e Android</a
        >
      }
      <a mat-menu-item routerLink="/privacy"><mat-icon>policy</mat-icon>Privacy e cookie</a>
      <mat-divider />
      <button mat-menu-item type="button" (click)="logout.logout()" data-testid="logout">
        <mat-icon>logout</mat-icon>Esci
      </button>
    </mat-menu>

    <mat-menu #menuTema="matMenu">
      @for (t of temi; track t.tema) {
        <button
          mat-menu-item
          type="button"
          role="menuitemradio"
          [attr.aria-checked]="tema.tema() === t.tema"
          (click)="tema.set(t.tema)"
          [attr.data-testid]="'tema-' + t.tema"
        >
          <mat-icon>{{ t.icon }}</mat-icon>
          <span class="scelta">
            <span>{{ t.label }}</span>
            <!-- Dentro uno span: un mat-icon diretto finirebbe al posto dell'icona iniziale. -->
            @if (tema.tema() === t.tema) {
              <mat-icon class="check" aria-hidden="true">check</mat-icon>
            }
          </span>
        </button>
      }
    </mat-menu>

    <mat-menu #menuDisposizione="matMenu">
      @for (d of disposizioni; track d.valore) {
        <button
          mat-menu-item
          type="button"
          role="menuitemradio"
          [attr.aria-checked]="layout.disposizione() === d.valore"
          (click)="layout.scegli(d.valore)"
          [attr.data-testid]="'layout-' + d.valore"
        >
          <mat-icon>{{ d.icona }}</mat-icon>
          <span class="scelta">
            <span class="disposizione">
              <span>{{ d.etichetta }}</span>
              <span class="aiuto">{{ d.aiuto }}</span>
            </span>
            @if (layout.disposizione() === d.valore) {
              <mat-icon class="check" aria-hidden="true">check</mat-icon>
            }
          </span>
        </button>
      }
    </mat-menu>
  `,
  styles: `
    :host {
      display: inline-flex;
    }
    .user-text {
      display: inline-flex;
      flex-direction: column;
      align-items: flex-start;
      margin-left: 4px;
      line-height: 1.15;
      text-align: left;
    }
    .user-name,
    .user-role {
      max-width: 220px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .user-role {
      font: var(--mat-sys-label-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .intestazione {
      display: flex;
      flex-direction: column;
      gap: 2px;
      max-width: 280px;
      padding: 8px 16px 12px;
      overflow-wrap: anywhere;
    }
    .muted {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .azienda {
      display: flex;
      align-items: center;
      gap: 6px;
      margin-top: 6px;
      font: var(--mat-sys-label-large);
      color: var(--mat-sys-on-surface-variant);
    }
    .azienda mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
    .voce-scelta {
      display: inline-flex;
      gap: 12px;
      min-width: 168px;
      justify-content: space-between;
    }
    .valore {
      color: var(--mat-sys-on-surface-variant);
    }
    .disposizione {
      display: inline-flex;
      flex-direction: column;
      line-height: 1.25;
      padding: 6px 0;
    }
    .aiuto {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .scelta {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      min-width: 200px;
    }
    .check {
      margin: 0;
      color: var(--mat-sys-primary);
    }
  `,
})
export class MenuProfiloComponent {
  readonly auth = inject(AutenticazioneService);
  readonly logout = inject(LogoutService);
  protected readonly profilo = inject(ProfiloService);
  protected readonly tema = inject(TemaService);
  protected readonly layout = inject(LayoutService);
  private readonly dialog = inject(MatDialog);
  /** Nell'app installata (desktop o Android) non si propone di scaricarla. */
  protected readonly desktop = isPackagedDesktopApp();
  protected readonly temi = TEMI;
  protected readonly disposizioni = DISPOSIZIONI;

  /** Sul telefono: pulsante tondo e niente scelta della disposizione (il menu è sempre a scomparsa). */
  readonly compatto = input(false);

  protected readonly nome = computed(
    () => this.profilo.me()?.name ?? this.profilo.me()?.username ?? '',
  );
  protected readonly ruoli = computed(() =>
    (this.profilo.me()?.roles ?? []).map((r) => ROLE_LABELS[r] ?? r).join(', '),
  );
  protected readonly azienda = computed(() => this.profilo.me()?.tenant?.name ?? '');
  protected readonly temaCorrente = computed(
    () => TEMI.find((t) => t.tema === this.tema.tema()) ?? TEMI[2],
  );
  protected readonly disposizioneCorrente = computed(
    () => DISPOSIZIONI.find((d) => d.valore === this.layout.disposizione()) ?? DISPOSIZIONI[0],
  );

  apriDatiAzienda(): void {
    this.dialog.open(DatiAziendaDialog, { maxWidth: '95vw' });
  }
}
