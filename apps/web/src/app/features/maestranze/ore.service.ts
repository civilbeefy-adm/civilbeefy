import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { API_URL } from '../../core/api/api-url';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { SincronizzazioneService } from '../../core/sincronizzazione/sincronizzazione.service';
import { LOCAL_DB, OraLocale } from '../../db/db-locale';
import {
  Rimozione,
  annullaRimozione,
  rimuoviAnnullabile,
} from '../../shared/rimozione-annullabile';
import { TipoPersona } from './personale.service';
import type { Meteo } from '../rapportini/rapportini.service';

/** Persona come la vedono le pagine delle ore: senza costo orario. */
export interface PersonaOre {
  id: string;
  kind: TipoPersona;
  firstName: string;
  lastName: string;
  qualification: string | null;
  companyName: string | null;
  active: boolean;
  siteId: string | null;
  teamLeader: boolean;
  /** Il caposquadra della sua squadra di oggi (nullo per il caposquadra stesso e per chi non è in squadra). */
  teamLeaderId: string | null;
  /** La squadra in cui sta oggi e il suo nome (voce 1.12o). */
  squadId: string | null;
  squadName: string | null;
  /** Ha un utente con cui invia da sé le ore (voce 1.12f); arriva solo nella tabella del capocantiere. */
  sendsOwnHours?: boolean;
}

/** Riga di ore (persona, cantiere, giorno) come la restituisce `GET /api/work-hours`. */
export interface RigaOre {
  id: string;
  workerId: string;
  siteId: string;
  workDate: string;
  workerHours: number | null;
  workerActivity: string | null;
  /** Cassa integrazione proposta dall'operaio (o dal caposquadra per lui), con il motivo. */
  workerCigHours: number | null;
  workerCigReason: MotivoCig | null;
  /** Meteo della giornata indicato dall'operaio (voce 1.12u). */
  workerWeather: Meteo | null;
  workerSentAt: string | null;
  managerHours: number | null;
  managerActivity: string | null;
  /** Cassa integrazione del capocantiere: vuota = vale la proposta dell'operaio. */
  cigHours: number | null;
  cigReason: MotivoCig | null;
  /** Motivo dell'assenza (voce 4.5b): solo con 0 ore del capocantiere. */
  absenceReason: MotivoAssenza | null;
  confirmedBy: string | null;
  confirmedAt: string | null;
  enteredBy: string | null;
  effectiveHours: number | null;
  differs: boolean;
  effectiveCigHours: number | null;
  effectiveCigReason: MotivoCig | null;
  cigDiffers: boolean;
  version: number;
}

/** Motivi dell'assenza di chi ha 0 ore (voce 4.5b). */
export type MotivoAssenza = 'holiday' | 'sick' | 'leave' | 'other_site';

export const MOTIVI_ASSENZA: readonly {
  valore: MotivoAssenza;
  etichetta: string;
  icona: string;
}[] = [
  { valore: 'holiday', etichetta: 'Ferie', icona: 'beach_access' },
  { valore: 'sick', etichetta: 'Malattia', icona: 'medical_services' },
  { valore: 'leave', etichetta: 'Permesso', icona: 'event_busy' },
  { valore: 'other_site', etichetta: 'Altro cantiere', icona: 'swap_horiz' },
];

/** Motivi della cassa integrazione (voce 1.12e). */
export type MotivoCig = 'rain' | 'snow_frost' | 'wind' | 'heat' | 'other';

export const MOTIVI_CIG: readonly { valore: MotivoCig; etichetta: string; icona: string }[] = [
  { valore: 'rain', etichetta: 'Pioggia', icona: 'rainy' },
  { valore: 'snow_frost', etichetta: 'Neve o gelo', icona: 'ac_unit' },
  { valore: 'wind', etichetta: 'Vento forte', icona: 'air' },
  { valore: 'heat', etichetta: 'Caldo eccessivo', icona: 'thermostat' },
  { valore: 'other', etichetta: 'Altro', icona: 'more_horiz' },
];

export function etichettaMotivo(m: MotivoCig | null | undefined): string {
  return MOTIVI_CIG.find((x) => x.valore === m)?.etichetta ?? '';
}

