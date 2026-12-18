import { Component, OnInit, computed, inject, signal, viewChild } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { firstValueFrom } from 'rxjs';
import { AllegatiService } from '../../core/allegati/allegati.service';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { AvvisiService } from '../../shared/avvisi';
import { openConfirm } from '../../shared/dialogo-conferma';
import {
  CellaElenco,
  ColonnaElenco,
  ElencoComponent,
  FiltroElenco,
} from '../../shared/elenco/elenco.component';
import { euro } from '../../shared/euro';
import { AttrezzatureService } from '../attrezzature/attrezzature.service';
import {
  DatiDialogoFattura,
  EsitoDialogoFattura,
  FatturaDialog,
  MezzoScelta,
} from './fattura.dialog';
import { FatturaManutenzione, TIPI_INTERVENTO, etichettaTipo } from './fatture.model';
import { FattureManutenzioneService } from './fatture.service';

/**
 * Fatture di manutenzione dei mezzi (voce 1.16e): una riga per fattura, con i mezzi e i tipi di intervento che
 * contiene. «Carica fattura» apre la finestra con la lettura dell'IA; il costo di ogni riga finisce nella scheda del
 * suo mezzo e, se collegata, chiude la segnalazione di guasto.
 */
@Component({
  selector: 'app-fatture-manutenzione',
  imports: [MatButtonModule, MatIconModule, CellaElenco, ElencoComponent],
  template: `
    <div class="page largo">
      <div class="page-header">
        <h1>Fatture manutenzioni</h1>
        <span class="subtitle">{{ sottotitolo() }}</span>
        <span class="spacer"></span>
        @if (modifica()) {
          <button mat-flat-button type="button" (click)="apri(null)" data-testid="fattura-nuova">
            <mat-icon>upload_file</mat-icon>Carica fattura
          </button>
        }
      </div>

      @if (offline()) {
        <p class="avviso" role="status">
          <mat-icon aria-hidden="true">cloud_off</mat-icon>Server non raggiungibile: vedi le fatture
          salvate sul dispositivo.
        </p>
      }

      @if (!caricamento() && fatture().length === 0) {
        <section class="vuoto">
          <mat-icon aria-hidden="true">receipt_long</mat-icon>
          <h2>Nessuna fattura di manutenzione</h2>
          <p>
            Carica la fattura dell'officina: l'IA legge fornitore, data e una riga per mezzo, e il
            costo finisce nella scheda di ogni mezzo.
          </p>
          @if (modifica()) {
            <button mat-flat-button type="button" (click)="apri(null)">
              <mat-icon>upload_file</mat-icon>Carica la prima fattura
            </button>
          }
        </section>
      } @else {
        @if (visibili().length > 0) {
          <p class="riepilogo">
            <span class="sotto">Imponibile delle fatture mostrate</span>
            <strong class="num">{{ euro(totaleVisibili()) }}</strong>
          </p>
        }
        <app-elenco
          [righe]="fatture()"
          [colonne]="colonne"
          [filtri]="filtri"
          etichettaFiltri="Filtra per tipo di intervento"
          [cerca]="cerca"
          segnapostoRicerca="Cerca fornitore, numero, mezzo o intervento"
          descrizione="Fatture di manutenzione: una riga per fattura. Invio apre la fattura."
          [nomi]="['fattura', 'fatture']"
          [etichettaRiga]="nome"
          [caricamento]="caricamento()"
          (apri)="apri($event.riga)"
        >
          <ng-template appCella="data" [appCellaRighe]="fatture()" let-f>
            <span class="num">{{ data(f.invoiceDate) }}</span>
          </ng-template>

          <ng-template appCella="fornitore" [appCellaRighe]="fatture()" let-f>
            <span class="col">
              <span class="titolo">{{ f.supplierName }}</span>
              <span class="sotto">{{
                f.invoiceNumber ? 'n. ' + f.invoiceNumber : 'Senza numero'
              }}</span>
            </span>
          </ng-template>

          <ng-template appCella="mezzi" [appCellaRighe]="fatture()" let-f>
            <span class="col">
              <span>{{ mezziDi(f) }}</span>
              <span class="tipi">
                @for (t of tipiDi(f); track t) {
                  <span class="chip">{{ etichettaTipo(t) }}</span>
                }
              </span>
            </span>
          </ng-template>

          <ng-template appCella="totale" [appCellaRighe]="fatture()" let-f>
            <span class="num">{{ euro(f.total) }}</span>
          </ng-template>
        </app-elenco>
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
    .riepilogo {
      display: flex;
      align-items: baseline;
      gap: 12px;
      margin: 0 0 12px;
    }
    .riepilogo strong {
      font: var(--mat-sys-title-large);
    }
    .col {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
      padding: 4px 0;
    }
    .titolo {
      font: var(--mat-sys-title-small);
      overflow-wrap: anywhere;
    }
    .sotto {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .tipi {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
    }
    .chip {
      padding: 0 8px;
      border-radius: var(--mat-sys-corner-full);
      font: var(--mat-sys-label-small);
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
      white-space: nowrap;
    }
    .num {
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
  `,
})
export class FattureManutenzionePage implements OnInit {
  private readonly service = inject(FattureManutenzioneService);
  private readonly attrezzature = inject(AttrezzatureService);
  private readonly allegati = inject(AllegatiService);
  private readonly profilo = inject(ProfiloService);
  private readonly dialog = inject(MatDialog);
  private readonly avvisi = inject(AvvisiService);

