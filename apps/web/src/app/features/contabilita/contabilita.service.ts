import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Table } from 'dexie';
import { firstValueFrom } from 'rxjs';
import { API_URL } from '../../core/api/api-url';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { SincronizzazioneService } from '../../core/sincronizzazione/sincronizzazione.service';
import { LOCAL_DB, RigaLocale } from '../../db/db-locale';
import { uuidv7 } from '../../shared/uuid';
import {
  CostiIndustriali,
  CostoCantiere,
  DatiContratto,
  DatiCosto,
  DatiSal,
  Periodo,
  SalSubappalto,
} from './contabilita.model';
import { DatiDocumento, DocumentoAttivo } from './attiva.model';
import { DatiSituazione, FigureSituazione, Situazione } from './situazione.model';

const COSTI = 'site-costs';
const SAL = 'subcontract-sals';
const CONTRATTO = 'site-contract-data';
const ATTIVA = 'active-documents';
const SITUAZIONI = 'site-statements';

/** Tipo di allegato dei documenti della contabilità attiva. */
export const ENTITA_ALLEGATI_ATTIVA = 'active_documents';
/** Tipo di allegato della situazione: una riga scritta a mano o una voce intera (id in `itemIds`). */
export const ENTITA_ALLEGATI_SITUAZIONE = 'site_statement_items';

/** Tipo di allegato dei SAL dei subappaltatori (lo stesso nome della tabella sul server). */
export const ENTITA_ALLEGATI_SAL = 'subcontract_sals';

/**
 * Contabilità (voci 1.17a-b). Le letture vengono dal server e, offline, dalla copia locale; le scritture passano solo
 * dalla outbox (`PUT`/`DELETE` idempotenti). I costi industriali sono un calcolo del server: offline si vede l'ultimo
 * scaricato per quel cantiere e periodo, con la sua ora (`computedAt`).
 */
