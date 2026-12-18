import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { uuidv7 } from '../../shared/uuid';
import { API_URL } from '../../core/api/api-url';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { SincronizzazioneService } from '../../core/sincronizzazione/sincronizzazione.service';
import { LOCAL_DB, RichiestaOffertaLocale } from '../../db/db-locale';
import {
  DatiRichiesta,
  EventoRichiesta,
  RichiestaOfferta,
  Ruolo,
  totaleOfferta,
} from './offerte.model';

const RICHIESTE = 'quote-requests';
const EVENTI = 'quote-request-events';

/**
 * Richieste di offerta (voce 1.18b). Letture dal server con copia locale per lavorare offline; scritture solo dalla
 * outbox (`PUT /api/quote-requests/{id}` e `PUT /api/quote-request-events/{id}`). Il server controlla ogni passaggio di
 * stato: uno non più ammesso quando arriva dalla coda è rifiutato e l'autore lo vede nella coda.
 */
@Injectable({ providedIn: 'root' })
export class RichiesteOffertaService {
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_URL);
  private readonly db = inject(LOCAL_DB);
  private readonly sync = inject(SincronizzazioneService);
  private readonly profile = inject(ProfiloService);

  /** Chi chiede (capocantiere) e chi lavora le richieste (ufficio approvvigionamenti). */
  readonly ruolo = computed<Ruolo>(() => {
    const p = this.profile.permissions();
    return { chiede: p.has('fornitori-offerte:edit'), gestisce: p.has('quote-requests:manage') };
  });

  async load(): Promise<{
    richieste: RichiestaOfferta[];
    eventi: EventoRichiesta[];
    offline: boolean;
  }> {
    const [inCoda, messaggiInCoda] = await Promise.all([
      this.sync.pendingByEntity(RICHIESTE),
      this.sync.pendingByEntity(EVENTI),
    ]);
    let richieste: RichiestaOfferta[];
    let eventi: EventoRichiesta[];
    try {
      [richieste, eventi] = await Promise.all([
        firstValueFrom(this.http.get<RichiestaOfferta[]>(`${this.api}/${RICHIESTE}`)),
        firstValueFrom(this.http.get<EventoRichiesta[]>(`${this.api}/${EVENTI}`)),
      ]);
    } catch {
      return { ...(await this.locali()), offline: true };
    }
    const tenantId = (await this.profile.load())?.tenant?.id ?? '';
    await this.db.transaction(
      'rw',
      this.db.quote_requests,
      this.db.quote_request_events,
      async () => {
        const r = richieste.filter((x) => !inCoda.has(x.id)).map((x) => ({ ...x, tenantId }));
        const keepR = new Set([...inCoda.keys(), ...r.map((x) => x.id)]);
        await this.db.quote_requests.bulkDelete(
          (await this.db.quote_requests.toCollection().primaryKeys()).filter((k) => !keepR.has(k)),
        );
        await this.db.quote_requests.bulkPut(r);
        const e = eventi.filter((x) => !messaggiInCoda.has(x.id)).map((x) => ({ ...x, tenantId }));
        const keepE = new Set([...messaggiInCoda.keys(), ...e.map((x) => x.id)]);
        await this.db.quote_request_events.bulkDelete(
          (await this.db.quote_request_events.toCollection().primaryKeys()).filter(
            (k) => !keepE.has(k),
          ),
        );
        await this.db.quote_request_events.bulkPut(e);
      },
    );
    return { ...(await this.locali()), offline: false };
  }

  /**
   * Nuova richiesta, correzione o passaggio di stato: la copia locale cambia subito (il totale delle offerte si
   * calcola come sul server), il server decide quando la riceve. Un passaggio di stato lascia anche una riga nella
   * storia locale, che il server sostituisce con la sua al prossimo caricamento.
   */
  async save(
    id: string,
    dati: DatiRichiesta,
    esistente: RichiestaOfferta | null,
    autore: { id: string; nome: string | null },
  ): Promise<void> {
    const tenantId = (await this.profile.load())?.tenant?.id ?? '';
    const offers = dati.offers.map((o) => ({ ...o, amount: totaleOfferta(o, dati.lines) }));
    const passaggio = !esistente || esistente.status !== dati.status;
    const locale: RichiestaOfferta & { tenantId: string } = {
      ...(esistente ?? {
        id,
        previousStatus: null,
        chosenSupplier: null,
        chosenSupplierId: null,
        orderedOn: null,
        requestedBy: autore.id,
        requestedByName: autore.nome,
        createdAt: new Date().toISOString(),
      }),
      ...dati,
      offers,
      id,
      tenantId,
    };
    if (esistente && passaggio && ['rejected', 'cancelled'].includes(dati.status)) {
      locale.previousStatus = esistente.status;
    }
    if (dati.status === 'ordered' && esistente?.status !== 'ordered') {
      const scelta = offers.find((o) => o.id === dati.chosenOfferId);
      locale.chosenSupplier = scelta?.supplierName ?? null;
      locale.orderedOn = new Date().toISOString().slice(0, 10);
      locale.expectedDelivery = dati.expectedDelivery ?? scelta?.deliveryDate ?? null;
    }
    await this.db.quote_requests.put(locale as unknown as RichiestaOffertaLocale);
    if (passaggio) {
      await this.db.quote_request_events.put({
        id: `locale:${uuidv7()}`,
        tenantId,
        requestId: id,
        kind: 'status',
        text: dati.status === 'rejected' ? dati.rejectionReason : null,
        statusTo: dati.status,
        author: autore.id,
        authorName: autore.nome,
        createdAt: new Date().toISOString(),
      });
    }
    await this.sync.enqueue(RICHIESTE, esistente ? 'update' : 'create', { id, ...dati, offers });
    void this.sync.flush();
  }

  /** Un messaggio tra cantiere e ufficio: anche senza rete. */
  async scrivi(requestId: string, text: string, autore: { id: string; nome: string | null }) {
    const id = uuidv7();
    const tenantId = (await this.profile.load())?.tenant?.id ?? '';
    await this.db.quote_request_events.put({
      id,
      tenantId,
      requestId,
      kind: 'message',
      text,
      statusTo: null,
      author: autore.id,
      authorName: autore.nome,
      createdAt: new Date().toISOString(),
    });
    await this.sync.enqueue(EVENTI, 'create', { id, requestId, text });
    void this.sync.flush();
  }

  /** Solo l'ufficio cancella; il richiedente annulla. */
  async remove(r: RichiestaOfferta): Promise<void> {
    await this.db.quote_requests.delete(r.id);
    await this.sync.enqueue(RICHIESTE, 'delete', { id: r.id });
    void this.sync.flush();
  }

  private async locali(): Promise<{ richieste: RichiestaOfferta[]; eventi: EventoRichiesta[] }> {
    const [richieste, eventi] = await Promise.all([
      this.db.quote_requests.toArray(),
      this.db.quote_request_events.orderBy('createdAt').toArray(),
    ]);
    return {
      richieste: richieste as unknown as RichiestaOfferta[],
      eventi: eventi as unknown as EventoRichiesta[],
    };
  }
}
