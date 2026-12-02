import { DecimalPipe, DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { Clipboard } from '@angular/cdk/clipboard';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { RouterLink } from '@angular/router';
import { API_URL } from '../../core/api/api-url';
import { BrandingService } from '../../core/branding/branding.service';
import { isPackagedDesktopApp } from '../../core/platform';

/** Un installer Windows: l'url è firmato e scade in pochi minuti (ADR 0024). */
export interface WindowsFile {
  file: string;
  size: number;
  sha256: string;
  url: string;
}

/** Risposta di GET /api/releases/windows. */
export interface WindowsRelease {
  version: string;
  commit: string;
  date: string;
  setup: WindowsFile;
  msi: WindowsFile;
}

/** Risposta di GET /api/releases/android: l'url è firmato e scade in pochi minuti. */
export interface AndroidRelease {
  version: string;
  commit: string;
  date: string;
  file: string;
  size: number;
  sha256: string;
  url: string;
}

/** Pacchetto che l'utente può scaricare dalla pagina. */
export type Pacchetto = 'setup' | 'msi' | 'apk';

/**
 * Pagina pubblica di download dell'app installabile: Windows e Android.
 *
 * Gli installer e l'APK stanno nello storage S3 dei rilasci (ADR 0024): l'API ne restituisce i dati
 * e, al clic su «Scarica», un URL firmato fresco (scade in pochi minuti). Un solo pacchetto per
 * tutti i clienti: al primo avvio l'utente indica l'indirizzo di questo server, mostrato qui da
 * copiare.
 *
 * Ogni piattaforma è facoltativa: se non è stata pubblicata la pagina offre solo l'altra.
 */
@Component({
  selector: 'app-desktop-download',
  imports: [
    MatButtonModule,
    MatCardModule,
    MatIconModule,
    MatProgressSpinnerModule,
    RouterLink,
    DecimalPipe,
    DatePipe,
  ],
  template: `
    <div class="page narrow">
      <mat-card appearance="outlined">
        <mat-card-header>
          <mat-icon mat-card-avatar>devices</mat-icon>
          <mat-card-title>App per Windows e Android</mat-card-title>
          <mat-card-subtitle
            >{{ branding.name() }} sul tuo PC o sul telefono, anche senza
            connessione</mat-card-subtitle
          >
        </mat-card-header>
        <mat-card-content>
          @if (desktop) {
            <p>Stai già usando l'app installata.</p>
          } @else if (loading()) {
            <mat-spinner diameter="32" />
          } @else if (windows() || android()) {
            @let ultima = windows() ?? android();
            <p>
              Versione {{ ultima?.version }} · {{ ultima?.date | date: 'd MMMM y' }}. Al primo avvio
              l'app chiede l'<strong>indirizzo del server</strong>, lo stesso per Windows e Android:
            </p>
            <div class="server">
              <code data-testid="server-url">{{ serverUrl }}</code>
              <button mat-stroked-button (click)="copy()">
                <mat-icon>{{ copied() ? 'check' : 'content_copy' }}</mat-icon>{{
                  copied() ? 'Copiato' : 'Copia'
                }}
              </button>
            </div>

            <h2><mat-icon>desktop_windows</mat-icon>Windows</h2>
            @if (windows(); as w) {
              <div class="download">
                <button
                  mat-flat-button
                  [disabled]="downloading() !== null"
                  (click)="download('setup')"
                  data-testid="download-setup"
                >
                  <mat-icon>download</mat-icon>Scarica per Windows
                </button>
                <span class="muted">{{ w.setup.size / 1048576 | number: '1.0-1' }} MB</span>
              </div>
              <ol class="steps">
                <li>Apri il file scaricato. Non servono permessi di amministratore.</li>
                <li>
                  Se Windows mostra <strong>«PC protetto da Windows»</strong>, scegli
                  <strong>Ulteriori informazioni</strong> e poi <strong>Esegui comunque</strong>:
                  l'app non è ancora firmata digitalmente.
                </li>
                <li>
                  Inserisci l'indirizzo del server qui sopra e accedi con le solite credenziali.
                </li>
              </ol>
              <p class="muted">
                Serve Windows 10 o 11 a 64 bit. Se manca il componente Microsoft Edge WebView2,
                l'installazione lo scarica da sola.
              </p>
              <p>
                Per il reparto IT, pacchetto MSI per l'installazione centralizzata:
                <button
                  mat-button
                  [disabled]="downloading() !== null"
                  (click)="download('msi')"
                  data-testid="download-msi"
                >
                  {{ w.msi.file }}
                </button>
                ({{ w.msi.size / 1048576 | number: '1.0-1' }} MB).
              </p>
            } @else {
              <p class="muted" data-testid="windows-not-available">
                L'app per Windows non è ancora disponibile.
              </p>
            }

            <h2><mat-icon>android</mat-icon>Android</h2>
            @if (android(); as apk) {
              <div class="download">
                <button
                  mat-flat-button
                  [disabled]="downloading() !== null"
                  (click)="download('apk')"
                  data-testid="download-apk"
                >
                  <mat-icon>download</mat-icon>Scarica per Android
                </button>
                <span class="muted">{{ apk.size / 1048576 | number: '1.0-1' }} MB</span>
              </div>
              <ol class="steps">
                <li>Apri il file scaricato (notifica di download o app <em>File</em>).</li>
                <li>
                  Android chiede di <strong>consentire l'installazione da questa origine</strong>:
                  l'app non arriva dal Play Store. Il permesso vale solo per il browser e si può
                  togliere subito dopo.
                </li>
                <li>
                  Inserisci l'indirizzo del server qui sopra e accedi con le solite credenziali.
                </li>
              </ol>
              <p class="muted">
                Serve Android 7 o successivo. Gli aggiornamenti non sono automatici: torna qui e
                scarica di nuovo.
              </p>
            } @else {
              <p class="muted" data-testid="android-not-available">
                L'app Android non è ancora disponibile.
              </p>
            }

            <p class="muted hash">
              @if (windows(); as w) {
                SHA-256 {{ w.setup.file }}: {{ w.setup.sha256 }}<br />
                SHA-256 {{ w.msi.file }}: {{ w.msi.sha256 }}<br />
              }
              @if (android(); as apk) {
                SHA-256 {{ apk.file }}: {{ apk.sha256 }}
              }
            </p>
          } @else {
            <p data-testid="not-available">
              Il download dell'app desktop non è disponibile su questo server. Puoi usare
              {{ branding.name() }} dal browser, anche installandolo come app dal menu del browser.
            </p>
          }
        </mat-card-content>
        <mat-card-actions align="end">
          <a mat-button routerLink="/"><mat-icon>arrow_back</mat-icon>Torna all'applicazione</a>
        </mat-card-actions>
      </mat-card>
    </div>
  `,
  styles: `
    .narrow {
      max-width: 800px;
      margin: 0 auto;
    }
    mat-card-header mat-icon {
      color: var(--mat-sys-primary);
    }
    .download {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 16px;
      margin: 16px 0;
    }
    h2 {
      display: flex;
      align-items: center;
      gap: 8px;
      font: var(--mat-sys-title-medium);
      margin: 32px 0 8px;
    }
    h2 mat-icon {
      color: var(--mat-sys-primary);
    }
    .steps li {
      margin-bottom: 12px;
    }
    .server {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px;
      margin: 8px 0 16px;
    }
    code {
      font: var(--mat-sys-body-large);
      padding: 6px 12px;
      border-radius: var(--mat-sys-corner-small);
      background: var(--mat-sys-surface-container-high);
    }
    .hash {
      font: var(--mat-sys-body-small);
      overflow-wrap: anywhere;
    }
    a:not([mat-flat-button]):not([mat-button]) {
      color: var(--mat-sys-primary);
    }
  `,
})
export class DesktopDownloadPage {
  readonly branding = inject(BrandingService);
  private readonly clipboard = inject(Clipboard);
  private readonly apiUrl = inject(API_URL);

  /** Nell'app già installata (desktop o Android) la pagina non offre il download. */
  readonly desktop = isPackagedDesktopApp();
  readonly loading = signal(!this.desktop);
  readonly windows = signal<WindowsRelease | null>(null);
  readonly android = signal<AndroidRelease | null>(null);
  /** Pacchetto di cui si sta chiedendo l'URL firmato: mentre c'è, i pulsanti restano spenti. */
  readonly downloading = signal<Pacchetto | null>(null);
  readonly copied = signal(false);

  /** Indirizzo da inserire al primo avvio dell'app: questo sito (con l'eventuale percorso base). */
  readonly serverUrl = new URL('.', document.baseURI).href.replace(/\/$/, '');

  constructor() {
    if (!this.desktop) {
      void this.load();
    }
  }

  /** Chiede un URL firmato nuovo (dura pochi minuti) e avvia il download del pacchetto. */
  async download(pacchetto: Pacchetto): Promise<void> {
    this.downloading.set(pacchetto);
    try {
      const url =
        pacchetto === 'apk'
          ? (await this.fetchAndroid())?.url
          : (await this.fetchWindows())?.[pacchetto].url;
      if (url) {
        window.location.assign(url);
      }
    } finally {
      this.downloading.set(null);
    }
  }

  copy(): void {
    this.copied.set(this.clipboard.copy(this.serverUrl));
  }

  private async fetchAndroid(): Promise<AndroidRelease | null> {
    try {
      const response = await fetch(`${this.apiUrl}/releases/android`, { cache: 'no-store' });
      const apk = response.ok ? ((await response.json()) as AndroidRelease) : null;
      return apk?.url && apk.file ? apk : null;
    } catch {
      return null;
    }
  }

  private async fetchWindows(): Promise<WindowsRelease | null> {
    try {
      const response = await fetch(`${this.apiUrl}/releases/windows`, { cache: 'no-store' });
      const windows = response.ok ? ((await response.json()) as WindowsRelease) : null;
      return windows?.setup?.url && windows.msi?.url ? windows : null;
    } catch {
      return null;
    }
  }

  private async load(): Promise<void> {
    try {
      const [windows, android] = await Promise.all([this.fetchWindows(), this.fetchAndroid()]);
      this.windows.set(windows);
      this.android.set(android);
    } finally {
      this.loading.set(false);
    }
  }
}
