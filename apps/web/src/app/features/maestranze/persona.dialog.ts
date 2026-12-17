import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { RouterLink } from '@angular/router';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { CampoDataComponent } from '../../shared/campo-data.component';
import { euro } from '../../shared/euro';
import {
  DatiPersona,
  ETICHETTE_TIPO,
  Persona,
  TipoPersona,
  datiDi,
  nomeCompleto,
  oggiIso,
} from './personale.service';
import { testoImpegno, testoSquadra } from './personale.filtri';
import { dataItaliana } from './squadre.model';

export interface Opzione {
  id: string;
  etichetta: string;
  /** Fine prevista (cantieri), usata per precompilare «Fino al». */
  fine?: string | null;
}

export interface DatiDialogoPersona {
  /** Assente per una persona nuova. */
  persona?: Persona;
  cantieri: Opzione[];
  /** Utenti dell'azienda collegabili alla scheda; vuoto per chi non gestisce gli utenti. */
  utenti: Opzione[];
  puoModificare: boolean;
}

export type EsitoDialogoPersona = { azione: 'salva'; dati: DatiPersona } | { azione: 'elimina' };

const VUOTA: DatiPersona = {
  kind: 'company',
  firstName: '',
  lastName: '',
  qualification: null,
  companyName: null,
  hourlyCost: 0,
  phone: null,
  email: null,
  active: true,
  siteId: null,
  siteFrom: null,
  siteUntil: null,
  teamLeader: false,
  teamLeaderId: null,
  userId: null,
  notes: null,
};

