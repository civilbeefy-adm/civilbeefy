import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { RouterLink } from '@angular/router';
import {
  AllegatoNonAmmessoError,
  TIPI_AMMESSI,
  tipoDelFile,
} from '../../core/allegati/allegati.service';
import { Cantiere, CantieriService } from '../cantieri/cantieri.service';
import { Ddt, DdtService, ETICHETTE_STATO_DDT, StatoInvio } from './materiali.service';

const FORMATO_CARICATO = new Intl.DateTimeFormat('it-IT', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

/** Pagina scelta per il DDT in preparazione: anteprima sul dispositivo, prima dell'invio. */
interface Pagina {
  file: File;
  anteprima: string | null;
}

/**
 * «Carica DDT» (voce 1.14a), pensata per il telefono di chi scarica il materiale: fotografa il DDT (anche più pagine,
 * o un PDF), sceglie il cantiere e invia. Funziona senza rete: DDT e foto partono da soli quando c'è campo. Le righe
 * le controlla il capocantiere (decisione di Alex).
 */
@Component({
  selector: 'app-carica-ddt',
  imports: [
    FormsModule,
    RouterLink,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
  ],
  template: `
    <div class="page">
      <div class="page-header">
        <h1>Carica DDT</h1>
      </div>

      <section class="scatto" aria-labelledby="t-scatto">
        <h2 id="t-scatto" class="visually-hidden">Nuovo DDT</h2>
        <input
          #camera
          hidden
          type="file"
          accept="image/*"
          capture="environment"
          (change)="aggiungi($event)"
          data-testid="ddt-camera"
        />
        <input #file hidden type="file" multiple [accept]="accetta" (change)="aggiungi($event)" />

        @if (pagine().length === 0) {
          <button
            type="button"
            class="fotografa"
            (click)="camera.click()"
            data-testid="ddt-fotografa"
          >
            <mat-icon aria-hidden="true">photo_camera</mat-icon>
            <span class="fotografa-titolo">Fotografa il DDT</span>
            <span class="fotografa-sotto">Inquadra tutto il foglio, anche più pagine</span>
          </button>
          <button mat-button type="button" class="pdf" (click)="file.click()">
            <mat-icon>attach_file</mat-icon>Scegli una foto o un PDF
          </button>
        } @else {
          <ul class="pagine" aria-label="Pagine del DDT">
            @for (p of pagine(); track p.file; let i = $index) {
              <li>
                @if (p.anteprima) {
                  <img [src]="p.anteprima" [alt]="'Pagina ' + (i + 1) + ' del DDT'" />
                } @else {
                  <div class="pdf-icona">
                    <mat-icon aria-hidden="true">picture_as_pdf</mat-icon>
                  </div>
                }
                <span class="pagina-n">Pagina {{ i + 1 }}</span>
                <button
                  mat-icon-button
                  type="button"
                  class="togli"
                  [attr.aria-label]="'Togli la pagina ' + (i + 1)"
                  (click)="togli(i)"
                >
                  <mat-icon>close</mat-icon>
                </button>
              </li>
            }
            @if (pagine().length < massimoPagine) {
              <li>
                <button type="button" class="altra" (click)="camera.click()">
                  <mat-icon aria-hidden="true">add_a_photo</mat-icon>
                  <span>Altra pagina</span>
                </button>
              </li>
            }
          </ul>

          <mat-form-field subscriptSizing="dynamic" class="campo">
            <mat-label>Cantiere</mat-label>
            <mat-select
              [ngModel]="siteId()"
              (ngModelChange)="siteId.set($event)"
              data-testid="ddt-site"
            >
              @for (c of cantieri(); track c.id) {
                <mat-option [value]="c.id"
                  >{{ c.code ? c.code + ' · ' : '' }}{{ c.name }}</mat-option
                >
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field subscriptSizing="dynamic" class="campo">
            <mat-label>Nota (facoltativa)</mat-label>
            <input
              matInput
              [(ngModel)]="nota"
              maxlength="2000"
              placeholder="Es. manca un bancale"
            />
          </mat-form-field>

          @if (errore()) {
            <p class="errore" role="alert">{{ errore() }}</p>
          }
          <div class="azioni">
            <button mat-button type="button" (click)="annulla()">Annulla</button>
            <button
              mat-flat-button
              type="button"
              [disabled]="!siteId() || invio()"
              (click)="invia()"
              data-testid="ddt-invia"
            >
              <mat-icon>send</mat-icon>Invia al capocantiere
            </button>
          </div>
        }
        @if (errore() && pagine().length === 0) {
          <p class="errore" role="alert">{{ errore() }}</p>
        }
      </section>

      <section class="miei" aria-labelledby="t-miei">
        <h2 id="t-miei">I DDT che ho caricato</h2>
        @if (offline()) {
          <p class="avviso" role="status">
            <mat-icon aria-hidden="true">cloud_off</mat-icon>Sei offline: i DDT partono appena torna
            la rete.
          </p>
        }
        @if (caricamento()) {
          <div class="scheletro" aria-busy="true" aria-label="Caricamento dei DDT"></div>
        } @else {
          <ul class="elenco" data-testid="ddt-miei">
            @for (d of miei(); track d.id) {
              <li>
                <a class="riga" [routerLink]="['/materiali/carica-ddt', d.id]">
                  <mat-icon class="icona" aria-hidden="true">receipt_long</mat-icon>
                  <span class="testo">
                    <strong>{{ d.supplierName || 'DDT del ' + quando(d.createdAt) }}</strong>
                    <span class="sotto"
                      >{{ nomeCantiere(d.siteId) }}{{ d.number ? ' · n. ' + d.number : '' }}</span
                    >
                  </span>
                  <span class="stato" [class]="'stato ' + statoInvio(d)">
                    <mat-icon aria-hidden="true">{{ iconaStato[statoInvio(d)] }}</mat-icon>
                    {{ etichettaStato(statoInvio(d)) }}
                  </span>
                </a>
              </li>
            } @empty {
              <li class="vuoto">
                <mat-icon aria-hidden="true">inventory_2</mat-icon>
                <span>Quando arriva del materiale, fotografa il DDT: lo trovi qui.</span>
              </li>
            }
          </ul>
        }
      </section>
    </div>
  `,
  styles: `
    .scatto,
    .miei {
      max-width: 640px;
    }
    .miei {
      margin-top: 32px;
    }
    .miei h2 {
      font: var(--mat-sys-title-medium);
      margin: 0 0 12px;
    }
    .fotografa {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 6px;
      width: 100%;
      min-height: 200px;
      padding: 24px;
      border: 2px dashed var(--mat-sys-outline);
      border-radius: var(--mat-sys-corner-extra-large);
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
      font: inherit;
      cursor: pointer;
      transition:
        transform 120ms ease-out,
        background 120ms ease-out;
    }
    .fotografa:active {
      transform: scale(0.98);
    }
    .fotografa:focus-visible,
    .altra:focus-visible {
      outline: 3px solid var(--mat-sys-primary);
      outline-offset: 2px;
    }
    .fotografa mat-icon {
      font-size: 56px;
      width: 56px;
      height: 56px;
    }
    .fotografa-titolo {
      font: var(--mat-sys-headline-small);
    }
    .fotografa-sotto {
      font: var(--mat-sys-body-medium);
    }
    .pdf {
      margin-top: 8px;
    }
    .pagine {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
      gap: 12px;
      list-style: none;
      padding: 0;
      margin: 0 0 16px;
    }
    .pagine li {
      position: relative;
      aspect-ratio: 3 / 4;
      border-radius: var(--mat-sys-corner-medium);
      overflow: hidden;
      background: var(--mat-sys-surface-container);
    }
    .pagine img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
    .pdf-icona {
      display: grid;
      place-items: center;
      height: 100%;
      color: var(--mat-sys-on-surface-variant);
    }
    .pdf-icona mat-icon {
      font-size: 48px;
      width: 48px;
      height: 48px;
    }
    .pagina-n {
      position: absolute;
      left: 8px;
      bottom: 8px;
      padding: 2px 8px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-inverse-surface);
      color: var(--mat-sys-inverse-on-surface);
      font: var(--mat-sys-label-small);
    }
    .togli {
      position: absolute;
      top: 4px;
      right: 4px;
      background: var(--mat-sys-surface);
    }
    .altra {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 6px;
      width: 100%;
      height: 100%;
      border: 2px dashed var(--mat-sys-outline-variant);
      border-radius: inherit;
      background: none;
      color: var(--mat-sys-primary);
      font: var(--mat-sys-label-large);
      cursor: pointer;
    }
    .campo {
      width: 100%;
      margin-bottom: 12px;
    }
    .azioni {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
    }
    .errore {
      color: var(--mat-sys-error);
      font: var(--mat-sys-body-medium);
    }
    .avviso {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 12px 16px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface-container-high);
    }
    .scheletro {
      height: 160px;
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface-container);
    }
    .elenco {
      list-style: none;
      padding: 0;
      margin: 0;
      border-top: 1px solid var(--mat-sys-outline-variant);
    }
    .elenco li {
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .riga {
      display: flex;
      align-items: center;
      gap: 12px;
      min-height: 64px;
      padding: 8px 4px;
      color: inherit;
      text-decoration: none;
    }
    .riga:hover {
      background: var(--mat-sys-surface-container-low);
    }
    .icona {
      color: var(--mat-sys-primary);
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
    .sotto {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .stato {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 10px;
      border-radius: var(--mat-sys-corner-full);
      font: var(--mat-sys-label-medium);
      white-space: nowrap;
      background: var(--mat-sys-surface-container-high);
    }
    .stato mat-icon {
      font-size: 16px;
      width: 16px;
      height: 16px;
    }
    .stato.to_review {
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
    }
    .stato.confirmed {
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .vuoto {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 20px 4px;
      color: var(--mat-sys-on-surface-variant);
    }
    .visually-hidden {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
    }
  `,
})
export class CaricaDdtPage implements OnInit, OnDestroy {
  private readonly service = inject(DdtService);
  private readonly cantieriService = inject(CantieriService);
  private readonly snack = inject(MatSnackBar);

  protected readonly accetta = TIPI_AMMESSI.join(',');
  protected readonly massimoPagine = 5;
  protected readonly iconaStato: Record<StatoInvio, string> = {
    'in-attesa': 'schedule',
    to_review: 'hourglass_top',
    confirmed: 'check_circle',
  };

  protected readonly cantieri = signal<Cantiere[]>([]);
  protected readonly siteId = signal<string | null>(null);
  protected readonly pagine = signal<Pagina[]>([]);
  protected readonly miei = signal<Ddt[]>([]);
  protected readonly inAttesa = signal<Set<string>>(new Set());
  protected readonly offline = signal(false);
  protected readonly caricamento = signal(true);
  protected readonly invio = signal(false);
  protected readonly errore = signal<string | null>(null);
  protected nota = '';

  private readonly nomi = computed(
    () => new Map(this.cantieri().map((c) => [c.id, `${c.code ? c.code + ' · ' : ''}${c.name}`])),
  );

  async ngOnInit(): Promise<void> {
    const [cantieri] = await Promise.all([
      this.cantieriService.load().catch(() => [] as Cantiere[]),
      this.ricarica(),
    ]);
    this.cantieri.set(cantieri.filter((c) => c.status !== 'closed'));
    if (!this.siteId() && this.cantieri().length === 1) {
      this.siteId.set(this.cantieri()[0].id);
    }
  }

  ngOnDestroy(): void {
    this.pagine().forEach((p) => p.anteprima && URL.revokeObjectURL(p.anteprima));
  }

  protected aggiungi(event: Event): void {
    const input = event.target as HTMLInputElement;
    const scelti = Array.from(input.files ?? []);
    input.value = '';
    this.errore.set(null);
    const nuove: Pagina[] = [];
    for (const f of scelti) {
      if (!TIPI_AMMESSI.includes(tipoDelFile(f))) {
        this.errore.set('Si possono caricare solo foto (JPEG, PNG, HEIC, WebP) e PDF.');
        continue;
      }
      nuove.push({
        file: f,
        anteprima: f.type.startsWith('image/') ? URL.createObjectURL(f) : null,
      });
    }
    this.pagine.update((p) => [...p, ...nuove].slice(0, this.massimoPagine));
  }

  protected togli(i: number): void {
    const p = this.pagine()[i];
    if (p?.anteprima) URL.revokeObjectURL(p.anteprima);
    this.pagine.update((lista) => lista.filter((_, k) => k !== i));
  }

  protected annulla(): void {
    this.pagine().forEach((p) => p.anteprima && URL.revokeObjectURL(p.anteprima));
    this.pagine.set([]);
    this.nota = '';
    this.errore.set(null);
  }

  protected async invia(): Promise<void> {
    const siteId = this.siteId();
    if (!siteId || this.pagine().length === 0) return;
    this.invio.set(true);
    try {
      await this.service.carica(
        siteId,
        this.nota,
        this.pagine().map((p) => p.file),
      );
      this.annulla();
      this.snack.open(
        navigator.onLine
          ? 'DDT inviato al capocantiere'
          : 'DDT salvato: parte appena torna la rete',
        undefined,
        { duration: 4000 },
      );
      await this.ricarica();
    } catch (e) {
      this.errore.set(
        e instanceof AllegatoNonAmmessoError
          ? e.message
          : 'Non è stato possibile salvare il DDT. Riprova.',
      );
    } finally {
      this.invio.set(false);
    }
  }

  protected statoInvio(d: Ddt): StatoInvio {
    return this.inAttesa().has(d.id) ? 'in-attesa' : d.status;
  }

  protected etichettaStato(s: StatoInvio): string {
    return s === 'in-attesa' ? 'In attesa di rete' : ETICHETTE_STATO_DDT[s];
  }

  protected nomeCantiere(id: string): string {
    return this.nomi().get(id) ?? 'Cantiere';
  }

  protected quando(iso: string): string {
    return FORMATO_CARICATO.format(new Date(iso));
  }

  private async ricarica(): Promise<void> {
    const r = await this.service.miei();
    this.miei.set(r.ddt);
    this.inAttesa.set(r.inAttesa);
    this.offline.set(r.offline);
    if (!this.siteId() && r.cantiere) {
      this.siteId.set(r.cantiere);
    }
    this.caricamento.set(false);
  }
}
