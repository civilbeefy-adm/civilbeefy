import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { AllegatiComponent } from '../allegati/allegati.component';
import {
  Azienda,
  CATEGORIE,
  CampoLetto,
  DatiAzienda,
  Differenza,
  ETICHETTE_CAMPI,
  LetturaAzienda,
  MODULI,
  confrontaLettura,
  controlloPartitaIva,
  doppione,
  etichettaCategoria,
} from './fornitori.regole';
import { FornitoriService, MASSIMO_BYTE_DOCUMENTO } from './fornitori.service';

export interface DatiDialogoAzienda {
  azienda: Azienda | null;
  /** Si può modificare (`fornitori-indagine:edit`); altrimenti la scheda è in sola lettura. */
  modifica: boolean;
  /** L'elenco, per fermare un nome o una partita IVA già usati senza perdere quanto scritto. */
  aziende: readonly Azienda[];
}

/**
 * Scheda di un'azienda dell'Indagine di mercato (voce 1.18a): nuova, da completare (trovata negli altri moduli) o
 * da modificare. «Compila in automatico» (voce 1.18a2): l'IA legge visura, fattura, biglietto o un testo copiato,
 * riempie i campi vuoti e mostra quelli già scritti con un valore diverso; i documenti restano allegati alla scheda.
 */
