import { Component, computed, inject, input } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatDividerModule } from '@angular/material/divider';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { AvvisiService } from '../../shared/avvisi';
import { ConflittiDialog } from './conflitti-dialog';
import { SincronizzazioneService } from './sincronizzazione.service';

/**
 * Stato mostrato dall'indicatore. I tre stati della voce 4.7a sono `allineato`, `coda` e `offline`;
 * `attenzione` è la variante di «da inviare» che chiede di fare qualcosa (conflitti o invio rifiutato).
 */
export type StatoSincronizzazione = 'allineato' | 'coda' | 'attenzione' | 'offline';

interface Vista {
  stato: StatoSincronizzazione;
  icona: string;
  /** Testo nel pulsante su PC. */
  etichetta: string;
  /** Testo nel pulsante sul telefono: il numero, oppure niente se basta l'icona. */
  breve: string;
  /** Nome accessibile e titolo del pannello. */
  frase: string;
}

function modifiche(n: number): string {
  return n === 1 ? '1 modifica' : `${n} modifiche`;
}

/**
 * Indicatore unico della sincronizzazione nella barra superiore (voce 4.7a, revisione UI M3): sostituisce
 * i pulsanti separati «conflitti» e «modifiche in coda». Dice a colpo d'occhio se ci sono modifiche non
 * inviate, con testo oltre al colore, e apre un pannello con il dettaglio e le azioni (invia adesso,
 * risolvi i conflitti). Le voci ritardate della outbox (`nonPrimaDi`, cancellazioni ancora annullabili)
 * contano come «da inviare» e non come un problema.
 */
@Component({
  selector: 'app-indicatore-sincronizzazione',
  imports: [MatButtonModule, MatDividerModule, MatIconModule, MatMenuModule],
  template: `
    @let v = vista();
    <button
      mat-button
      type="button"
      class="indicatore"
      [attr.data-stato]="v.stato"
      [class.compatto]="compatto()"
      [matMenuTriggerFor]="pannello"
      data-testid="sincronizzazione"
    >
      <mat-icon aria-hidden="true">{{ v.icona }}</mat-icon>
      <!-- Il nome accessibile parte dal testo visibile (WCAG 2.5.3) e lo completa per chi non vede l'icona. -->
      @if (compatto() ? v.breve : v.etichetta; as testo) {
        <span class="testo">{{ testo }}</span>
      }
      <span class="cdk-visually-hidden">, sincronizzazione: {{ v.frase }}</span>
    </button>
    <!-- Annuncia solo il cambio di stato, non ogni variazione del numero. -->
    <span class="cdk-visually-hidden" role="status" aria-atomic="true">{{ annuncio() }}</span>

    <mat-menu #pannello="matMenu" xPosition="before" class="pannello-sincronizzazione">
      <div class="dettaglio" data-testid="sincronizzazione-dettaglio">
        <p class="titolo" [attr.data-stato]="v.stato">
          <mat-icon aria-hidden="true">{{ v.icona }}</mat-icon>{{ v.frase }}
        </p>
        <p class="nota">{{ spiegazione() }}</p>
        @if (sync.esitoInvio(); as esito) {
          <p class="nota esito" data-testid="sincronizzazione-esito">{{ esito }}</p>
        }
      </div>
      @if (sync.conflicts() > 0 || puoiInviare()) {
        <mat-divider />
      }
      @if (sync.conflicts() > 0) {
        <button mat-menu-item type="button" (click)="apriConflitti()" data-testid="conflicts">
          <mat-icon>rule</mat-icon>Risolvi
          {{ sync.conflicts() === 1 ? 'il conflitto' : 'i conflitti' }}
        </button>
      }
      @if (puoiInviare()) {
        <button mat-menu-item type="button" (click)="inviaAdesso()" data-testid="invia-adesso">
          <mat-icon>cloud_upload</mat-icon>Invia adesso
        </button>
      }
    </mat-menu>
  `,
  styles: `
    :host {
      display: inline-flex;
    }
    .indicatore {
      --mat-button-text-horizontal-padding: 12px;
      --mat-button-text-icon-spacing: 6px;
      --mat-button-text-icon-offset: -2px;
      height: 36px;
      border-radius: var(--mat-sys-corner-full);
      font: var(--mat-sys-label-large);
      white-space: nowrap;
      /*
       * Dentro mat-toolbar Material colora i pulsanti con --mat-toolbar-container-text-color (selettore più
       * specifico del nostro): ogni stato imposta --colore-stato e lo si passa a entrambi.
       */
      --mat-toolbar-container-text-color: var(--colore-stato);
      color: var(--colore-stato);
    }
    .indicatore.compatto {
      --mat-button-text-horizontal-padding: 8px;
      min-width: 40px;
    }
    .indicatore mat-icon {
      font-size: 20px;
      width: 20px;
      height: 20px;
    }
    /* Allineato: discreto, l'icona dice «salvato» e il testo lo conferma. */
    .indicatore[data-stato='allineato'] {
      --colore-stato: var(--mat-sys-on-surface-variant);
    }
    .indicatore[data-stato='allineato'] mat-icon {
      color: var(--app-success);
    }
    /* Da inviare: tonale e neutro. Non è un errore: le modifiche partono da sole. */
    .indicatore[data-stato='coda'] {
      --colore-stato: var(--mat-sys-on-secondary-container);
      background: var(--mat-sys-secondary-container);
    }
    /* Serve una scelta o un intervento: conflitti, sessione scaduta, invio rifiutato. */
    .indicatore[data-stato='attenzione'] {
      --colore-stato: var(--app-on-warning-container);
      background: var(--app-warning-container);
    }
    /* Offline: superficie inversa, si distingue da tutto il resto della barra. */
    .indicatore[data-stato='offline'] {
      --colore-stato: var(--mat-sys-inverse-on-surface);
      background: var(--mat-sys-inverse-surface);
    }
    .dettaglio {
      width: 300px;
      max-width: 100%;
      box-sizing: border-box;
      padding: 8px 16px 12px;
    }
    .titolo {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 0 0 6px;
      font: var(--mat-sys-title-small);
      color: var(--mat-sys-on-surface);
    }
    .titolo mat-icon {
      font-size: 20px;
      width: 20px;
      height: 20px;
      color: var(--mat-sys-on-surface-variant);
    }
    .titolo[data-stato='allineato'] mat-icon {
      color: var(--app-success);
    }
    .titolo[data-stato='attenzione'] mat-icon {
      color: var(--app-warning);
    }
    .nota {
      margin: 0;
      font: var(--mat-sys-body-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .esito {
      margin-top: 8px;
      color: var(--mat-sys-on-surface);
    }
  `,
})
export class IndicatoreSincronizzazioneComponent {
  protected readonly sync = inject(SincronizzazioneService);
  private readonly dialog = inject(MatDialog);
  private readonly avvisi = inject(AvvisiService);

