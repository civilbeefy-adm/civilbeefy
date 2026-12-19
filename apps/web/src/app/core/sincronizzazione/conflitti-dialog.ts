import { Component, OnInit, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { OutboxEntry } from '../../db/db-locale';
import { SincronizzazioneService } from './sincronizzazione.service';

/**
 * Nome leggibile delle entità che controllano la versione (le altre mostrano il nome tecnico).
 * Una nuova entità con controllo di versione si aggiunge qui, es. `{ 'order-lines': 'Riga d'ordine' }`.
 */
const ENTITA: Record<string, string> = {
  'equipment-assignments': "Carico di un'attrezzatura sul cantiere",
};

/** Nome leggibile dei campi; quelli non elencati mostrano il nome tecnico. */
const CAMPI: Record<string, string> = {
  notes: 'Note',
};

/** Una riga del confronto: campo, valore scelto sul dispositivo e valore sul server. */
interface Differenza {
  campo: string;
  locale: string;
  server: string;
}

/** Una modifica in conflitto, pronta da mostrare. */
interface ConflittoVista {
  id: string;
  titolo: string;
  eliminazione: boolean;
  differenze: Differenza[];
  /** Modifica «da rivedere» (voce 1.16m): un altro è arrivato prima; qui il perché. */
  motivo?: string;
}

function mostra(value: unknown): string {
  return value === null || value === undefined || value === '' ? '—' : String(value);
}

/**
 * Conflitti di sincronizzazione (roadmap 1.5, ADR 0029): una modifica fatta sul dispositivo è
 * stata rifiutata perché nel frattempo qualcun altro ha cambiato lo stesso record. Per ognuna
 * l'utente vede i campi che differiscono e sceglie quale versione tenere. Le modifiche «da rivedere» (voce 1.16m:
 * un altro ha già preso la stessa risorsa, es. il mezzo è già su un altro cantiere) mostrano il motivo e si riprovano
 * o si lasciano perdere.
 */
@Component({
  selector: 'app-conflitti-dialog',
  imports: [MatButtonModule, MatDialogModule, MatIconModule],
  template: `
    <h2 mat-dialog-title>Modifiche da rivedere</h2>
    <mat-dialog-content>
      @for (c of conflitti(); track c.id) {
        <section class="conflitto" data-testid="conflitto">
          <h3>{{ c.titolo }}</h3>
          @if (c.motivo) {
            <p class="motivo">
              {{ c.motivo }}. Un altro è arrivato prima: la tua modifica è da rivedere.
            </p>
            <div class="azioni">
              <button mat-button (click)="rivedi(c.id, 'rinuncia')" data-testid="rinuncia">
                Rinuncia
              </button>
              <button mat-flat-button (click)="rivedi(c.id, 'riprova')" data-testid="riprova">
                Riprova
              </button>
            </div>
          } @else {
            <table>
              <thead>
                <tr>
                  <th></th>
                  <th>La tua modifica</th>
                  <th>Sul server</th>
                </tr>
              </thead>
              <tbody>
                @for (d of c.differenze; track d.campo) {
                  <tr>
                    <th scope="row">{{ d.campo }}</th>
                    <td>{{ d.locale }}</td>
                    <td>{{ d.server }}</td>
                  </tr>
                }
              </tbody>
            </table>
            <div class="azioni">
              <button mat-button (click)="scegli(c.id, 'server')" data-testid="usa-server">
                Usa quella del server
              </button>
              <button mat-flat-button (click)="scegli(c.id, 'locale')" data-testid="tieni-mia">
                Tieni la mia
              </button>
            </div>
          }
        </section>
      } @empty {
        <p>Nessuna modifica da rivedere.</p>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button mat-dialog-close>Chiudi</button>
    </mat-dialog-actions>
  `,
  styles: `
    .conflitto {
      margin-bottom: 16px;
    }
    table {
      border-collapse: collapse;
      width: 100%;
    }
    th,
    td {
      padding: 4px 8px;
      text-align: left;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .motivo {
      margin: 0;
      font: var(--mat-sys-body-medium);
    }
    .azioni {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
      margin-top: 8px;
    }
  `,
})
export class ConflittiDialog implements OnInit {
  private readonly sync = inject(SincronizzazioneService);
  readonly conflitti = signal<ConflittoVista[]>([]);

  async ngOnInit(): Promise<void> {
    await this.carica();
  }

  async scegli(id: string, scelta: 'locale' | 'server'): Promise<void> {
    await this.sync.risolviConflitto(id, scelta);
    await this.carica();
  }

  async rivedi(id: string, scelta: 'riprova' | 'rinuncia'): Promise<void> {
    await this.sync.rivedi(id, scelta);
    await this.carica();
  }

  private async carica(): Promise<void> {
    const entries = await this.sync.conflitti();
    this.conflitti.set(entries.map(vista));
  }
}

function vista(entry: OutboxEntry): ConflittoVista {
  if (entry.daRivedere) {
    return {
      id: entry.id,
      titolo: ENTITA[entry.entity] ?? entry.entity,
      eliminazione: false,
      differenze: [],
      motivo: entry.daRivedere.motivo,
    };
  }
  const locale = entry.payload as Record<string, unknown>;
  const server = entry.conflict?.server ?? {};
  const eliminazione = entry.operation === 'delete';
  const campi = eliminazione
    ? ['(cancellazione)']
    : Object.keys(locale).filter((k) => k !== 'id' && locale[k] !== server[k]);
  return {
    id: entry.id,
    titolo: ENTITA[entry.entity] ?? entry.entity,
    eliminazione,
    differenze: campi.map((k) => ({
      campo: CAMPI[k] ?? k,
      locale: eliminazione ? 'Cancella' : mostra(locale[k]),
      server: eliminazione ? 'Modificato da un altro utente' : mostra(server[k]),
    })),
  };
}