/** Scheda di una persona: si apre in sola lettura, «Modifica» la rende modificabile (voce 1.12a). */
@Component({
  selector: 'app-persona-dialog',
  imports: [
    CampoDataComponent,
    FormsModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatCheckboxModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
    MatSlideToggleModule,
    RouterLink,
  ],
  template: `
    <h2 mat-dialog-title>{{ titolo() }}</h2>
    <mat-dialog-content>
      @if (!modifica()) {
        <dl class="lettura">
          <dt>Tipo</dt>
          <dd>
            {{ tipi[d.kind] }}
            @if (d.companyName) {
              · {{ d.companyName }}
            }
          </dd>
          <dt>Qualifica</dt>
          <dd>{{ d.qualification || '—' }}</dd>
          <dt>Costo orario</dt>
          <dd class="num">{{ euro(d.hourlyCost) }}</dd>
          <dt>Cantiere</dt>
          <dd>
            {{ etichetta(data.cantieri, d.siteId) || (d.active ? 'Disponibile' : 'Non attivo') }}
            @if (inSquadra() && d.siteId) {
              <span class="sotto">Quello della squadra</span>
            }
          </dd>
          @if (d.active && d.siteId) {
            <dt>Impegno</dt>
            <dd>{{ impegno() }}</dd>
          }
          <dt>Squadra</dt>
          <dd>
            {{ testoSquadra() }}
          </dd>
          @if (d.userId) {
            <dt>Utente</dt>
            <dd>{{ etichetta(data.utenti, d.userId) || 'Collegato' }}</dd>
          }
          <dt>Telefono</dt>
          <dd>
            @if (d.phone) {
              <a [href]="'tel:' + d.phone">{{ d.phone }}</a>
            } @else {
              —
            }
          </dd>
          <dt>Email</dt>
          <dd>
            @if (d.email) {
              <a [href]="'mailto:' + d.email">{{ d.email }}</a>
            } @else {
              —
            }
          </dd>
          @if (d.notes) {
            <dt>Note</dt>
            <dd class="note">{{ d.notes }}</dd>
          }
        </dl>
      } @else {
        <form class="modulo" (ngSubmit)="salva()" id="modulo-persona">
          <mat-button-toggle-group
            class="tipo"
            name="kind"
            aria-label="Tipo di rapporto"
            hideSingleSelectionIndicator
            [(ngModel)]="d.kind"
          >
            @for (t of chiaviTipo; track t) {
              <mat-button-toggle [value]="t">{{ tipi[t] }}</mat-button-toggle>
            }
          </mat-button-toggle-group>
          <div class="due">
            <mat-form-field>
              <mat-label>Nome</mat-label>
              <input
                matInput
                name="firstName"
                [(ngModel)]="d.firstName"
                required
                maxlength="100"
                data-testid="worker-first-name"
              />
            </mat-form-field>
            <mat-form-field>
              <mat-label>Cognome</mat-label>
              <input
                matInput
                name="lastName"
                [(ngModel)]="d.lastName"
                required
                maxlength="100"
                data-testid="worker-last-name"
              />
            </mat-form-field>
          </div>
          @if (d.kind !== 'company') {
            <mat-form-field>
              <mat-label>Ditta</mat-label>
              <input
                matInput
                name="companyName"
                [(ngModel)]="d.companyName"
                required
                maxlength="200"
              />
              <mat-hint>La ditta del subappaltatore o del cottimista</mat-hint>
            </mat-form-field>
          }
          <div class="due">
            <mat-form-field>
              <mat-label>Qualifica</mat-label>
              <input
                matInput
                name="qualification"
                [(ngModel)]="d.qualification"
                maxlength="100"
                placeholder="Es. carpentiere, 3° livello"
              />
            </mat-form-field>
            <mat-form-field>
              <mat-label>Costo orario</mat-label>
              <input
                matInput
                type="number"
                name="hourlyCost"
                [(ngModel)]="d.hourlyCost"
                min="0"
                max="9999.99"
                step="0.01"
                required
              />
              <span matTextSuffix>€/h</span>
            </mat-form-field>
          </div>
          <div class="due">
            <mat-form-field>
              <mat-label>Telefono</mat-label>
              <input matInput type="tel" name="phone" [(ngModel)]="d.phone" maxlength="40" />
            </mat-form-field>
            <mat-form-field>
              <mat-label>Email</mat-label>
              <input
                matInput
                type="email"
                name="email"
                [(ngModel)]="d.email"
                maxlength="200"
                email
              />
            </mat-form-field>
          </div>
          <mat-slide-toggle name="active" [(ngModel)]="d.active"
            >Attiva (lavora ancora con noi)</mat-slide-toggle
          >
          @if (inSquadra()) {
            <div class="nota-squadra" role="note">
              <mat-icon aria-hidden="true">groups</mat-icon>
              <p>
                {{
                  squadName()
                    ? 'In squadra «' + squadName() + '»'
                    : 'In una squadra di un altro cantiere'
                }}: il cantiere è
                <strong>{{
                  etichetta(data.cantieri, d.siteId) || 'quello della squadra'
                }}</strong>{{ periodoSquadra() }}. Per cambiarlo sposta la persona dalla pagina
                Gestione squadre.
              </p>
              <a mat-button routerLink="/maestranze/squadre" mat-dialog-close
                >Apri Gestione squadre</a
              >
            </div>
          } @else {
            <mat-form-field>
              <mat-label>Cantiere su cui è impegnata</mat-label>
              <mat-select
                name="siteId"
                [ngModel]="d.siteId"
                (ngModelChange)="cambiaCantiere($event)"
                [disabled]="!d.active"
              >
                <mat-option [value]="null">Nessuno (disponibile)</mat-option>
                @for (c of cantieriScelta(); track c.id) {
                  <mat-option [value]="c.id">{{ c.etichetta }}</mat-option>
                }
              </mat-select>
              <mat-hint>{{
                cantiereSalvato()
                  ? d.teamLeader
                    ? 'Per un altro cantiere prima va rilasciata: rilasciando il caposquadra la squadra si scioglie'
                    : 'Per un altro cantiere prima va rilasciata (Nessuno) e salvata'
                  : d.kind === 'company'
                    ? 'Senza squadra il cantiere si indica qui; in squadra vale quello della squadra'
                    : 'Una persona sta su un solo cantiere alla volta'
              }}</mat-hint>
            </mat-form-field>
            @if (d.active && d.siteId) {
              <div class="due">
                <app-campo-data
                  etichetta="In cantiere dal"
                  [valore]="d.siteFrom ?? ''"
                  (valoreChange)="d.siteFrom = $event || null"
                />
                <app-campo-data
                  etichetta="Fino al"
                  [valore]="d.siteUntil ?? ''"
                  (valoreChange)="d.siteUntil = $event || null"
                />
              </div>
            }
          }
          <mat-checkbox name="teamLeader" [(ngModel)]="d.teamLeader">È caposquadra</mat-checkbox>
          @if (data.utenti.length > 0) {
            <mat-form-field>
              <mat-label>Utente collegato</mat-label>
              <mat-select name="userId" [(ngModel)]="d.userId">
                <mat-option [value]="null">Nessuno</mat-option>
                @for (u of data.utenti; track u.id) {
                  <mat-option [value]="u.id">{{ u.etichetta }}</mat-option>
                }
              </mat-select>
              <mat-hint>Serve per segnare le ore in «Gestione squadre»</mat-hint>
            </mat-form-field>
          }
          <mat-form-field>
            <mat-label>Note</mat-label>
            <textarea
              matInput
              name="notes"
              [(ngModel)]="d.notes"
              maxlength="2000"
              rows="2"
            ></textarea>
          </mat-form-field>
        </form>
      }
    </mat-dialog-content>
    <mat-dialog-actions>
      @if (modifica()) {
        @if (data.persona) {
          <button mat-button class="elimina" (click)="elimina()">
            <mat-icon>delete</mat-icon>Elimina
          </button>
        }
        <span class="spacer"></span>
        <button mat-button mat-dialog-close>Annulla</button>
        <button
          mat-flat-button
          type="submit"
          form="modulo-persona"
          [disabled]="!valido()"
          data-testid="worker-save"
        >
          Salva
        </button>
      } @else {
        <span class="spacer"></span>
        <button mat-button mat-dialog-close>Chiudi</button>
        @if (data.puoModificare) {
          <button mat-flat-button (click)="modifica.set(true)" data-testid="worker-edit">
            <mat-icon>edit</mat-icon>Modifica
          </button>
        }
      }
    </mat-dialog-actions>
  `,
  styles: `
    .lettura {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: 10px 24px;
      margin: 0;
    }
    .lettura dt {
      font: var(--mat-sys-label-large);
      color: var(--mat-sys-on-surface-variant);
    }
    .lettura dd {
      margin: 0;
      font: var(--mat-sys-body-large);
    }
    .note {
      white-space: pre-line;
    }
    .num {
      font-variant-numeric: tabular-nums;
    }
    .sotto {
      display: block;
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-small);
    }
    .nota-squadra {
      display: grid;
      grid-template-columns: auto 1fr;
      gap: 4px 12px;
      align-items: start;
      margin-bottom: 16px;
      padding: 12px 16px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .nota-squadra p {
      margin: 0;
      font: var(--mat-sys-body-medium);
    }
    .nota-squadra a {
      grid-column: 2;
      justify-self: start;
    }
    .modulo {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding-top: 4px;
    }
    .tipo {
      width: fit-content;
      margin-bottom: 16px;
    }
    .due {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
      margin-top: 12px;
    }
    mat-slide-toggle,
    mat-checkbox {
      margin: 4px 0 16px;
    }
    .spacer {
      flex: 1;
    }
    .elimina {
      color: var(--mat-sys-error);
    }
    @media (max-width: 600px) {
      .due {
        grid-template-columns: 1fr;
        gap: 0;
      }
    }
  `,
})
export class PersonaDialog {
  protected readonly data = inject<DatiDialogoPersona>(MAT_DIALOG_DATA);
  private readonly ref = inject<MatDialogRef<PersonaDialog, EsitoDialogoPersona>>(MatDialogRef);