@Component({
  selector: 'app-azienda-dialog',
  imports: [
    AllegatiComponent,
    FormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressBarModule,
    MatSelectModule,
    MatSlideToggleModule,
  ],
  template: `
    <h2 mat-dialog-title>{{ titolo }}</h2>
    <mat-dialog-content>
      @if (data.azienda?.toComplete) {
        <p class="origine">
          <mat-icon aria-hidden="true">travel_explore</mat-icon>
          <span
            >Trovata in {{ moduli(data.azienda!.foundIn) }}. Completa i dati per tenerla nell'elenco
            con contatti e note.</span
          >
        </p>
      }
      @if (data.modifica) {
        <section class="auto" aria-labelledby="auto-titolo" data-testid="compila-auto">
          <div class="auto-testa">
            <mat-icon aria-hidden="true">auto_awesome</mat-icon>
            <div>
              <h3 id="auto-titolo">Compila in automatico</h3>
              <p>
                Visura camerale, fattura (PDF o XML), foto del biglietto da visita o testo copiato
                da internet: l'IA riempie i campi vuoti, poi controlli e salvi tu.
              </p>
            </div>
          </div>
          <input
            #documento
            hidden
            type="file"
            accept="image/*,application/pdf,.xml,text/xml,application/xml"
            (change)="scegli($event)"
          />
          <div class="auto-azioni">
            <button
              mat-flat-button
              type="button"
              (click)="documento.click()"
              [disabled]="lettura()"
              data-testid="leggi-documento"
            >
              <mat-icon>upload_file</mat-icon>Leggi un documento
            </button>
            <button
              mat-stroked-button
              type="button"
              (click)="modoTesto.set(!modoTesto())"
              [disabled]="lettura()"
              [attr.aria-expanded]="modoTesto()"
            >
              <mat-icon>content_paste</mat-icon>Incolla un testo
            </button>
            <a mat-button [href]="linkRicerca()" target="_blank" rel="noopener">
              <mat-icon>search</mat-icon>Cerca su internet
            </a>
            <a mat-button href="https://www.registroimprese.it" target="_blank" rel="noopener">
              <mat-icon>account_balance</mat-icon>Registro Imprese
            </a>
          </div>
          @if (modoTesto()) {
            <div class="auto-testo">
              <mat-form-field class="largo">
                <mat-label>Testo copiato (pagina del sito, firma di una email…)</mat-label>
                <textarea
                  matInput
                  rows="4"
                  maxlength="60000"
                  [ngModel]="testoIncollato()"
                  (ngModelChange)="testoIncollato.set($event)"
                ></textarea>
              </mat-form-field>
              <button
                mat-flat-button
                type="button"
                (click)="leggiTesto()"
                [disabled]="lettura() || !testoIncollato().trim()"
              >
                Leggi il testo
              </button>
            </div>
          }
          @if (lettura()) {
            <div class="auto-stato" role="status">
              <mat-progress-bar mode="indeterminate" />
              <span
                >L'IA sta leggendo{{ nomeDocumento() ? ' «' + nomeDocumento() + '»' : '' }}…</span
              >
            </div>
          }
          @if (erroreLettura(); as e) {
            <p class="auto-errore" role="alert">
              <mat-icon aria-hidden="true">error_outline</mat-icon>{{ e }}
            </p>
          }
          @if (esito(); as r) {
            <p class="auto-esito" role="status">
              <mat-icon aria-hidden="true">{{
                r.compilati.length || r.diversi.length ? 'check_circle' : 'info'
              }}</mat-icon>
              {{ riepilogo(r.compilati.length, r.diversi.length) }}
            </p>
            @if (r.diversi.length) {
              <div class="diversi" data-testid="dati-diversi">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Campo</th>
                      <th scope="col">Scritto</th>
                      <th scope="col">Letto dall'IA</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (d of r.diversi; track d.campo) {
                      <tr>
                        <th scope="row">{{ etichetta(d.campo) }}</th>
                        <td>{{ valore(d.campo, d.scritto) }}</td>
                        <td class="letto">{{ valore(d.campo, d.letto) }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
                <div class="diversi-azioni">
                  <button mat-button type="button" (click)="tieniScritti()">
                    Tieni quelli scritti
                  </button>
                  <button mat-flat-button type="button" (click)="usaLetti(r.diversi)">
                    Usa i dati letti
                  </button>
                </div>
              </div>
            }
          }
        </section>
      }
      <form class="campi" id="azienda" (ngSubmit)="salva()">
        <fieldset [disabled]="!data.modifica">
          <mat-form-field class="largo">
            <mat-label>Ragione sociale</mat-label>
            <input
              matInput
              name="name"
              [(ngModel)]="dati.name"
              required
              maxlength="200"
              cdkFocusInitial
            />
            @if (letto('name')) {
              <mat-hint class="letto-ia"
                ><mat-icon aria-hidden="true">auto_awesome</mat-icon>Letto dall'IA</mat-hint
              >
            }
          </mat-form-field>
          <mat-form-field>
            <mat-label>Categoria</mat-label>
            <mat-select
              name="category"
              [(ngModel)]="dati.category"
              (selectionChange)="categoriaScelta = true"
              [disabled]="!data.modifica"
            >
              @for (c of categorie; track c.valore) {
                <mat-option [value]="c.valore">{{ c.etichetta }}</mat-option>
              }
            </mat-select>
            @if (letto('category')) {
              <mat-hint class="letto-ia"
                ><mat-icon aria-hidden="true">auto_awesome</mat-icon>Letta dall'IA</mat-hint
              >
            }
          </mat-form-field>
          <mat-form-field>
            <mat-label>Partita IVA</mat-label>
            <input
              matInput
              name="vatNumber"
              inputmode="numeric"
              maxlength="20"
              [ngModel]="piva()"
              (ngModelChange)="piva.set($event)"
            />
            @if (esitoPiva().testo; as testo) {
              <mat-hint [class.avviso-piva]="esitoPiva().tipo !== 'ok'"
                >{{ letto('vatNumber') ? 'Letta dall’IA · ' : '' }}{{ testo }}</mat-hint
              >
            } @else if (letto('vatNumber')) {
              <mat-hint class="letto-ia"
                ><mat-icon aria-hidden="true">auto_awesome</mat-icon>Letta dall'IA</mat-hint
              >
            }
          </mat-form-field>
          <mat-form-field class="largo">
            <mat-label>Cosa fa o vende</mat-label>
            <textarea
              matInput
              name="keywords"
              rows="2"
              maxlength="1000"
              [(ngModel)]="dati.keywords"
            ></textarea>
            @if (letto('keywords')) {
              <mat-hint class="letto-ia"
                ><mat-icon aria-hidden="true">auto_awesome</mat-icon>Letto dall'IA</mat-hint
              >
            } @else {
              <mat-hint>Parole per ritrovarla: tubi, calcestruzzo, noleggio gru…</mat-hint>
            }
          </mat-form-field>
          <mat-form-field class="largo">
            <mat-label>Indirizzo</mat-label>
            <input matInput name="address" maxlength="300" [(ngModel)]="dati.address" />
            @if (letto('address')) {
              <mat-hint class="letto-ia"
                ><mat-icon aria-hidden="true">auto_awesome</mat-icon>Letto dall'IA</mat-hint
              >
            }
          </mat-form-field>
          <mat-form-field>
            <mat-label>Città</mat-label>
            <input matInput name="city" maxlength="100" [(ngModel)]="dati.city" />
            @if (letto('city')) {
              <mat-hint class="letto-ia"
                ><mat-icon aria-hidden="true">auto_awesome</mat-icon>Letto dall'IA</mat-hint
              >
            }
          </mat-form-field>
          <mat-form-field>
            <mat-label>Referente</mat-label>
            <input matInput name="contactName" maxlength="200" [(ngModel)]="dati.contactName" />
            @if (letto('contactName')) {
              <mat-hint class="letto-ia"
                ><mat-icon aria-hidden="true">auto_awesome</mat-icon>Letto dall'IA</mat-hint
              >
            }
          </mat-form-field>
          <mat-form-field>
            <mat-label>Telefono</mat-label>
            <input matInput name="phone" type="tel" maxlength="50" [(ngModel)]="dati.phone" />
            @if (letto('phone')) {
              <mat-hint class="letto-ia"
                ><mat-icon aria-hidden="true">auto_awesome</mat-icon>Letto dall'IA</mat-hint
              >
            }
          </mat-form-field>
          <mat-form-field>
            <mat-label>Email</mat-label>
            <input matInput name="email" type="email" maxlength="200" [(ngModel)]="dati.email" />
            @if (letto('email')) {
              <mat-hint class="letto-ia"
                ><mat-icon aria-hidden="true">auto_awesome</mat-icon>Letto dall'IA</mat-hint
              >
            }
          </mat-form-field>
          <mat-form-field>
            <mat-label>PEC</mat-label>
            <input matInput name="pec" type="email" maxlength="200" [(ngModel)]="dati.pec" />
            @if (letto('pec')) {
              <mat-hint class="letto-ia"
                ><mat-icon aria-hidden="true">auto_awesome</mat-icon>Letto dall'IA</mat-hint
              >
            }
          </mat-form-field>
          <mat-form-field>
            <mat-label>Sito internet</mat-label>
            <input matInput name="website" maxlength="300" [(ngModel)]="dati.website" />
            @if (letto('website')) {
              <mat-hint class="letto-ia"
                ><mat-icon aria-hidden="true">auto_awesome</mat-icon>Letto dall'IA</mat-hint
              >
            }
          </mat-form-field>
          <div class="largo valutazione">
            <span id="stelle-etichetta">Come ci siamo trovati</span>
            <div class="stelle" role="radiogroup" aria-labelledby="stelle-etichetta">
              @for (n of [1, 2, 3, 4, 5]; track n) {
                <button
                  mat-icon-button
                  type="button"
                  role="radio"
                  [attr.aria-checked]="dati.rating === n"
                  [attr.aria-label]="n + (n === 1 ? ' stella' : ' stelle')"
                  [disabled]="!data.modifica"
                  (click)="dati.rating = dati.rating === n ? null : n"
                >
                  <mat-icon [class.piena]="(dati.rating ?? 0) >= n">{{
                    (dati.rating ?? 0) >= n ? 'star' : 'star_outline'
                  }}</mat-icon>
                </button>
              }
            </div>
            @if (dati.rating == null) {
              <span class="sotto">Non ancora valutata</span>
            }
          </div>
          <mat-form-field class="largo">
            <mat-label>Note</mat-label>
            <textarea
              matInput
              name="notes"
              rows="3"
              maxlength="4000"
              [(ngModel)]="dati.notes"
            ></textarea>
          </mat-form-field>
          <mat-slide-toggle class="largo" name="active" [(ngModel)]="dati.active"
            >Ci lavoriamo ancora</mat-slide-toggle
          >
        </fieldset>
      </form>
      <section class="documenti" aria-label="Documenti dell'azienda">
        @if (data.azienda?.id; as id) {
          <app-attachments entityType="suppliers" [entityId]="id" />
        } @else {
          <p class="sotto">
            <mat-icon aria-hidden="true">attach_file</mat-icon>
            Visura, fatture e biglietti si allegano alla scheda dopo averla salvata.
          </p>
        }
      </section>
      @if (errore(); as e) {
        <p class="errore" role="alert">
          <mat-icon aria-hidden="true">error_outline</mat-icon>{{ e }}
        </p>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      @if (data.modifica) {
        <button mat-button type="button" mat-dialog-close>Annulla</button>
        <button
          mat-flat-button
          type="submit"
          form="azienda"
          [disabled]="!dati.name.trim() || esitoPiva().tipo === 'errore'"
        >
          {{ data.azienda?.toComplete ? 'Salva la scheda' : 'Salva' }}
        </button>
      } @else {
        <button mat-flat-button type="button" mat-dialog-close>Chiudi</button>
      }
    </mat-dialog-actions>
  `,
  styles: `
    fieldset {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 4px 12px;
      border: 0;
      margin: 0;
      padding: 8px 0 0;
      min-width: 0;
    }
    .largo {
      grid-column: 1 / -1;
    }
    .auto {
      margin: 0 0 12px;
      padding: 16px;
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface-container);
      border: 1px solid var(--mat-sys-outline-variant);
    }
    .auto-testa {
      display: flex;
      gap: 12px;
      align-items: flex-start;
    }
    .auto-testa > mat-icon {
      flex: none;
      color: var(--mat-sys-primary);
    }
    .auto-testa h3 {
      margin: 0 0 2px;
      font: var(--mat-sys-title-small);
    }
    .auto-testa p {
      margin: 0;
      font: var(--mat-sys-body-medium);
      color: var(--mat-sys-on-surface-variant);
      max-width: 62ch;
    }
    .auto-azioni {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin: 12px 0 0 36px;
    }
    .auto-testo {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 4px;
      margin-top: 12px;
    }
    .auto-testo mat-form-field {
      width: 100%;
    }
    .auto-stato {
      display: flex;
      flex-direction: column;
      gap: 8px;
      margin-top: 12px;
      font: var(--mat-sys-body-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .auto-errore,
    .auto-esito {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 12px 0 0;
      font: var(--mat-sys-body-medium);
    }
    .auto-errore {
      color: var(--mat-sys-error);
    }
    .auto-esito mat-icon {
      color: var(--mat-sys-primary);
    }
    .diversi {
      margin-top: 8px;
      padding: 8px 12px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface-container-lowest);
    }
    .diversi table {
      width: 100%;
      border-collapse: collapse;
      font: var(--mat-sys-body-medium);
    }
    .diversi th,
    .diversi td {
      padding: 6px 8px 6px 0;
      text-align: left;
      vertical-align: top;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .diversi thead th {
      font: var(--mat-sys-label-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .diversi tbody th {
      font-weight: 500;
    }
    .diversi .letto {
      font-weight: 600;
    }
    .diversi-azioni {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
      padding-top: 8px;
    }
    .letto-ia {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      color: var(--mat-sys-primary);
    }
    .letto-ia mat-icon {
      width: 14px;
      height: 14px;
      font-size: 14px;
    }
    .documenti {
      margin-top: 8px;
      padding-top: 8px;
      border-top: 1px solid var(--mat-sys-outline-variant);
    }
    .documenti .sotto {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .origine {
      display: flex;
      gap: 12px;
      align-items: flex-start;
      margin: 0 0 8px;
      padding: 12px 16px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
      font: var(--mat-sys-body-medium);
    }
    .errore {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 8px 0 0;
      color: var(--mat-sys-error);
      font: var(--mat-sys-body-medium);
    }
    .avviso-piva {
      color: var(--mat-sys-error);
    }
    .valutazione {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 12px;
      margin-bottom: 12px;
      font: var(--mat-sys-body-medium);
    }
    .stelle {
      display: flex;
    }
    .piena {
      color: var(--mat-sys-primary);
    }
    .sotto {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    @media (max-width: 560px) {
      fieldset {
        grid-template-columns: 1fr;
      }
      .auto-azioni {
        margin-left: 0;
      }
      .auto-azioni > *,
      .diversi-azioni > * {
        flex: 1 1 auto;
      }
      .diversi-azioni {
        flex-wrap: wrap;
      }
    }
  `,
})
export class AziendaDialog {
  protected readonly data = inject<DatiDialogoAzienda>(MAT_DIALOG_DATA);
  private readonly ref = inject(MatDialogRef<AziendaDialog, DatiAzienda>);
  protected readonly categorie = CATEGORIE;
  protected readonly titolo = !this.data.azienda
    ? 'Nuova azienda'
    : this.data.azienda.toComplete
      ? 'Completa la scheda'
      : this.data.azienda.name;

