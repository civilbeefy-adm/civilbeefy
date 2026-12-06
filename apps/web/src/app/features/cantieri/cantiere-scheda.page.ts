import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTabsModule } from '@angular/material/tabs';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { CampoDataComponent } from '../../shared/campo-data.component';
import { openConfirm } from '../../shared/dialogo-conferma';
import { euro } from '../../shared/euro';
import {
  Cantiere,
  CantieriService,
  Contatto,
  DatiCantiere,
  ETICHETTE_STATO,
  NOMINE,
  StatoCantiere,
} from './cantieri.service';
import { SemaforoBadge } from './semaforo-badge.component';
import { SOGLIE, calcolaSemaforo } from './semaforo';

/** Scheda di un cantiere: dati e semaforo, nomine, contatti esterni. Ogni sezione ha il suo permesso. */
@Component({
  selector: 'app-cantiere-scheda',
  imports: [
    FormsModule,
    RouterLink,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
    MatTabsModule,
    CampoDataComponent,
    SemaforoBadge,
  ],
  template: `
    <div class="page">
      <a mat-button routerLink="/cantieri" class="indietro"><mat-icon>arrow_back</mat-icon>Cantieri</a>
      @if (cantiere(); as c) {
        <div class="page-header">
          <h1>{{ c.code }} · {{ c.name }}</h1>
          <app-semaforo-badge [livello]="esito()?.complessivo ?? 'ok'" />
          <span class="spacer"></span>
          @if (puoCancellare()) {
            <button mat-button (click)="elimina()" data-testid="delete-site">
              <mat-icon>delete</mat-icon>Elimina
            </button>
          }
        </div>

        <mat-tab-group animationDuration="0ms" [(selectedIndex)]="scheda">
          @if (vede('cantieri-dati')) {
            <mat-tab label="Dati e semaforo">
              <div class="tab">
                <section class="semaforo" aria-label="Semaforo">
                  <mat-card appearance="outlined">
                    <mat-card-header><mat-card-title>Costi</mat-card-title></mat-card-header>
                    <mat-card-content>
                      <app-semaforo-badge [livello]="esito()?.costi ?? 'ok'" [etichetta]="testoCosti()" />
                      <p class="muted">Costi inseriti a mano rispetto alla quota di costo di gara corrispondente all'avanzamento.</p>
                    </mat-card-content>
                  </mat-card>
                  <mat-card appearance="outlined">
                    <mat-card-header><mat-card-title>Tempi</mat-card-title></mat-card-header>
                    <mat-card-content>
                      <app-semaforo-badge [livello]="esito()?.tempi ?? 'ok'" [etichetta]="testoTempi()" />
                      <p class="muted">Giorni oltre la fine prevista, finché il cantiere non è concluso.</p>
                    </mat-card-content>
                  </mat-card>
                </section>

                <form class="griglia" #f="ngForm" (ngSubmit)="salvaDati()">
                  <mat-form-field><mat-label>Codice</mat-label>
                    <input matInput name="code" [(ngModel)]="dati.code" required maxlength="40" [readonly]="!puoModificare('cantieri-dati')" /></mat-form-field>
                  <mat-form-field class="largo"><mat-label>Nome</mat-label>
                    <input matInput name="name" [(ngModel)]="dati.name" required maxlength="200" [readonly]="!puoModificare('cantieri-dati')" /></mat-form-field>
                  <mat-form-field class="largo"><mat-label>Committente</mat-label>
                    <input matInput name="client" [(ngModel)]="dati.client" maxlength="200" [readonly]="!puoModificare('cantieri-dati')" /></mat-form-field>
                  <mat-form-field><mat-label>CIG</mat-label>
                    <input matInput name="cig" [(ngModel)]="dati.cig" maxlength="20" [readonly]="!puoModificare('cantieri-dati')" /></mat-form-field>
                  <mat-form-field><mat-label>CUP</mat-label>
                    <input matInput name="cup" [(ngModel)]="dati.cup" maxlength="20" [readonly]="!puoModificare('cantieri-dati')" /></mat-form-field>
                  <mat-form-field class="largo"><mat-label>Indirizzo</mat-label>
                    <input matInput name="address" [(ngModel)]="dati.address" maxlength="300" [readonly]="!puoModificare('cantieri-dati')" /></mat-form-field>
                  <mat-form-field><mat-label>Importo contrattuale (€)</mat-label>
                    <input matInput type="number" min="0" name="amount" [(ngModel)]="dati.amount" required [readonly]="!puoModificare('cantieri-dati')" /></mat-form-field>
                  <mat-form-field><mat-label>Costo di gara (€)</mat-label>
                    <input matInput type="number" min="0" name="bidCost" [(ngModel)]="dati.bidCost" required [readonly]="!puoModificare('cantieri-dati')" /></mat-form-field>
                  <app-campo-data etichetta="Consegna lavori" [(valore)]="consegna" />
                  <app-campo-data etichetta="Fine prevista" [(valore)]="fine" />
                  <mat-form-field><mat-label>Stato</mat-label>
                    <mat-select name="status" [(ngModel)]="dati.status" [disabled]="!puoModificare('cantieri-dati')">
                      @for (s of stati; track s.chiave) { <mat-option [value]="s.chiave">{{ s.etichetta }}</mat-option> }
                    </mat-select></mat-form-field>
                  <mat-form-field><mat-label>Avanzamento (%)</mat-label>
                    <input matInput type="number" min="0" max="100" name="progress" [(ngModel)]="dati.progress" required [readonly]="!puoModificare('cantieri-dati')" /></mat-form-field>
                  <mat-form-field><mat-label>Costi sostenuti (€)</mat-label>
                    <input matInput type="number" min="0" name="costsManual" [(ngModel)]="dati.costsManual" required [readonly]="!puoModificare('cantieri-dati')" /></mat-form-field>
                  <mat-form-field><mat-label>Fatturato (€)</mat-label>
                    <input matInput type="number" min="0" name="invoicedManual" [(ngModel)]="dati.invoicedManual" required [readonly]="!puoModificare('cantieri-dati')" /></mat-form-field>
                  <mat-form-field><mat-label>Incassato (€)</mat-label>
                    <input matInput type="number" min="0" name="collectedManual" [(ngModel)]="dati.collectedManual" required [readonly]="!puoModificare('cantieri-dati')" /></mat-form-field>
                  <mat-form-field class="largo"><mat-label>Responsabile (identificativo utente)</mat-label>
                    <input matInput name="managerId" [(ngModel)]="dati.managerId" maxlength="100" [readonly]="!puoModificare('cantieri-dati')" />
                    <mat-hint>I ruoli con ambito «assegnati» vedono solo i cantieri di cui sono responsabili.</mat-hint></mat-form-field>

                  <fieldset class="soglie">
                    <legend>Soglie del semaforo</legend>
                    @for (s of campiSoglia; track s.chiave) {
                      <mat-form-field subscriptSizing="dynamic"><mat-label>{{ s.etichetta }}</mat-label>
                        <input matInput type="number" min="0" [name]="s.chiave" [ngModel]="soglia(s.chiave)"
                          (ngModelChange)="impostaSoglia(s.chiave, $event)" [readonly]="!puoModificare('cantieri-dati')" /></mat-form-field>
                    }
                  </fieldset>

                  <p class="muted largo">Importo {{ euro(dati.amount || 0) }} · fatturato {{ euro(dati.invoicedManual || 0) }} · incassato {{ euro(dati.collectedManual || 0) }}</p>
                  @if (puoModificare('cantieri-dati')) {
                    <div class="azioni largo">
                      <button mat-flat-button type="submit" [disabled]="f.invalid" data-testid="save-dati">Salva dati</button>
                    </div>
                  }
                </form>
              </div>
            </mat-tab>
          }
          @if (vede('cantieri-nomine')) {
            <mat-tab label="Nomine">
              <div class="tab">
                <form class="griglia" (ngSubmit)="salvaNomine()">
                  @for (n of nomine; track n.chiave) {
                    <mat-form-field class="largo"><mat-label>{{ n.etichetta }}</mat-label>
                      <input matInput [name]="n.chiave" [(ngModel)]="appuntamenti[n.chiave]" maxlength="200"
                        [readonly]="!puoModificare('cantieri-nomine')" /></mat-form-field>
                  }
                  @if (puoModificare('cantieri-nomine')) {
                    <div class="azioni largo"><button mat-flat-button type="submit" data-testid="save-nomine">Salva nomine</button></div>
                  }
                </form>
              </div>
            </mat-tab>
          }
          @if (vede('cantieri-contatti')) {
            <mat-tab label="Contatti esterni">
              <div class="tab">
                @for (k of contatti(); track $index) {
                  <div class="contatto">
                    <mat-form-field subscriptSizing="dynamic"><mat-label>Ruolo</mat-label>
                      <input matInput [name]="'r' + $index" [(ngModel)]="k.role" maxlength="100" [readonly]="!puoModificare('cantieri-contatti')" /></mat-form-field>
                    <mat-form-field subscriptSizing="dynamic"><mat-label>Nome</mat-label>
                      <input matInput [name]="'n' + $index" [(ngModel)]="k.name" maxlength="200" [readonly]="!puoModificare('cantieri-contatti')" /></mat-form-field>
                    <mat-form-field subscriptSizing="dynamic"><mat-label>Telefono</mat-label>
                      <input matInput type="tel" [name]="'t' + $index" [(ngModel)]="k.phone" maxlength="50" [readonly]="!puoModificare('cantieri-contatti')" /></mat-form-field>
                    <mat-form-field subscriptSizing="dynamic"><mat-label>Email</mat-label>
                      <input matInput type="email" [name]="'e' + $index" [(ngModel)]="k.email" maxlength="200" [readonly]="!puoModificare('cantieri-contatti')" /></mat-form-field>
                    @if (puoModificare('cantieri-contatti')) {
                      <button mat-icon-button type="button" aria-label="Rimuovi contatto" (click)="rimuoviContatto($index)"><mat-icon>close</mat-icon></button>
                    }
                  </div>
                } @empty {
                  <p class="muted">Nessun contatto esterno.</p>
                }
                @if (puoModificare('cantieri-contatti')) {
                  <div class="azioni">
                    <button mat-button type="button" (click)="aggiungiContatto()"><mat-icon>add</mat-icon>Aggiungi contatto</button>
                    <button mat-flat-button type="button" (click)="salvaContatti()" data-testid="save-contatti">Salva contatti</button>
                  </div>
                }
              </div>
            </mat-tab>
          }
        </mat-tab-group>
      } @else if (!caricamento()) {
        <p class="muted">Cantiere non trovato o non visibile.</p>
      }
    </div>
  `,
  styles: `
    .indietro {
      margin-left: -12px;
    }
    .tab {
      padding: 20px 0;
    }
    .semaforo {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
      gap: 12px;
      margin-bottom: 20px;
    }
    .griglia {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
      gap: 4px 16px;
    }
    .largo {
      grid-column: span 2;
    }
    .soglie {
      grid-column: 1 / -1;
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
      gap: 12px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-medium);
      padding: 12px 16px 16px;
      margin: 8px 0;
    }
    .soglie legend {
      font: var(--mat-sys-label-large);
      padding: 0 6px;
    }
    .azioni {
      display: flex;
      gap: 8px;
      justify-content: flex-end;
      grid-column: 1 / -1;
    }
    .contatto {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      align-items: center;
      margin-bottom: 12px;
    }
    .contatto mat-form-field {
      flex: 1 1 180px;
    }
    .muted {
      color: var(--mat-sys-on-surface-variant);
    }
    @media (max-width: 600px) {
      .largo {
        grid-column: 1 / -1;
      }
    }
  `,
})
export class CantiereSchedaPage implements OnInit {
  private readonly service = inject(CantieriService);
  private readonly profile = inject(ProfiloService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly dialog = inject(MatDialog);
  private readonly snack = inject(MatSnackBar);

  readonly euro = euro;
  readonly nomine = NOMINE;
  readonly stati = (Object.keys(ETICHETTE_STATO) as StatoCantiere[]).map((chiave) => ({
    chiave,
    etichetta: ETICHETTE_STATO[chiave],
  }));
  readonly campiSoglia = [
    { chiave: 'costiAttenzione', etichetta: 'Costi: attenzione oltre (%)' },
    { chiave: 'costiCritico', etichetta: 'Costi: critico oltre (%)' },
    { chiave: 'ritardoAttenzione', etichetta: 'Ritardo: attenzione oltre (giorni)' },
    { chiave: 'ritardoCritico', etichetta: 'Ritardo: critico oltre (giorni)' },
  ] as const;

  readonly cantiere = signal<Cantiere | null>(null);
  readonly caricamento = signal(true);
  readonly contatti = signal<Contatto[]>([]);
  scheda = 0;
  dati = {} as DatiCantiere;
  appuntamenti: Record<string, string> = {};

  /** Il semaforo si ricalcola sui dati nel modulo, non solo su quelli salvati. */
  esito() {
    return this.cantiere() ? calcolaSemaforo(this.dati) : null;
  }

  get consegna(): string {
    return this.dati.deliveryDate ?? '';
  }
  set consegna(v: string) {
    this.dati.deliveryDate = v || null;
  }
  get fine(): string {
    return this.dati.endDate ?? '';
  }
  set fine(v: string) {
    this.dati.endDate = v || null;
  }

  async ngOnInit(): Promise<void> {
    await this.profile.load();
    const c = await this.service.get(this.route.snapshot.paramMap.get('id') ?? '');
    if (c) {
      this.imposta(c);
    }
    this.caricamento.set(false);
  }

  vede(voce: string): boolean {
    return this.profile.hasPermission(`${voce}:view`);
  }

  puoModificare(voce: string): boolean {
    return this.profile.hasPermission(`${voce}:edit`);
  }

  puoCancellare(): boolean {
    return this.profile.hasPermission('cantieri-elenco:edit');
  }

  soglia(chiave: keyof typeof SOGLIE): number {
    const v = Number(this.dati.thresholds?.[chiave]);
    return this.dati.thresholds?.[chiave] === undefined || !Number.isFinite(v) ? SOGLIE[chiave] : v;
  }

  impostaSoglia(chiave: string, valore: number | null): void {
    this.dati.thresholds = { ...this.dati.thresholds, [chiave]: valore };
  }

  testoCosti(): string {
    const s = this.esito()?.scostamentoCosti;
    return s === null || s === undefined ? 'Senza avanzamento' : `Costi ${s > 0 ? '+' : ''}${s.toFixed(1).replace('.', ',')}%`;
  }

  testoTempi(): string {
    const g = this.esito()?.giorniRitardo ?? 0;
    return g === 0 ? 'Nessun ritardo' : `Ritardo di ${g} ${g === 1 ? 'giorno' : 'giorni'}`;
  }

  aggiungiContatto(): void {
    this.contatti.update((l) => [...l, { role: '', name: '' }]);
  }

  rimuoviContatto(i: number): void {
    this.contatti.update((l) => l.filter((_, n) => n !== i));
  }

  async salvaDati(): Promise<void> {
    const c = this.cantiere();
    if (!c) return;
    const dati = { ...this.dati, amount: Number(this.dati.amount), bidCost: Number(this.dati.bidCost) } as DatiCantiere;
    await this.service.saveDati(c, dati);
    this.cantiere.set({ ...c, ...dati });
    this.snack.open('Dati salvati', 'Chiudi', { duration: 3000 });
  }

  async salvaNomine(): Promise<void> {
    const c = this.cantiere();
    if (!c) return;
    const pulite = Object.fromEntries(Object.entries(this.appuntamenti).filter(([, v]) => v?.trim()));
    await this.service.saveNomine(c, pulite);
    this.cantiere.set({ ...c, appointments: pulite });
    this.snack.open('Nomine salvate', 'Chiudi', { duration: 3000 });
  }

  async salvaContatti(): Promise<void> {
    const c = this.cantiere();
    if (!c) return;
    const pulite = this.contatti().filter((k) => k.name.trim() || k.role.trim());
    await this.service.saveContatti(c, pulite);
    this.cantiere.set({ ...c, contacts: pulite });
    this.contatti.set(pulite);
    this.snack.open('Contatti salvati', 'Chiudi', { duration: 3000 });
  }

  async elimina(): Promise<void> {
    const c = this.cantiere();
    if (!c) return;
    const ok = await openConfirm(this.dialog, {
      title: 'Eliminare il cantiere?',
      message: `${c.code} · ${c.name} sparisce dall'elenco per tutta l'azienda.`,
      confirm: 'Elimina',
    });
    if (ok) {
      await this.service.remove(c);
      await this.router.navigate(['/cantieri']);
    }
  }

  private imposta(c: Cantiere): void {
    this.cantiere.set(c);
    const { id: _id, appointments, contacts, version: _v, ...dati } = c;
    this.dati = { ...dati, thresholds: { ...c.thresholds } };
    this.appuntamenti = { ...appointments };
    this.contatti.set(contacts.map((k) => ({ ...k })));
  }

}
