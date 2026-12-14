import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { API_URL } from '../../core/api/api-url';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { SincronizzazioneService } from '../../core/sincronizzazione/sincronizzazione.service';
import { LOCAL_DB } from '../../db/db-locale';
import { uuidv7 } from '../../shared/uuid';
import { oggiIso } from './personale.service';
import { DatiMembro, DatiSquadra, MembroSquadra, Squadra, spostaGiorno } from './squadre.model';

/**
 * Squadre di cantiere (voce 1.12n). Le letture vengono dal server e, offline, dalla copia locale; le scritture
 * passano solo da `SincronizzazioneService.enqueue()` (la outbox invia `PUT /api/squads/{id}` e
 * `PUT /api/squad-members/{id}`). Le regole (una squadra al giorno, personale della ditta, cantiere fisso) le
 * applica il server, che risponde 409 o 422: la outbox tiene la voce rifiutata con il suo errore.
 */
@Injectable({ providedIn: 'root' })
export class SquadreService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = inject(API_URL);
  private readonly db = inject(LOCAL_DB);
  private readonly sync = inject(SincronizzazioneService);
  private readonly profile = inject(ProfiloService);

  /** Squadre e periodi, dal server se raggiungibile (e aggiorna la copia locale), altrimenti dalla copia locale. */
  async load(): Promise<{ squadre: Squadra[]; membri: MembroSquadra[] }> {
    const [inCodaSquadre, inCodaMembri] = await Promise.all([
      this.sync.pendingByEntity('squads'),
      this.sync.pendingByEntity('squad-members'),
    ]);
    try {
      const [squadre, membri] = await Promise.all([
        firstValueFrom(this.http.get<Squadra[]>(`${this.apiUrl}/squads`)),
        firstValueFrom(this.http.get<MembroSquadra[]>(`${this.apiUrl}/squad-members`)),
      ]);
      const tenantId = (await this.profile.load())?.tenant?.id ?? '';
      await this.db.transaction('rw', this.db.squads, this.db.squad_members, async () => {
        await this.rimpiazza(this.db.squads, squadre, inCodaSquadre, tenantId);
        await this.rimpiazza(this.db.squad_members, membri, inCodaMembri, tenantId);
      });
    } catch {
      // offline: si lavora sulla copia locale
    }
    return this.daLocale();
  }

  /** Crea o modifica una squadra: id UUID v7 dal client, scrittura in outbox. */
  async salvaSquadra(dati: DatiSquadra, esistente?: Squadra): Promise<Squadra> {
    const squadra: Squadra = esistente
      ? { ...esistente, ...dati }
      : { ...dati, id: uuidv7(), version: 0 };
    if (esistente) {
      await this.db.squads.update(squadra.id, { ...dati });
      await this.sync.enqueue(
        'squads',
        'update',
        { id: squadra.id, ...dati },
        { baseVersion: esistente.version },
      );
      // Disattivandola il server chiude i periodi aperti: lo stesso si vede subito anche qui.
      if (esistente.active && !dati.active) {
        await this.chiudiPeriodiAperti(squadra.id);
      }
    } else {
      await this.db.squads.put({ ...squadra });
      await this.sync.enqueue('squads', 'create', { id: squadra.id, ...dati });
    }
    void this.sync.flush();
    return squadra;
  }

  /**
   * Sceglie chi guida la squadra. Il server lo mette in squadra come caposquadra (o lo promuove se già c'è) e fa
   * uscire il vecchio caposquadra: si invia subito, così la tabella dei membri è già aggiornata alla ricarica.
   */
  async impostaCaposquadra(s: Squadra, personaId: string): Promise<void> {
    await this.salvaSquadra(
      { siteId: s.siteId, name: s.name, leaderId: personaId, active: s.active, notes: s.notes },
      s,
    );
    await this.sync.flush();
  }

  /** Cancella la squadra e, come il server, anche i suoi periodi. */
  async eliminaSquadra(s: Squadra): Promise<void> {
    await this.db.squads.delete(s.id);
    const suoi = await this.db.squad_members.where('squadId').equals(s.id).primaryKeys();
    await this.db.squad_members.bulkDelete(suoi);
    await this.sync.enqueue('squads', 'delete', { id: s.id });
    void this.sync.flush();
  }

  /** Mette una persona in squadra dal giorno indicato (fino al giorno indicato, se c'è). */
  async aggiungiMembro(dati: DatiMembro): Promise<MembroSquadra> {
    const membro: MembroSquadra = { ...dati, id: uuidv7(), version: 0 };
    await this.db.squad_members.put({ ...membro });
    await this.sync.enqueue('squad-members', 'create', { id: membro.id, ...dati });
    void this.sync.flush();
    return membro;
  }

  /** Chiude un periodo: `ultimoGiorno` è l'ultimo giorno in squadra. */
  async chiudiPeriodo(m: MembroSquadra, ultimoGiorno: string): Promise<void> {
    await this.db.squad_members.update(m.id, { validUntil: ultimoGiorno });
    await this.sync.enqueue(
      'squad-members',
      'update',
      { id: m.id, ...this.datiDi({ ...m, validUntil: ultimoGiorno }) },
      { baseVersion: m.version },
    );
    void this.sync.flush();
  }

  /**
   * Cambia squadra: chiude il periodo attuale all'`ultimoGiorno` e ne apre un altro nella squadra scelta dal giorno
   * dopo (due scritture in outbox, nell'ordine in cui il server le accetta senza sovrapporle).
   */
  async cambiaSquadra(
    m: MembroSquadra,
    nuovaSquadraId: string,
    ultimoGiorno: string,
  ): Promise<void> {
    await this.chiudiPeriodo(m, ultimoGiorno);
    await this.aggiungiMembro({
      squadId: nuovaSquadraId,
      workerId: m.workerId,
      validFrom: spostaGiorno(ultimoGiorno, 1),
      validUntil: null,
      role: 'worker',
    });
  }

  /** Come fa il server: i periodi aperti finiscono ieri, o spariscono se iniziavano oggi o dopo. */
  private async chiudiPeriodiAperti(squadId: string, oggi: string = oggiIso()): Promise<void> {
    const suoi = (await this.db.squad_members
      .where('squadId')
      .equals(squadId)
      .toArray()) as unknown as MembroSquadra[];
    for (const m of suoi.filter((x) => x.validUntil === null || x.validUntil >= oggi)) {
      if (m.validFrom >= oggi) {
        await this.db.squad_members.delete(m.id);
      } else {
        await this.db.squad_members.update(m.id, { validUntil: spostaGiorno(oggi, -1) });
      }
    }
  }

  private datiDi(m: MembroSquadra): DatiMembro {
    return {
      squadId: m.squadId,
      workerId: m.workerId,
      validFrom: m.validFrom,
      validUntil: m.validUntil,
      role: m.role,
    };
  }

  /** Sostituisce la copia locale con quella del server, senza toccare ciò che è ancora in coda. */
  private async rimpiazza(
    tabella: typeof this.db.squads | typeof this.db.squad_members,
    remote: { id: string }[],
    inCoda: Map<string, unknown>,
    tenantId: string,
  ): Promise<void> {
    const daScrivere = remote.filter((r) => !inCoda.has(r.id)).map((r) => ({ ...r, tenantId }));
    const tieni = new Set([...inCoda.keys(), ...daScrivere.map((r) => r.id)]);
    const vecchie = (await tabella.toCollection().primaryKeys()).filter((k) => !tieni.has(k));
    await tabella.bulkDelete(vecchie);
    await tabella.bulkPut(daScrivere);
  }

  private async daLocale(): Promise<{ squadre: Squadra[]; membri: MembroSquadra[] }> {
    return {
      squadre: (await this.db.squads.toArray()) as unknown as Squadra[],
      membri: (await this.db.squad_members.toArray()) as unknown as MembroSquadra[],
    };
  }
}