  private readonly a = this.data.azienda;
  protected dati: DatiAzienda = {
    name: this.a?.name ?? '',
    category: this.a?.category ?? 'materials',
    vatNumber: null,
    address: this.a?.address ?? null,
    city: this.a?.city ?? null,
    keywords: this.a?.keywords ?? null,
    contactName: this.a?.contactName ?? null,
    phone: this.a?.phone ?? null,
    email: this.a?.email ?? null,
    pec: this.a?.pec ?? null,
    website: this.a?.website ?? null,
    rating: this.a?.rating ?? null,
    notes: this.a?.notes ?? null,
    active: this.a?.active ?? true,
  };
  protected readonly piva = signal(this.a?.vatNumber ?? '');
  protected readonly esitoPiva = computed(() => controlloPartitaIva(this.piva()));
  protected readonly errore = signal<string | null>(null);

  private readonly fornitori = inject(FornitoriService);
  protected readonly modoTesto = signal(false);
  protected readonly testoIncollato = signal('');
  protected readonly lettura = signal(false);
  protected readonly nomeDocumento = signal<string | null>(null);
  protected readonly erroreLettura = signal<string | null>(null);
  protected readonly esito = signal<{ compilati: CampoLetto[]; diversi: Differenza[] } | null>(
    null,
  );
  private readonly compilati = signal<ReadonlySet<CampoLetto>>(new Set());
  /** La categoria di una scheda nuova è solo quella proposta: l'IA la può cambiare senza chiedere. */
  protected categoriaScelta = !!this.data.azienda && !this.data.azienda.toComplete;