  /** Sul telefono il pulsante mostra solo icona e numero. */
  readonly compatto = input(false);

  protected readonly vista = computed<Vista>(() => {
    const n = this.sync.pending();
    const conflitti = this.sync.conflicts();
    if (!this.sync.online()) {
      return {
        stato: 'offline',
        icona: 'cloud_off',
        etichetta: n > 0 ? `Offline, ${n} da inviare` : 'Offline',
        breve: n > 0 ? String(n) : '',
        frase: n > 0 ? `sei offline, ${modifiche(n)} da inviare` : 'sei offline',
      };
    }
    if (conflitti > 0) {
      return {
        stato: 'attenzione',
        icona: 'warning',
        etichetta: `${conflitti} da risolvere`,
        breve: String(conflitti),
        frase: `${modifiche(conflitti)} in conflitto da risolvere`,
      };
    }
    if (n > 0 && this.sync.esitoInvio()) {
      return {
        stato: 'attenzione',
        icona: 'cloud_sync',
        etichetta: `${n} non inviate`,
        breve: String(n),
        frase: `${modifiche(n)} non ${n === 1 ? 'inviata' : 'inviate'}`,
      };
    }
    if (n > 0) {
      return {
        stato: 'coda',
        icona: 'cloud_upload',
        etichetta: `${n} da inviare`,
        breve: String(n),
        frase: `${modifiche(n)} da inviare`,
      };
    }
    return {
      stato: 'allineato',
      icona: 'cloud_done',
      etichetta: 'Tutto salvato',
      breve: '',
      frase: 'tutto salvato sul server',
    };
  });

  protected readonly annuncio = computed(
    () =>
      ({
        allineato: 'Tutto salvato sul server',
        coda: 'Modifiche in attesa di invio',
        attenzione: 'Sincronizzazione: serve il tuo intervento',
        offline: 'Sei offline: le modifiche restano sul dispositivo',
      })[this.vista().stato],
  );

  protected readonly spiegazione = computed(() => {
    switch (this.vista().stato) {
      case 'offline':
        return 'Continua pure: quello che salvi resta sul dispositivo e parte da solo quando torna la rete.';
      case 'attenzione':
        return this.sync.conflicts() > 0
          ? 'Qualcun altro ha cambiato gli stessi dati: scegli quale versione tenere. Le altre modifiche partono comunque.'
          : 'Le modifiche restano sul dispositivo finché non si risolve il problema qui sotto.';
      case 'coda':
        return 'Le modifiche partono da sole. Quelle appena cancellate aspettano qualche secondo, per poterle annullare.';
      default:
        return 'Le modifiche fatte senza rete restano sul dispositivo e partono da sole.';
    }
  });

  protected readonly puoiInviare = computed(
    () => this.sync.online() && this.sync.pending() > this.sync.conflicts(),
  );

  apriConflitti(): void {
    this.dialog.open(ConflittiDialog, { width: '640px', maxWidth: '95vw' });
  }

  /** Riprova subito l'invio e dice com'è andata. */
  async inviaAdesso(): Promise<void> {
    const inviate = await this.sync.flush();
    await this.sync.pullChanges();
    const messaggio =
      this.sync.esitoInvio() ??
      (this.sync.pending() === 0
        ? 'Tutto salvato sul server'
        : inviate > 0
          ? `${inviate === 1 ? 'Inviata' : 'Inviate'} ${modifiche(inviate)}, le altre partono tra poco`
          : 'Le modifiche rimaste partono tra poco');
    this.avvisi.avvisa(messaggio);
  }
}