  protected readonly euro = euro;
  protected readonly etichettaTipo = etichettaTipo;
  protected readonly fatture = signal<FatturaManutenzione[]>([]);
  private readonly mezzi = signal<MezzoScelta[]>([]);
  protected readonly offline = signal(false);
  protected readonly caricamento = signal(true);
  protected readonly modifica = computed(() =>
    this.profilo.permissions().has('fornitori-fatture:edit'),
  );

  private readonly elenco = viewChild<ElencoComponent<FatturaManutenzione>>(ElencoComponent);
  protected readonly visibili = computed(() => this.elenco()?.visibili() ?? this.fatture());
  protected readonly totaleVisibili = computed(
    () => Math.round(this.visibili().reduce((s, f) => s + f.total, 0) * 100) / 100,
  );

  private readonly nomiMezzi = computed(
    () => new Map(this.mezzi().map((m) => [m.id, m.serial ? `${m.name} · ${m.serial}` : m.name])),
  );

  protected readonly filtri: FiltroElenco<FatturaManutenzione>[] = [
    { chiave: '', etichetta: 'Tutte', prova: () => true },
    ...TIPI_INTERVENTO.map((t) => ({
      chiave: t.valore,
      etichetta: t.etichetta,
      prova: (f: FatturaManutenzione) => f.lines.some((r) => r.kind === t.valore),
    })),
  ];

  protected readonly colonne: ColonnaElenco<FatturaManutenzione>[] = [
    { chiave: 'data', etichetta: 'Data', ordina: (f) => f.invoiceDate },
    { chiave: 'fornitore', etichetta: 'Fornitore', ordina: (f) => f.supplierName },
    { chiave: 'mezzi', etichetta: 'Mezzi e interventi' },
    { chiave: 'totale', etichetta: 'Imponibile', numerica: true, ordina: (f) => f.total },
  ];

  protected readonly cerca = (f: FatturaManutenzione, testo: string): boolean =>
    [f.supplierName, f.invoiceNumber ?? '', this.mezziDi(f), ...f.lines.map((r) => r.description)]
      .join(' ')
      .toLocaleLowerCase('it')
      .includes(testo.toLocaleLowerCase('it'));
  protected readonly nome = (f: FatturaManutenzione): string =>
    `${f.supplierName} ${f.invoiceNumber ?? ''} del ${this.data(f.invoiceDate)}`;

  protected readonly sottotitolo = computed(() => {
    const n = this.fatture().length;
    return n === 1 ? '1 fattura' : `${n} fatture`;
  });

  async ngOnInit(): Promise<void> {
    await this.carica();
    const r = await this.attrezzature.load().catch(() => ({ attrezzature: [], offline: true }));
    this.mezzi.set(
      r.attrezzature
        .filter((a) => !a.soldOn)
        .map((a) => ({ id: a.id, name: a.name, serial: a.serial, origin: a.origin }))
        .sort((a, b) => a.name.localeCompare(b.name, 'it')),
    );
  }

  private async carica(): Promise<void> {
    const r = await this.service.load();
    this.fatture.set(r.fatture);
    this.offline.set(r.offline);
    this.caricamento.set(false);
  }

  protected mezziDi(f: FatturaManutenzione): string {
    const nomi = [...new Set(f.lines.map((r) => this.nomiMezzi().get(r.equipmentId) ?? 'Mezzo'))];
    return nomi.length > 2
      ? `${nomi.slice(0, 2).join(', ')} e altri ${nomi.length - 2}`
      : nomi.join(', ');
  }

  protected tipiDi(f: FatturaManutenzione): string[] {
    return [...new Set(f.lines.map((r) => r.kind))];
  }

  protected data(iso: string): string {
    return new Date(`${iso}T00:00:00`).toLocaleDateString('it-IT');
  }

  /** «Carica fattura» (`null`) o una fattura esistente. */
  protected async apri(f: FatturaManutenzione | null): Promise<void> {
    const modifica = this.modifica();
    const segnalazioni = modifica ? await this.service.segnalazioniAperte() : [];
    // Un mezzo venduto resta nella lista se la fattura già lo usa.
    const usati = new Set(f?.lines.map((r) => r.equipmentId) ?? []);
    const esito = await firstValueFrom(
      this.dialog
        .open<FatturaDialog, DatiDialogoFattura, EsitoDialogoFattura>(FatturaDialog, {
          data: {
            fattura: f,
            mezzi: this.mezzi().length ? this.mezzi() : [...usati].map(sconosciuto),
            segnalazioni,
            modifica,
          },
          width: '880px',
          maxWidth: '96vw',
          autoFocus: false,
        })
        .afterClosed(),
    );
    if (!esito) return;
    if (esito.azione === 'elimina' && f) {
      const ok = await openConfirm(this.dialog, {
        title: 'Eliminare la fattura?',
        message:
          'Il costo non comparirà più nelle schede dei mezzi. Le segnalazioni già chiuse restano chiuse.',
        confirm: 'Elimina',
      });
      if (!ok) return;
      await this.service.remove(f);
      this.avvisi.avvisa('Fattura eliminata');
    } else if (esito.azione === 'salva') {
      await this.service.save(esito.id, esito.dati, !!f);
      if (esito.file) {
        try {
          await this.allegati.add('equipment_maintenance_invoices', esito.id, esito.file);
        } catch {
          this.avvisi.avvisa(
            'Fattura salvata, ma il file non è stato allegato: riprova dalla fattura.',
          );
          await this.carica();
          return;
        }
      }
      this.avvisi.avvisa('Fattura salvata');
    }
    await this.carica();
  }
}

function sconosciuto(id: string): MezzoScelta {
  return { id, name: 'Mezzo', serial: null, origin: 'owned' };
}