  protected letto(campo: CampoLetto): boolean {
    return this.compilati().has(campo);
  }

  protected etichetta(campo: CampoLetto): string {
    return ETICHETTE_CAMPI[campo];
  }

  protected valore(campo: CampoLetto, v: string): string {
    return campo === 'category' ? etichettaCategoria(v) : v;
  }

  protected linkRicerca(): string {
    const q = [this.dati.name, this.piva(), this.dati.city].filter((x) => x?.trim()).join(' ');
    return 'https://www.google.com/search?q=' + encodeURIComponent(q || 'visura camerale azienda');
  }

  protected riepilogo(compilati: number, diversi: number): string {
    if (!compilati && !diversi) return "Nessun dato nuovo nel documento: la scheda resta com'è.";
    const parti: string[] = [];
    if (compilati)
      parti.push(compilati === 1 ? '1 campo compilato' : `${compilati} campi compilati`);
    if (diversi)
      parti.push(
        diversi === 1
          ? '1 dato diverso da quello scritto'
          : `${diversi} dati diversi da quelli scritti`,
      );
    return parti.join(', ') + '.';
  }

  protected scegli(evento: Event): void {
    const input = evento.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (file.size > MASSIMO_BYTE_DOCUMENTO) {
      this.erroreLettura.set(
        'Il file supera i 10 MB: scegli un file più piccolo o scatta una foto.',
      );
      return;
    }
    void this.leggi({ file }, file.name);
  }

