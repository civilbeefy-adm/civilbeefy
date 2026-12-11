import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Router, RouterLink } from '@angular/router';
import { AllegatoNonAmmessoError, TIPI_AMMESSI } from '../../core/allegati/allegati.service';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { Cantiere, CantieriService } from '../cantieri/cantieri.service';
import { Ddt, DdtService, StatoDdt } from './materiali.service';

const FORMATO_GIORNO = new Intl.DateTimeFormat('it-IT', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

/**
 * DDT (voce 1.14a) per chi controlla e conferma: «Da controllare» in evidenza, filtri per cantiere, stato e testo,
 * «Fotografa il DDT» (il capocantiere carica e conferma in un passo) e «DDT senza foto».
 */
@Component({
  selector: 'app-ddt',
  imports: [
    FormsModule,
    RouterLink,
    MatButtonModule,
    MatButtonToggleModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
  ],
  template: `
    <div class="page">
      <div class="page-header">
        <h1>DDT</h1>
        <span class="spacer"></span>
        @if (gestisce()) {
          <input
            #camera
            hidden
            type="file"
            accept="image/*"
            capture="environment"
            (change)="fotografa($event)"
          />
          <input
            #file
            hidden
            type="file"
            multiple
            [accept]="accetta"
            (change)="fotografa($event)"
          />
          <button mat-stroked-button type="button" (click)="file.click()">
            <mat-icon>upload_file</mat-icon>Foto o PDF
          </button>
          <a
            mat-stroked-button
            routerLink="/materiali/ddt/nuovo"
            [queryParams]="{ cantiere: siteId() }"
          >
            <mat-icon>edit_note</mat-icon>DDT senza foto
          </a>
          <button
            mat-flat-button
            type="button"
            (click)="camera.click()"
            [disabled]="!siteId() && cantieri().length !== 1"
          >
            <mat-icon>photo_camera</mat-icon>Fotografa il DDT
          </button>
        }
      </div>

      <div class="filtri">
        <mat-form-field subscriptSizing="dynamic" class="cantiere">
          <mat-label>Cantiere</mat-label>
          <mat-select [ngModel]="siteId()" (ngModelChange)="siteId.set($event); carica()">
            <mat-option [value]="null">Tutti i cantieri</mat-option>
            @for (c of cantieri(); track c.id) {
              <mat-option [value]="c.id">{{ c.code ? c.code + ' · ' : '' }}{{ c.name }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
        <mat-button-toggle-group
          [ngModel]="stato()"
          (ngModelChange)="stato.set($event); carica()"
          aria-label="Stato"
          hideSingleSelectionIndicator
        >
          <mat-button-toggle value="to_review">Da controllare</mat-button-toggle>
          <mat-button-toggle value="confirmed">Confermati</mat-button-toggle>
          <mat-button-toggle [value]="null">Tutti</mat-button-toggle>
        </mat-button-toggle-group>
        <mat-form-field subscriptSizing="dynamic" class="cerca">
          <mat-label>Cerca fornitore o numero</mat-label>
          <mat-icon matIconPrefix>search</mat-icon>
          <input matInput [ngModel]="q()" (ngModelChange)="cerca($event)" />
        </mat-form-field>
        @if (siteId() || stato() !== 'to_review' || q()) {
          <button mat-button type="button" (click)="togliFiltri()">Togli i filtri</button>
        }
      </div>

      @if (offline()) {
        <p class="avviso" role="status">
          <mat-icon aria-hidden="true">cloud_off</mat-icon>Server non raggiungibile: vedi i DDT
          salvati sul dispositivo.
        </p>
      }
      @if (errore()) {
        <p class="errore" role="alert">{{ errore() }}</p>
      }

      @if (caricamento()) {
        <div class="scheletro" aria-busy="true" aria-label="Caricamento dei DDT"></div>
      } @else if (elenco().length === 0) {
        <section class="vuoto">
          <mat-icon aria-hidden="true">{{
            stato() === 'to_review' ? 'task_alt' : 'receipt_long'
          }}</mat-icon>
          <h2>{{ stato() === 'to_review' ? 'Nessun DDT da controllare' : 'Nessun DDT' }}</h2>
          <p>
            {{
              stato() === 'to_review'
                ? 'Quando qualcuno fotografa un DDT in cantiere, lo trovi qui da controllare.'
                : 'Prova a cambiare i filtri.'
            }}
          </p>
        </section>
      } @else {
        <ul class="elenco" data-testid="ddt-elenco">
          @for (d of elenco(); track d.id) {
            <li>
              <a class="voce" [routerLink]="['/materiali/ddt', d.id]">
                <span class="icona" [class.confermato]="d.status === 'confirmed'">
                  <mat-icon aria-hidden="true">{{
                    d.status === 'confirmed' ? 'inventory' : 'receipt_long'
                  }}</mat-icon>
                </span>
                <span class="testo">
                  <strong
                    >{{ d.supplierName || 'Fornitore da leggere'
                    }}{{ d.number ? ' · n. ' + d.number : '' }}</strong
                  >
                  <span class="sotto">
                    {{ nomeCantiere(d.siteId) }} ·
                    {{ d.noteDate ? giorno(d.noteDate) : 'caricato il ' + giorno(d.createdAt) }}
                    @if (d.uploadedByName) {
                      · da {{ d.uploadedByName }}
                    }
                  </span>
                </span>
                <span class="righe"
                  >{{ d.lines.length }} {{ d.lines.length === 1 ? 'riga' : 'righe' }}</span
                >
                @if (d.duplicates > 0) {
                  <span class="chip doppione"
                    ><mat-icon aria-hidden="true">content_copy</mat-icon>Doppione?</span
                  >
                }
                <span class="chip" [class.confermato]="d.status === 'confirmed'">
                  {{ d.status === 'confirmed' ? 'Confermato' : 'Da controllare' }}
                </span>
                <mat-icon class="vai" aria-hidden="true">chevron_right</mat-icon>
              </a>
            </li>
          }
        </ul>
      }
    </div>
  `,
  styles: `
    .spacer {
      flex: 1;
    }
    .page-header {
      flex-wrap: wrap;
      gap: 8px;
    }
    .filtri {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px;
      margin-bottom: 16px;
    }
    .cantiere {
      width: 260px;
    }
    .cerca {
      width: 260px;
    }
    .avviso {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 12px 16px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface-container-high);
    }
    .errore {
      color: var(--mat-sys-error);
    }
    .scheletro {
      height: 320px;
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface-container);
    }
    .vuoto {
      text-align: center;
      padding: 48px 16px;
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
    .elenco {
      list-style: none;
      padding: 0;
      margin: 0;
      max-width: 1100px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
      overflow: hidden;
    }
    .elenco li + li {
      border-top: 1px solid var(--mat-sys-outline-variant);
    }
    .voce {
      display: flex;
      align-items: center;
      gap: 12px;
      min-height: 68px;
      padding: 8px 16px;
      color: inherit;
      text-decoration: none;
      background: var(--mat-sys-surface);
    }
    .voce:hover {
      background: var(--mat-sys-surface-container-low);
    }
    .icona {
      display: grid;
      place-items: center;
      width: 40px;
      height: 40px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
    }
    .icona.confermato {
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .testo {
      display: flex;
      flex-direction: column;
      flex: 1;
      min-width: 0;
    }
    .testo strong {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .sotto,
    .righe {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .righe {
      white-space: nowrap;
    }
    .chip {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 10px;
      border-radius: var(--mat-sys-corner-full);
      font: var(--mat-sys-label-medium);
      white-space: nowrap;
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
    }
    .chip.confermato {
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .chip.doppione {
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
    .chip mat-icon {
      font-size: 14px;
      width: 14px;
      height: 14px;
    }
    .vai {
      color: var(--mat-sys-on-surface-variant);
    }
    @media (max-width: 600px) {
      .cantiere,
      .cerca {
        width: 100%;
      }
      .righe {
        display: none;
      }
    }
  `,
})
export class DdtPage implements OnInit {
  private readonly service = inject(DdtService);
  private readonly cantieriService = inject(CantieriService);
  private readonly profilo = inject(ProfiloService);
  private readonly router = inject(Router);
  private readonly snack = inject(MatSnackBar);

  protected readonly accetta = TIPI_AMMESSI.join(',');
  protected readonly cantieri = signal<Cantiere[]>([]);
  protected readonly siteId = signal<string | null>(null);
  protected readonly stato = signal<StatoDdt | null>('to_review');
  protected readonly q = signal('');
  protected readonly elenco = signal<Ddt[]>([]);
  protected readonly offline = signal(false);
  protected readonly caricamento = signal(true);
  protected readonly errore = signal<string | null>(null);
  protected readonly gestisce = computed(() =>
    this.profilo.permissions().has('materiali-ddt:edit'),
  );

  private readonly nomi = computed(() => new Map(this.cantieri().map((c) => [c.id, c.name])));
  private attesa: ReturnType<typeof setTimeout> | undefined;

  async ngOnInit(): Promise<void> {
    this.cantieri.set(await this.cantieriService.load().catch(() => [] as Cantiere[]));
    await this.carica();
  }

  protected async carica(): Promise<void> {
    const r = await this.service.elenco({
      siteId: this.siteId(),
      status: this.stato(),
      q: this.q(),
    });
    this.elenco.set(r.ddt);
    this.offline.set(r.offline);
    this.caricamento.set(false);
  }

  protected cerca(testo: string): void {
    this.q.set(testo);
    clearTimeout(this.attesa);
    this.attesa = setTimeout(() => void this.carica(), 300);
  }

  protected togliFiltri(): void {
    this.siteId.set(null);
    this.stato.set('to_review');
    this.q.set('');
    void this.carica();
  }

  /** Il capocantiere fotografa: il DDT si crea subito con le foto e si apre la scheda per controllarlo. */
  protected async fotografa(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = Array.from(input.files ?? []);
    input.value = '';
    const siteId = this.siteId() ?? (this.cantieri().length === 1 ? this.cantieri()[0].id : null);
    if (file.length === 0) return;
    if (!siteId) {
      this.snack.open('Scegli prima il cantiere', undefined, { duration: 4000 });
      return;
    }
    try {
      const d = await this.service.carica(siteId, null, file);
      await this.router.navigate(['/materiali/ddt', d.id]);
    } catch (e) {
      this.errore.set(
        e instanceof AllegatoNonAmmessoError ? e.message : 'Non è stato possibile salvare il DDT.',
      );
    }
  }

  protected nomeCantiere(id: string): string {
    return this.nomi().get(id) ?? 'Cantiere';
  }

  protected giorno(iso: string): string {
    return FORMATO_GIORNO.format(new Date(iso.length === 10 ? iso + 'T12:00:00' : iso));
  }
}