@Injectable({ providedIn: 'root' })
export class ContabilitaService {
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_URL);
  private readonly db = inject(LOCAL_DB);
  private readonly sync = inject(SincronizzazioneService);
  private readonly profile = inject(ProfiloService);

  async costiIndustriali(
    siteId: string,
    periodo: Periodo,
  ): Promise<{ costi: CostiIndustriali | null; offline: boolean }> {
    const key = `costi:${siteId}:${periodo.from ?? ''}:${periodo.to ?? ''}`;
    const params: Record<string, string> = { siteId };
    if (periodo.from) params['from'] = periodo.from;
    if (periodo.to) params['to'] = periodo.to;
    try {
      const costi = await firstValueFrom(
        this.http.get<CostiIndustriali>(`${this.api}/accounting/industrial-costs`, { params }),
      );
      await this.db.accounting_views.put({ key, costi });
      return { costi, offline: false };
    } catch {
      const vista = await this.db.accounting_views.get(key);
      return { costi: (vista?.['costi'] as CostiIndustriali | undefined) ?? null, offline: true };
    }
  }

  async datiContratto(): Promise<DatiContratto[]> {
    try {
      const dati = await firstValueFrom(this.http.get<DatiContratto[]>(`${this.api}/${CONTRATTO}`));
      await this.db.accounting_views.put({ key: 'contratti', dati });
      return dati;
    } catch {
      return (
        ((await this.db.accounting_views.get('contratti'))?.['dati'] as
          DatiContratto[] | undefined) ?? []
      );
    }
  }

  async salvaDatiContratto(d: DatiContratto): Promise<void> {
    const attuali = await this.datiLocaliContratto();
    await this.db.accounting_views.put({
      key: 'contratti',
      dati: [...attuali.filter((x) => x.id !== d.id), d],
    });
    await this.sync.enqueue(CONTRATTO, 'update', {
      id: d.id,
      overheadPct: d.overheadPct,
      profitPct: d.profitPct,
      paymentDays: d.paymentDays,
    });
    void this.sync.flush();
  }

  private async datiLocaliContratto(): Promise<DatiContratto[]> {
    return (
      ((await this.db.accounting_views.get('contratti'))?.['dati'] as
        DatiContratto[] | undefined) ?? []
    );
  }

  // ---- Costi scritti a mano --------------------------------------------------------------------------------

  async costi(siteId: string): Promise<CostoCantiere[]> {
    const pending = await this.sync.pendingByEntity(COSTI);
    try {
      const remote = await firstValueFrom(
        this.http.get<CostoCantiere[]>(`${this.api}/${COSTI}`, { params: { siteId } }),
      );
      await this.inLocale(this.db.site_costs, remote, pending, siteId);
    } catch {
      // Offline: la copia locale.
    }
    const righe = (await this.db.site_costs
      .where('siteId')
      .equals(siteId)
      .toArray()) as unknown as CostoCantiere[];
    return righe.sort((a, b) => b.costDate.localeCompare(a.costDate));
  }

  async creaCosto(dati: DatiCosto): Promise<CostoCantiere> {
    const c: CostoCantiere = { ...dati, id: uuidv7(), version: 0 };
    await this.db.site_costs.put({ ...c });
    await this.sync.enqueue(COSTI, 'create', { id: c.id, ...dati });
    void this.sync.flush();
    return c;
  }

  async salvaCosto(c: CostoCantiere, dati: DatiCosto): Promise<void> {
    await this.db.site_costs.update(c.id, { ...dati });
    await this.sync.enqueue(COSTI, 'update', { id: c.id, ...dati }, { baseVersion: c.version });
    void this.sync.flush();
  }

  async eliminaCosto(c: Pick<CostoCantiere, 'id'>): Promise<void> {
    await this.db.site_costs.delete(c.id);
    await this.sync.enqueue(COSTI, 'delete', { id: c.id });
    void this.sync.flush();
  }

  /** Righe del modello Excel: un costo nuovo per riga, tutti in coda insieme. */
  async importaCosti(righe: readonly DatiCosto[]): Promise<number> {
    for (const r of righe) {
      await this.creaCosto(r);
    }
    return righe.length;
  }

  // ---- SAL dei subappaltatori ------------------------------------------------------------------------------

  async sal(): Promise<{ sal: SalSubappalto[]; offline: boolean }> {
    const pending = await this.sync.pendingByEntity(SAL);
    let offline = false;
    try {
      const remote = await firstValueFrom(this.http.get<SalSubappalto[]>(`${this.api}/${SAL}`));
      await this.inLocale(this.db.subcontract_sals, remote, pending);
    } catch {
      offline = true;
    }
    const righe = (await this.db.subcontract_sals.toArray()) as unknown as SalSubappalto[];
    return {
      sal: righe.sort((a, b) => b.salDate.localeCompare(a.salDate) || b.number - a.number),
      offline,
    };
  }

  /**
   * Nuovo SAL o modifica. Conferma, sblocco e pagamento sono modifiche come le altre (campi `status` e `paidOn`): il
   * server le accetta solo da chi ha `accounting:approve`, e risponde 409 a una modifica di un SAL già confermato.
   */
  async salvaSal(
    esistente: SalSubappalto | null,
    dati: DatiSal,
    id: string = uuidv7(),
  ): Promise<SalSubappalto> {
    const profilo = await this.profile.load();
    const adesso = new Date().toISOString();
    const base: SalSubappalto = esistente ?? {
      ...dati,
      id,
      confirmedBy: null,
      confirmedAt: null,
      dueDate: null,
      log: [
        { action: 'created', by: profilo?.userId ?? '', byName: profilo?.name ?? null, at: adesso },
      ],
      version: 0,
    };
    const confermaOra = dati.status === 'confirmed' && base.status !== 'confirmed';
    const s: SalSubappalto = {
      ...base,
      ...dati,
      confirmedBy: confermaOra
        ? (profilo?.userId ?? null)
        : dati.status === 'confirmed'
          ? base.confirmedBy
          : null,
      confirmedAt: confermaOra ? adesso : dati.status === 'confirmed' ? base.confirmedAt : null,
    };
    await this.db.subcontract_sals.put({ ...s });
    await this.sync.enqueue(
      SAL,
      esistente ? 'update' : 'create',
      { id: s.id, ...dati },
      esistente ? { baseVersion: esistente.version } : undefined,
    );
    void this.sync.flush();
    return s;
  }

  async eliminaSal(s: Pick<SalSubappalto, 'id'>): Promise<void> {
    await this.db.subcontract_sals.delete(s.id);
    await this.sync.enqueue(SAL, 'delete', { id: s.id });
    void this.sync.flush();
  }

  // ---- Contabilità attiva --------------------------------------------------------------------------------------

  async documenti(): Promise<{ documenti: DocumentoAttivo[]; offline: boolean }> {
    const pending = await this.sync.pendingByEntity(ATTIVA);
    let offline = false;
    try {
      const remote = await firstValueFrom(
        this.http.get<DocumentoAttivo[]>(`${this.api}/${ATTIVA}`),
      );
      await this.inLocale(this.db.active_documents, remote, pending);
    } catch {
      offline = true;
    }
    const righe = (await this.db.active_documents.toArray()) as unknown as DocumentoAttivo[];
    return {
      documenti: righe.sort(
        (a, b) => b.docDate.localeCompare(a.docDate) || b.number.localeCompare(a.number, 'it'),
      ),
      offline,
    };
  }

  /**
   * Nuovo documento o modifica. L'incasso è una modifica come le altre (campo `collectedOn`): il server lo accetta solo
   * da chi ha `accounting:approve`.
   */
  async salvaDocumento(
    esistente: DocumentoAttivo | null,
    dati: DatiDocumento,
    id: string = uuidv7(),
  ): Promise<DocumentoAttivo> {
    const d: DocumentoAttivo = {
      ...(esistente ?? { id, version: 0, settledAmount: null }),
      ...dati,
      collected: !!dati.collectedOn,
    };
    await this.db.active_documents.put({ ...d });
    await this.sync.enqueue(
      ATTIVA,
      esistente ? 'update' : 'create',
      { id: d.id, ...dati },
      esistente ? { baseVersion: esistente.version } : undefined,
    );
    void this.sync.flush();
    return d;
  }

  async eliminaDocumento(d: Pick<DocumentoAttivo, 'id'>): Promise<void> {
    await this.db.active_documents.delete(d.id);
    await this.sync.enqueue(ATTIVA, 'delete', { id: d.id });
    void this.sync.flush();
  }

  // ---- Situazione del cantiere ---------------------------------------------------------------------------------

  async situazioni(siteId: string): Promise<{ situazioni: Situazione[]; offline: boolean }> {
    const pending = await this.sync.pendingByEntity(SITUAZIONI);
    let offline = false;
    try {
      const remote = await firstValueFrom(
        this.http.get<Situazione[]>(`${this.api}/${SITUAZIONI}`, { params: { siteId } }),
      );
      await this.inLocale(this.db.site_statements, remote, pending, siteId);
    } catch {
      offline = true;
    }
    const righe = (await this.db.site_statements
      .where('siteId')
      .equals(siteId)
      .toArray()) as unknown as Situazione[];
    return { situazioni: righe.sort((a, b) => b.asOf.localeCompare(a.asOf)), offline };
  }

  /**
   * Numeri automatici della situazione in bozza (A1, A4, P1 fino alla data), dal server; offline l'ultimo calcolo
   * scaricato per quel cantiere, data e periodi, con la sua ora (`computedAt`).
   */
  async figure(
    siteId: string,
    asOf: string,
    anni: readonly number[],
  ): Promise<{ figure: FigureSituazione | null; offline: boolean }> {
    const key = `situazione:${siteId}:${asOf}:${anni.join(',')}`;
    let params = new HttpParams().set('siteId', siteId).set('asOf', asOf);
    for (const a of anni) params = params.append('years', String(a));
    try {
      const figure = await firstValueFrom(
        this.http.get<FigureSituazione>(`${this.api}/accounting/statement-figures`, { params }),
      );
      await this.db.accounting_views.put({ key, figure });
      return { figure, offline: false };
    } catch {
      const vista = await this.db.accounting_views.get(key);
      return {
        figure: (vista?.['figure'] as FigureSituazione | undefined) ?? null,
        offline: true,
      };
    }
  }

  /**
   * Nuova situazione o modifica. Conferma e sblocco sono modifiche come le altre (campo `status`): il server le accetta
   * solo da chi ha `accounting:approve`, fotografa i numeri alla conferma e risponde 409 a una modifica di una
   * situazione già confermata. In locale la fotografia arriva con il prossimo caricamento.
   */
  async salvaSituazione(
    esistente: Situazione | null,
    dati: DatiSituazione,
    id: string = uuidv7(),
  ): Promise<Situazione> {
    const profilo = await this.profile.load();
    const adesso = new Date().toISOString();
    const base: Situazione = esistente ?? {
      ...dati,
      id,
      confirmedBy: null,
      confirmedAt: null,
      snapshot: null,
      log: [
        { action: 'created', by: profilo?.userId ?? '', byName: profilo?.name ?? null, at: adesso },
      ],
      version: 0,
    };
    const s: Situazione = {
      ...base,
      ...dati,
      snapshot: dati.status === 'confirmed' ? base.snapshot : null,
    };
    await this.db.site_statements.put({ ...s });
    await this.sync.enqueue(
      SITUAZIONI,
      esistente ? 'update' : 'create',
      { id: s.id, ...dati },
      esistente ? { baseVersion: esistente.version } : undefined,
    );
    void this.sync.flush();
    return s;
  }

  async eliminaSituazione(s: Pick<Situazione, 'id'>): Promise<void> {
    await this.db.site_statements.delete(s.id);
    await this.sync.enqueue(SITUAZIONI, 'delete', { id: s.id });
    void this.sync.flush();
  }

  /** Aggiorna la copia locale senza toccare i record con modifiche ancora in coda. */
  private async inLocale<T extends { id: string; siteId?: string }>(
    tabella: Table<RigaLocale, string>,
    remote: T[],
    pending: Map<string, unknown>,
    soloCantiere?: string,
  ): Promise<void> {
    const tenantId = (await this.profile.load())?.tenant?.id ?? '';
    const toPut = remote.filter((r) => !pending.has(r.id)).map((r) => ({ ...r, tenantId }));
    await this.db.transaction('rw', tabella, async () => {
      const keep = new Set([...pending.keys(), ...toPut.map((r) => r.id)]);
      const chiavi = soloCantiere
        ? await tabella.where('siteId').equals(soloCantiere).primaryKeys()
        : await tabella.toCollection().primaryKeys();
      await tabella.bulkDelete(chiavi.filter((k) => !keep.has(k)));
      await tabella.bulkPut(toPut as unknown as RigaLocale[]);
    });
  }
}