type CampiCig = Pick<RigaOre, 'cigHours' | 'cigReason' | 'workerCigHours' | 'workerCigReason'>;

/** Cassa integrazione che conta: quella del capocantiere se l'ha scritta, altrimenti la proposta. */
export function cigEffettiva(r: CampiCig): { ore: number | null; motivo: MotivoCig | null } {
  return r.cigHours != null
    ? { ore: r.cigHours, motivo: r.cigReason }
    : { ore: r.workerCigHours, motivo: r.workerCigReason };
}

/** Vero se capocantiere e operaio hanno segnato cassa integrazione diversa (ore o motivo): va in giallo. */
export function cigDiversa(r: CampiCig): boolean {
  return (
    r.cigHours != null &&
    r.workerCigHours != null &&
    (r.cigHours !== r.workerCigHours || r.cigReason !== r.workerCigReason)
  );
}

export interface CantiereOre {
  id: string;
  code: string;
  name: string;
}

export interface VistaOre {
  me: PersonaOre | null;
  people: PersonaOre[];
  rows: RigaOre[];
  sites: CantiereOre[];
}

/** Da dove vengono le ore: le proprie (`mine`), la squadra del caposquadra (`team`) o un cantiere (`site`). */
export type Ambito = { tipo: 'mine' } | { tipo: 'team' } | { tipo: 'site'; siteId: string };

/** Valori modificabili dall'operaio (o dal caposquadra per lui). */
export interface DatiOperaio {
  workerHours: number | null;
  workerActivity: string | null;
  workerCigHours: number | null;
  workerCigReason: MotivoCig | null;
  workerWeather: Meteo | null;
  send: boolean;
}

/** Valori del capocantiere: correzione, cassa integrazione (vuota = vale la proposta), conferma. */
export interface DatiCapocantiere {
  managerHours: number | null;
  managerActivity: string | null;
  cigHours: number | null;
  cigReason: MotivoCig | null;
  confirmed: boolean;
  /** Omesso = resta il motivo già salvato; vale solo con 0 ore. */
  absenceReason?: MotivoAssenza | null;
}

const ENTITA = 'work-hours';

/** Ore che contano: quelle del capocantiere se ci sono, altrimenti quelle dell'operaio. */
export function oreEffettive(r: Pick<RigaOre, 'managerHours' | 'workerHours'>): number | null {
  return r.managerHours ?? r.workerHours;
}

/** Vero se l'operaio e il capocantiere hanno segnato ore diverse (la cella va in giallo). */
export function oreDiverse(r: Pick<RigaOre, 'managerHours' | 'workerHours'>): boolean {
  return r.managerHours != null && r.workerHours != null && r.managerHours !== r.workerHours;
}

/**
 * «Da verificare» (voce 1.12f): ore inviate dalla persona che il capocantiere non ha ancora né corretto né
 * confermato. Corrette ma non confermate sono «Da confermare».
 */
export function daVerificare(
  r: Pick<RigaOre, 'workerSentAt' | 'workerHours' | 'managerHours' | 'confirmedAt'>,
): boolean {
  return !!r.workerSentAt && r.workerHours != null && r.managerHours == null && !r.confirmedAt;
}

export function nomePersona(p: Pick<PersonaOre, 'firstName' | 'lastName'>): string {
  return `${p.lastName} ${p.firstName}`.trim();
}

