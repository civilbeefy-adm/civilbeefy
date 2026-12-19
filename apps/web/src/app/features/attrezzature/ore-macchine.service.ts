import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { API_URL } from '../../core/api/api-url';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { SincronizzazioneService } from '../../core/sincronizzazione/sincronizzazione.service';
import { LOCAL_DB } from '../../db/db-locale';
import { uuidv7 } from '../../shared/uuid';
import { CALENDARIO_PREDEFINITO, Calendario } from '../gantt/gantt.calendario';
import { ModoOre, OraMacchina, dividiOre, oreConfermate } from './attrezzature.model';
import { APPROVA_ORE } from './da-gestire.service';

const ORE = 'equipment-hours';
const IMPOSTAZIONI = 'equipment-hours-settings';

/** Come si segnano le ore sul cantiere, con il suo calendario lavorativo (voce 1.16l). */
export interface ImpostazioneOre {
  mode: ModoOre;
  calendario: Calendario;
}

/**
 * Ore delle macchine (voce 1.16c), dal registro delle Attrezzature e dal rapportino del giorno. Le letture vengono
 * dal server e, offline, dalla copia locale; le scritture passano solo dalla outbox (`PUT`/`DELETE` idempotenti su
 * `/api/equipment-hours`). Una riga per mezzo e giorno: segnare di nuovo lo stesso mezzo nello stesso giorno ne
 * sostituisce le ore. Chi ha `equipment-hours:approve` (capocantiere) scrive ore confermate; gli altri (caposquadra)
 * una proposta «in attesa di conferma» che non conta finché il capocantiere non la conferma (voce 1.16g).
 */