  protected readonly euro = euro;
  protected readonly tipi = ETICHETTE_TIPO;
  protected readonly chiaviTipo = Object.keys(ETICHETTE_TIPO) as TipoPersona[];
  protected readonly d: DatiPersona = this.data.persona ? datiDi(this.data.persona) : { ...VUOTA };
  protected readonly modifica = signal(!this.data.persona);

  protected titolo(): string {
    if (!this.data.persona) {
      return 'Aggiungi persona';
    }
    return nomeCompleto(this.data.persona);
  }

  /** Il nome della squadra in cui sta oggi, se ci sta. */
  protected squadName(): string | null {
    return this.data.persona?.squadName ?? null;
  }

  /**
   * Nella squadra di un caposquadra, anche se il nome non è visibile (squadra di un cantiere fuori dall'ambito). Il
   * caposquadra no: il suo cantiere si cambia da qui e la squadra lo segue (ADR 0066).
   */
  protected inSquadra(): boolean {
    const p = this.data.persona;
    return !!p?.squadId && p.squadId !== p.id;
  }

  protected testoSquadra(): string {
    return testoSquadra({
      kind: this.d.kind,
      teamLeader: this.d.teamLeader,
      squadId: this.data.persona?.squadId ?? null,
      squadName: this.squadName(),
    });
  }