/** Data locale in `yyyy-MM-dd`, spostata di `giorni`. */
export function giornoIso(base: Date | string = new Date(), giorni = 0): string {
  const d = typeof base === 'string' ? new Date(`${base}T12:00:00`) : new Date(base);
  d.setDate(d.getDate() + giorni);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

/** Lunedì della settimana del giorno indicato. */
export function lunedi(giorno: string): string {
  const d = new Date(`${giorno}T12:00:00`);
  return giornoIso(d, -((d.getDay() + 6) % 7));
}

/**
 * Id della riga derivato da persona, cantiere e giorno (UUID versione 8 da SHA-256): operaio e capocantiere che
 * la creano offline su due dispositivi scrivono la stessa riga. Il server unisce comunque per chiave naturale.
 */
export async function idRiga(workerId: string, siteId: string, workDate: string): Promise<string> {
  const dati = new TextEncoder().encode(`work_hours|${workerId}|${siteId}|${workDate}`);
  const b = new Uint8Array(await crypto.subtle.digest('SHA-256', dati)).slice(0, 16);
  b[6] = (b[6] & 0x0f) | 0x80;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** CSV con separatore «;» (Excel in italiano) e numeri con la virgola. */
export function csvOre(vista: VistaOre, righe: RigaOre[]): string {
  const persone = new Map(vista.people.map((p) => [p.id, p]));
  const cantieri = new Map(vista.sites.map((c) => [c.id, c]));
  const num = (n: number | null | undefined) => (n == null ? '' : String(n).replace('.', ','));
  const testo = (s: string | null | undefined) => `"${(s ?? '').replace(/"/g, '""')}"`;
  const intestazione = [
    'Giorno',
    'Cantiere',
    'Persona',
    'Qualifica',
    'Tipo',
    'Ditta',
    'Ore operaio',
    'Ore capocantiere',
    'Ore effettive',
    'Cassa integrazione',
    'Motivo cassa integrazione',
    'Lavorazione',
    'Confermata',
  ];
  const linee = righe.map((r) => {
    const p = persone.get(r.workerId);
    return [
      r.workDate,
      testo(cantieri.get(r.siteId)?.name),
      testo(p ? nomePersona(p) : ''),
      testo(p?.qualification),
      p?.kind === 'company' ? 'Ditta' : p?.kind === 'subcontract' ? 'Subappalto' : 'Cottimo',
      testo(p?.companyName),
      num(r.workerHours),
      num(r.managerHours),
      num(oreEffettive(r)),
      num(cigEffettiva(r).ore),
      testo(etichettaMotivo(cigEffettiva(r).motivo)),
      testo(r.managerActivity ?? r.workerActivity),
      r.confirmedAt ? 'Sì' : 'No',
    ].join(';');
  });
  return [intestazione.join(';'), ...linee].join('\r\n');
}

/**
 * Ore del giorno (voci 1.12b-e). Le letture vengono dal server e, offline, dalla copia locale (righe in
 * `work_hours`, persone e cantieri in `work_hours_views`); le scritture passano solo dalla outbox
 * (`PUT /api/work-hours/{id}` con il ruolo di chi scrive).
 */
@Injectable({ providedIn: 'root' })
export class OreService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = `${inject(API_URL)}/work-hours`;
  private readonly db = inject(LOCAL_DB);
  private readonly sync = inject(SincronizzazioneService);
  private readonly profile = inject(ProfiloService);

  /** Carica una pagina per il periodo indicato; `offline` è vero se i dati vengono solo dal dispositivo. */
  async load(
    ambito: Ambito,
    from: string,
    to: string,
  ): Promise<{ vista: VistaOre; offline: boolean }> {
    const chiave = ambito.tipo === 'site' ? `site:${ambito.siteId}` : ambito.tipo;
    const url =
      ambito.tipo === 'site'
        ? this.apiUrl
        : `${this.apiUrl}/${ambito.tipo === 'mine' ? 'mine' : 'team'}`;
    const params: Record<string, string> = { from, to };
    if (ambito.tipo === 'site') {
      params['siteId'] = ambito.siteId;
    }
    const pending = await this.sync.pendingByEntity(ENTITA);
    let remota: VistaOre;
    try {
      remota = await firstValueFrom(this.http.get<VistaOre>(url, { params }));
    } catch {
      return { vista: await this.fromLocal(chiave, from, to), offline: true };
    }
    const tenantId = (await this.profile.load())?.tenant?.id ?? '';
    const ids = new Set(remota.people.map((p) => p.id));
    await this.db.transaction('rw', this.db.work_hours, this.db.work_hours_views, async () => {
      // Righe della stessa pagina e periodo che il server non ha più (cancellate), tranne quelle ancora in coda.
      const locali = await this.db.work_hours
        .where('workDate')
        .between(from, to, true, true)
        .toArray();
      const remote = new Set(remota.rows.map((r) => r.id));
      const stale = locali
        .filter((r) => this.inAmbito(ambito, r, ids) && !remote.has(r.id) && !pending.has(r.id))
        .map((r) => r.id);
      await this.db.work_hours.bulkDelete(stale);
      await this.db.work_hours.bulkPut(
        remota.rows.filter((r) => !pending.has(r.id)).map((r) => ({ ...r, tenantId })),
      );
      await this.db.work_hours_views.put({
        key: chiave,
        me: remota.me,
        people: remota.people,
        sites: remota.sites,
      });
    });
    return { vista: await this.fromLocal(chiave, from, to), offline: false };
  }

  /** L'operaio (o il caposquadra per lui) segna ore e lavorazione; `send` le invia al capocantiere. */
  async salvaOperaio(
    workerId: string,
    siteId: string,
    workDate: string,
    dati: DatiOperaio,
  ): Promise<RigaOre> {
    const riga = await this.rigaPer(workerId, siteId, workDate);
    const aggiornata: RigaOre = {
      ...riga,
      workerHours: dati.workerHours,
      workerActivity: dati.workerActivity?.trim() || null,
      workerCigHours: dati.workerCigHours,
      workerCigReason: dati.workerCigHours ? dati.workerCigReason : null,
      workerWeather: dati.workerWeather,
      workerSentAt: dati.send ? new Date().toISOString() : null,
    };
    return this.accoda(aggiornata, { role: 'worker', ...dati });
  }

  /** Il capocantiere corregge, segna la cassa integrazione e conferma. */
  async salvaCapocantiere(
    workerId: string,
    siteId: string,
    workDate: string,
    dati: DatiCapocantiere,
  ): Promise<RigaOre> {
    const riga = await this.rigaPer(workerId, siteId, workDate);
    const assenza =
      dati.managerHours === 0 ? (dati.absenceReason ?? riga.absenceReason ?? null) : null;
    const aggiornata: RigaOre = {
      ...riga,
      managerHours: dati.managerHours,
      managerActivity: dati.managerActivity?.trim() || null,
      cigHours: dati.cigHours,
      cigReason: dati.cigHours ? dati.cigReason : null,
      absenceReason: assenza,
      confirmedAt: dati.confirmed ? (riga.confirmedAt ?? new Date().toISOString()) : null,
    };
    return this.accoda(aggiornata, { role: 'manager', ...dati, absenceReason: assenza });
  }

  /**
   * Il capocantiere segna e conferma più persone presenti con le stesse ore in un tocco («Tutti presenti, 8 h» del
   * rapportino, voce 4.5): le scritture partono dopo `ritardoMs` e fino ad allora `annulla()` le ritira e rimette le copie locali
   * di prima. `annulla()` risolve a `false` se almeno una scrittura era già partita (quelle rimaste sono ritirate).
   */
  async segnaPresenti(
    workerIds: string[],
    siteId: string,
    workDate: string,
    ore: number,
    ritardoMs: number,
  ): Promise<{ righe: RigaOre[]; annulla: () => Promise<boolean> }> {
    const righe: RigaOre[] = [];
    const annullabili: { voce: string; prima: RigaOre | null; id: string }[] = [];
    for (const workerId of workerIds) {
      const prima = await this.rigaLocale(workerId, siteId, workDate);
      const riga = prima ?? (await this.rigaPer(workerId, siteId, workDate));
      const { riga: nuova, voce } = await this.scrivi(
        {
          ...riga,
          managerHours: ore,
          absenceReason: null,
          confirmedAt: riga.confirmedAt ?? new Date().toISOString(),
        },
        {
          role: 'manager',
          managerHours: ore,
          managerActivity: riga.managerActivity,
          cigHours: riga.cigHours,
          cigReason: riga.cigReason,
          confirmed: true,
          absenceReason: null,
        },
        ritardoMs,
      );
      righe.push(nuova);
      annullabili.push({ voce, prima: prima ?? null, id: riga.id });
    }
    return {
      righe,
      annulla: async () => {
        let tutte = true;
        for (const a of annullabili) {
          if (!(await this.sync.ritira(a.voce))) {
            tutte = false;
            continue;
          }
          if (a.prima) {
            await this.db.work_hours.put({ ...a.prima });
          } else {
            await this.db.work_hours.delete(a.id);
          }
        }
        return tutte;
      },
    };
  }

  /** Toglie una riga (solo capocantiere): cancellazione logica sul server, annullabile fino all'invio. */
  async remove(riga: RigaOre): Promise<Rimozione<OraLocale>> {
    return rimuoviAnnullabile(this.sync, this.db.work_hours, ENTITA, riga.id);
  }

  async annullaRimozione(rimozione: Rimozione<OraLocale>): Promise<boolean> {
    return annullaRimozione(this.sync, this.db.work_hours, rimozione);
  }

  private async accoda(riga: RigaOre, corpo: Record<string, unknown>): Promise<RigaOre> {
    return (await this.scrivi(riga, corpo)).riga;
  }

  private async scrivi(
    riga: RigaOre,
    corpo: Record<string, unknown>,
    ritardoMs?: number,
  ): Promise<{ riga: RigaOre; voce: string }> {
    const completa: RigaOre = {
      ...riga,
      effectiveHours: oreEffettive(riga),
      differs: oreDiverse(riga),
      effectiveCigHours: cigEffettiva(riga).ore,
      effectiveCigReason: cigEffettiva(riga).motivo,
      cigDiffers: cigDiversa(riga),
    };
    await this.db.work_hours.put({ ...completa });
    const voce = await this.sync.enqueue(
      ENTITA,
      'update',
      {
        id: riga.id,
        workerId: riga.workerId,
        siteId: riga.siteId,
        workDate: riga.workDate,
        ...corpo,
      },
      ritardoMs ? { ritardoMs } : {},
    );
    if (!ritardoMs) {
      void this.sync.flush();
    }
    return { riga: completa, voce: voce.id };
  }

  private async rigaLocale(
    workerId: string,
    siteId: string,
    workDate: string,
  ): Promise<RigaOre | undefined> {
    return (await this.db.work_hours
      .where('workerId')
      .equals(workerId)
      .filter((r) => r.siteId === siteId && r.workDate === workDate)
      .first()) as unknown as RigaOre | undefined;
  }

  private async rigaPer(workerId: string, siteId: string, workDate: string): Promise<RigaOre> {
    const esistente = await this.rigaLocale(workerId, siteId, workDate);
    if (esistente) {
      return esistente;
    }
    return {
      id: await idRiga(workerId, siteId, workDate),
      workerId,
      siteId,
      workDate,
      workerHours: null,
      workerActivity: null,
      workerCigHours: null,
      workerCigReason: null,
      workerWeather: null,
      workerSentAt: null,
      managerHours: null,
      managerActivity: null,
      cigHours: null,
      cigReason: null,
      absenceReason: null,
      confirmedBy: null,
      confirmedAt: null,
      enteredBy: null,
      effectiveHours: null,
      differs: false,
      effectiveCigHours: null,
      effectiveCigReason: null,
      cigDiffers: false,
      version: 0,
    };
  }

  private inAmbito(
    ambito: Ambito,
    r: { siteId: string; workerId: string },
    persone: Set<string>,
  ): boolean {
    return ambito.tipo === 'site' ? r.siteId === ambito.siteId : persone.has(r.workerId);
  }

  private async fromLocal(chiave: string, from: string, to: string): Promise<VistaOre> {
    const salvata = await this.db.work_hours_views.get(chiave);
    const vista = {
      me: (salvata?.['me'] as PersonaOre | null) ?? null,
      people: (salvata?.['people'] as PersonaOre[]) ?? [],
      sites: (salvata?.['sites'] as CantiereOre[]) ?? [],
    };
    const persone = new Set(vista.people.map((p) => p.id));
    const siteId = chiave.startsWith('site:') ? chiave.slice(5) : null;
    const righe = (
      await this.db.work_hours.where('workDate').between(from, to, true, true).toArray()
    )
      .filter((r) => (siteId ? r.siteId === siteId : persone.has(r.workerId)))
      .map((r) => r as unknown as RigaOre)
      .sort((a, b) => a.workDate.localeCompare(b.workDate));
    return { ...vista, rows: righe };
  }
}
