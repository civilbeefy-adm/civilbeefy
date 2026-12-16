import { Injectable, inject } from '@angular/core';
import { LOCAL_DB } from '../../db/db-locale';
import { Persona, PersonaleService, datiDi, oggiIso } from './personale.service';

/**
 * Squadre del caposquadra (voce 1.12q, ADR 0066). Non c'è un'entità squadra: ogni azione è un salvataggio della
 * scheda persona (`PersonaleService.save`, quindi outbox e `PUT /api/workers/{id}`). Il server applica le regole:
 * chi entra in una squadra prende il cantiere del caposquadra, e revocando un caposquadra le sue persone tornano
 * libere (la copia locale le libera subito, il server cambia la loro versione).
 */
@Injectable({ providedIn: 'root' })
export class SquadreService {
  private readonly personale = inject(PersonaleService);
  private readonly db = inject(LOCAL_DB);

  /** Nomina caposquadra sul cantiere: se era disponibile o altrove, da oggi è su questo cantiere. */
  async nomina(p: Persona, siteId: string, oggi: string = oggiIso()): Promise<void> {
    const giaLi = p.siteId === siteId;
    await this.personale.save(p, {
      ...datiDi(p),
      teamLeader: true,
      teamLeaderId: null,
      siteId,
      siteFrom: giaLi ? p.siteFrom : oggi,
      siteUntil: giaLi ? p.siteUntil : null,
    });
  }

  /** Revoca il caposquadra: resta sul cantiere, le sue persone tornano libere. */
  async revoca(capo: Persona): Promise<void> {
    await this.personale.save(capo, { ...datiDi(capo), teamLeader: false });
    await this.db.workers
      .filter((w) => w['teamLeaderId'] === capo.id)
      .modify({ teamLeaderId: null });
  }

  /** Mette la persona nella squadra del caposquadra, sul suo cantiere. */
  async assegna(p: Persona, capo: Persona): Promise<void> {
    await this.personale.save(p, {
      ...datiDi(p),
      teamLeader: false,
      teamLeaderId: capo.id,
      siteId: capo.siteId,
      siteFrom: capo.siteFrom,
      siteUntil: capo.siteUntil,
    });
  }

  /** Toglie la persona dalla squadra: resta sul cantiere, tra le persone senza squadra. */
  async togli(p: Persona): Promise<void> {
    await this.personale.save(p, { ...datiDi(p), teamLeaderId: null });
  }
}