  /** « dal 01/12/2026 al 31/12/2026» del periodo in squadra, se la squadra lo indica. */
  protected periodoSquadra(): string {
    const d = this.d;
    return d.siteFrom
      ? ` dal ${dataItaliana(d.siteFrom)}${d.siteUntil ? ` al ${dataItaliana(d.siteUntil)}` : ''}`
      : '';
  }

  /** Il cantiere su cui la persona è impegnata ora (salvato), se c'è. */
  protected cantiereSalvato(): string | null {
    const p = this.data.persona;
    return p?.active ? p.siteId : null;
  }

  /**
   * Cantieri tra cui scegliere: chi è già impegnato vede solo il suo, perché un altro cantiere richiede prima il
   * rilascio (voce 1.12w); gli altri tutti.
   */
  protected cantieriScelta(): Opzione[] {
    const salvato = this.cantiereSalvato();
    return salvato ? this.data.cantieri.filter((c) => c.id === salvato) : this.data.cantieri;
  }

  protected etichetta(opzioni: Opzione[], id: string | null): string {
    return opzioni.find((o) => o.id === id)?.etichetta ?? '';
  }

  protected valido(): boolean {
    const d = this.d;
    return (
      !!d.firstName.trim() &&
      !!d.lastName.trim() &&
      d.hourlyCost !== null &&
      d.hourlyCost >= 0 &&
      (d.kind === 'company' || !!d.companyName?.trim())
    );
  }

  protected impegno(): string {
    return testoImpegno(
      { ...this.d, id: '', version: 0, squadId: null, squadName: null },
      oggiIso(),
    );
  }

  /** Cambiando cantiere «Dal» è oggi e «Fino al» la fine prevista del cantiere (modificabili). */
  protected cambiaCantiere(siteId: string | null): void {
    this.d.siteId = siteId;
    this.d.siteFrom = siteId ? oggiIso() : null;
    this.d.siteUntil = siteId
      ? (this.data.cantieri.find((c) => c.id === siteId)?.fine ?? null)
      : null;
  }

  protected salva(): void {
    if (!this.valido()) {
      return;
    }
    const d = this.d;
    this.ref.close({
      azione: 'salva',
      dati: {
        ...d,
        companyName: d.kind === 'company' ? null : d.companyName,
        siteId: d.active ? d.siteId : null,
        siteFrom: d.active && d.siteId ? d.siteFrom : null,
        siteUntil: d.active && d.siteId ? d.siteUntil : null,
        teamLeaderId: d.teamLeader ? null : d.teamLeaderId,
        hourlyCost: Number(d.hourlyCost),
      },
    });
  }

  protected elimina(): void {
    this.ref.close({ azione: 'elimina' });
  }
}