  protected leggiTesto(): void {
    void this.leggi({ testo: this.testoIncollato() }, null);
  }

  private async leggi(
    documento: { file: File } | { testo: string },
    nome: string | null,
  ): Promise<void> {
    this.lettura.set(true);
    this.nomeDocumento.set(nome);
    this.erroreLettura.set(null);
    this.esito.set(null);
    try {
      this.applica(await this.fornitori.leggi(documento));
      this.modoTesto.set(false);
      this.testoIncollato.set('');
    } catch (e) {
      this.erroreLettura.set(motivo(e));
    } finally {
      this.lettura.set(false);
    }
  }

  /** Riempie i campi vuoti e tiene da parte quelli diversi da ciò che è già scritto. */
  private applica(letti: LetturaAzienda): void {
    const esito = confrontaLettura(
      { ...this.dati, vatNumber: this.piva() || null },
      letti,
      this.categoriaScelta,
    );
    for (const campo of esito.compilati) this.imposta(campo, letti[campo]!.trim());
    this.compilati.set(new Set([...this.compilati(), ...esito.compilati]));
    this.esito.set(esito);
  }

  protected usaLetti(diversi: readonly Differenza[]): void {
    for (const d of diversi) this.imposta(d.campo, d.letto);
    this.compilati.set(new Set([...this.compilati(), ...diversi.map((d) => d.campo)]));
    this.esito.set({ compilati: this.esito()?.compilati ?? [], diversi: [] });
  }