@Injectable({ providedIn: 'root' })
export class OreMacchineService {
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_URL);
  private readonly db = inject(LOCAL_DB);
  private readonly sync = inject(SincronizzazioneService);
  private readonly profile = inject(ProfiloService);

  /** Ore di un cantiere tra due giorni compresi (`yyyy-MM-dd`). */
  async load(
    siteId: string,
    dal: string,
    al: string,
  ): Promise<{ ore: OraMacchina[]; offline: boolean }> {
    const pending = await this.sync.pendingByEntity(ORE);
    let remote: OraMacchina[];
    try {
      const params = new HttpParams().set('siteId', siteId).set('from', dal).set('to', al);
      remote = await firstValueFrom(this.http.get<OraMacchina[]>(`${this.api}/${ORE}`, { params }));
    } catch {
      return { ore: await this.locali(siteId, dal, al), offline: true };
    }
    const tenantId = (await this.profile.load())?.tenant?.id ?? '';
    // Una riga per mezzo e giorno: finché la riga locale di quel mezzo e giorno è in coda, vale quella (il server
    // l'unirà alla sua); così non compaiono due righe per lo stesso mezzo nello stesso giorno.
    const inCoda = new Set(
      (await this.periodo(siteId, dal, al).toArray())
        .filter((o) => pending.has(o.id))
        .map((o) => `${o.equipmentId}|${o.workDate}`),
    );
    const toPut = remote
      .filter((r) => !pending.has(r.id) && !inCoda.has(`${r.equipmentId}|${r.workDate}`))
      .map((r) => ({ ...r, tenantId }));
    await this.db.transaction('rw', this.db.equipment_hours, async () => {
      // Solo il cantiere e il periodo letti: le altre settimane restano in copia per l'uso offline.
      const keep = new Set([...pending.keys(), ...toPut.map((r) => r.id)]);
      const stale = (await this.periodo(siteId, dal, al).primaryKeys()).filter((k) => !keep.has(k));
      await this.db.equipment_hours.bulkDelete(stale);
      await this.db.equipment_hours.bulkPut(toPut);
    });
    return { ore: await this.locali(siteId, dal, al), offline: false };
  }

  /** Segna le ore di un mezzo in un giorno: riusa la riga che c'è già per quel mezzo e giorno. */
  async segna(
    esistenti: readonly OraMacchina[],
    dati: Pick<OraMacchina, 'equipmentId' | 'siteId' | 'workDate' | 'hours' | 'source'> & {
      notes?: string | null;
    },
  ): Promise<OraMacchina> {
    const prima = esistenti.find(
      (o) => o.equipmentId === dati.equipmentId && o.workDate === dati.workDate,
    );
    const approva = this.puoConfermare();
    const confermate = approva ? dati.hours : (prima?.approvedHours ?? null);
    const riga: OraMacchina = {
      notes: null,
      ...dati,
      approvedHours: confermate,
      pending: confermate !== dati.hours,
      id: prima?.id ?? uuidv7(),
      version: prima?.version ?? 0,
    };
    await this.db.equipment_hours.put({ ...riga });
    const corpo = {
      id: riga.id,
      equipmentId: riga.equipmentId,
      siteId: riga.siteId,
      workDate: riga.workDate,
      hours: riga.hours,
      source: riga.source,
      notes: riga.notes,
    };
    await this.sync.enqueue(ORE, prima ? 'update' : 'create', corpo);
    void this.sync.flush();
    return riga;
  }

  /** Conferma le ore proposte dal caposquadra così come sono (voce 1.16g): il capocantiere le riscrive. */
  conferma(esistenti: readonly OraMacchina[], o: OraMacchina): Promise<OraMacchina> {
    const { equipmentId, siteId, workDate, hours, source, notes } = o;
    return this.segna(esistenti, { equipmentId, siteId, workDate, hours, source, notes });
  }

  /** Conferma e correzione delle ore del caposquadra (Capocantiere, Manager e Proprietà nei ruoli standard). */
  puoConfermare(): boolean {
    return this.profile.hasPermission(APPROVA_ORE);
  }

  /**
   * Manda subito la coda al server. Serve prima di rileggere le ore: se il server ha unito l'invio a una riga già
   * esistente (stesso mezzo e giorno da un altro dispositivo), la rilettura porta l'id giusto, e «Togli» lo cancella.
   */
  async invia(): Promise<void> {
    await this.sync.flush().catch(() => 0);
  }

  async cancella(o: OraMacchina): Promise<void> {
    await this.db.equipment_hours.delete(o.id);
    await this.sync.enqueue(ORE, 'delete', { id: o.id });
    void this.sync.flush();
  }

  /**
   * Come si segnano le ore sul cantiere (voce 1.16l), con il calendario lavorativo per dividere i totali: dal server,
   * altrimenti dalla copia locale, altrimenti «ogni giorno» con il calendario predefinito.
   */
  async loadImpostazione(siteId: string): Promise<ImpostazioneOre> {
    try {
      const remota = await firstValueFrom(
        this.http.get<Record<string, unknown>>(`${this.api}/${IMPOSTAZIONI}/${siteId}`),
      );
      if (!(await this.sync.pendingByEntity(IMPOSTAZIONI)).has(siteId)) {
        const tenantId = (await this.profile.load())?.tenant?.id ?? '';
        await this.db.equipment_hours_settings.put({ ...remota, id: siteId, siteId, tenantId });
      }
    } catch {
      // Offline: si usa la copia locale.
    }
    const l = (await this.db.equipment_hours_settings.get(siteId)) as
      | {
          mode?: ModoOre;
          workDays?: number[];
          nationalHolidays?: boolean;
          closures?: { from: string; to: string }[];
        }
      | undefined;
    if (!l?.workDays) {
      return { mode: l?.mode ?? 'daily', calendario: CALENDARIO_PREDEFINITO };
    }
    return {
      mode: l.mode ?? 'daily',
      calendario: {
        workDays: l.workDays,
        nationalHolidays: l.nationalHolidays ?? true,
        closures: (l.closures ?? []).map((c) => ({ from: c.from, to: c.to, label: '' })),
      },
    };
  }

  /** Cambia come si segnano le ore sul cantiere (solo chi conferma le ore): passa dalla outbox, vale anche offline. */
  async salvaModo(siteId: string, mode: ModoOre): Promise<void> {
    const prima = await this.db.equipment_hours_settings.get(siteId);
    await this.db.equipment_hours_settings.put({ ...prima, id: siteId, siteId, mode });
    await this.sync.enqueue(IMPOSTAZIONI, 'update', { id: siteId, mode });
    void this.sync.flush();
  }

  /**
   * Segna il totale di un mezzo per una settimana o un mese (voce 1.16l): lo divide in parti uguali sui giorni
   * lavorativi e riscrive tutto il periodo (decisione di Alex del 19/12/2026), togliendo le ore degli altri giorni.
   * Restituisce le righe del periodo dopo la modifica, oppure il motivo per cui non si può.
   */
  async segnaPeriodo(
    esistenti: readonly OraMacchina[],
    dati: {
      equipmentId: string;
      siteId: string;
      giorni: readonly string[];
      lavorativi: readonly string[];
    },
    totale: number,
  ): Promise<{ ore: OraMacchina[] } | { errore: string }> {
    const divise = dividiOre(totale, dati.lavorativi);
    if (!divise) {
      return {
        errore: dati.lavorativi.length
          ? `Al massimo ${dati.lavorativi.length * 24} ore: 24 per ognuno dei ${dati.lavorativi.length} giorni lavorativi`
          : 'Nel periodo non ci sono giorni lavorativi',
      };
    }
    const nelPeriodo = esistenti.filter(
      (o) => o.equipmentId === dati.equipmentId && dati.giorni.includes(o.workDate),
    );
    const daTogliere = nelPeriodo.filter((o) => !divise.has(o.workDate));
    if (!this.puoConfermare() && daTogliere.some((o) => oreConfermate(o) != null)) {
      return { errore: 'Le ore già confermate le toglie il capocantiere' };
    }
    let lista = [...esistenti];
    for (const o of daTogliere) {
      await this.cancella(o);
      lista = lista.filter((x) => x.id !== o.id);
    }
    for (const [workDate, hours] of divise) {
      const prima = nelPeriodo.find((o) => o.workDate === workDate);
      if (
        prima?.hours === hours &&
        prima.siteId === dati.siteId &&
        !(prima.pending && this.puoConfermare())
      ) {
        continue;
      }
      const riga = await this.segna(lista, {
        equipmentId: dati.equipmentId,
        siteId: dati.siteId,
        workDate,
        hours,
        source: 'register',
        notes: prima?.notes ?? null,
      });
      lista = [...lista.filter((x) => x.id !== riga.id), riga];
    }
    return { ore: lista };
  }

  private periodo(siteId: string, dal: string, al: string) {
    return this.db.equipment_hours
      .where('[siteId+workDate]')
      .between([siteId, dal], [siteId, al], true, true);
  }

  private async locali(siteId: string, dal: string, al: string): Promise<OraMacchina[]> {
    const righe = (await this.periodo(siteId, dal, al).toArray()) as unknown as OraMacchina[];
    return righe.sort((x, y) => x.workDate.localeCompare(y.workDate));
  }
}