  protected tieniScritti(): void {
    this.esito.set({ compilati: this.esito()?.compilati ?? [], diversi: [] });
  }

  private imposta(campo: CampoLetto, valore: string): void {
    if (campo === 'vatNumber') this.piva.set(valore);
    else if (campo === 'category') {
      this.dati.category = valore as DatiAzienda['category'];
      this.categoriaScelta = true;
    } else this.dati[campo] = valore;
  }

  protected moduli(codici: readonly string[]): string {
    return codici.map((c) => MODULI[c] ?? c).join(', ');
  }

  protected salva(): void {
    const testo = (v: string | null | undefined) => (v?.trim() ? v.trim() : null);
    const esistente = doppione(
      this.data.aziende,
      { name: this.dati.name, vatNumber: this.piva() },
      this.data.azienda,
    );
    this.errore.set(esistente);
    if (esistente) return;
    this.ref.close({
      ...this.dati,
      name: this.dati.name.trim(),
      vatNumber: testo(this.piva()),
      address: testo(this.dati.address),
      city: testo(this.dati.city),
      keywords: testo(this.dati.keywords),
      contactName: testo(this.dati.contactName),
      phone: testo(this.dati.phone),
      email: testo(this.dati.email),
      pec: testo(this.dati.pec),
      website: testo(this.dati.website),
      notes: testo(this.dati.notes),
    });
  }
}

/** Il motivo da mostrare: quello del server se c'è, altrimenti uno per i casi più comuni. */
function motivo(e: unknown): string {
  if (e instanceof HttpErrorResponse) {
    const dettaglio = (e.error as { detail?: string } | null)?.detail;
    if (e.status === 0) return 'Serve la connessione a internet per leggere il documento.';
    if (e.status === 403)
      return 'La lettura con IA non è inclusa nel piano o nei tuoi permessi: compila a mano.';
    if (e.status === 429) return 'Quota IA del mese esaurita: compila a mano.';
    if (dettaglio) return dettaglio;
    if (e.status === 413)
      return 'Il file è troppo grande: scegli un file più piccolo o scatta una foto.';
  }
  return 'Lettura non riuscita: riprova o compila a mano.';
}
