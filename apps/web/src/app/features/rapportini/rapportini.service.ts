import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { API_URL } from '../../core/api/api-url';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { SincronizzazioneService } from '../../core/sincronizzazione/sincronizzazione.service';
import { LOCAL_DB } from '../../db/db-locale';
import { AllegatiService } from '../../core/allegati/allegati.service';
import { uuidv7 } from '../../shared/uuid';
import { giornoIso } from '../maestranze/ore.service';

export type Meteo = 'sunny' | 'cloudy' | 'rain' | 'snow' | 'wind' | 'fog';
export type TipoGruppo = 'team' | 'person' | 'company';
export type StatoRapportino = 'open' | 'closed';

/** Meteo a pulsanti: icona e testo (lo stato non si legge solo dall'icona). */
export const METEO: readonly { valore: Meteo; etichetta: string; icona: string }[] = [
  { valore: 'sunny', etichetta: 'Sereno', icona: 'wb_sunny' },
  { valore: 'cloudy', etichetta: 'Nuvoloso', icona: 'cloud' },
  { valore: 'rain', etichetta: 'Pioggia', icona: 'umbrella' },
  { valore: 'snow', etichetta: 'Neve', icona: 'ac_unit' },
  { valore: 'wind', etichetta: 'Vento', icona: 'air' },
  { valore: 'fog', etichetta: 'Nebbia', icona: 'foggy' },
];

/** Rapportino come lo restituisce il server: meteo, note e stato (i presenti sono nei gruppi). */
export interface Rapportino {
  id: string;
  siteId: string;
  reportDate: string;
  weather: Meteo | null;
  temperature: number | null;
  weatherNote: string | null;
  notes: string | null;
  status: StatoRapportino;
  closedBy: string | null;
  closedAt: string | null;
  version: number;
}

export interface Lavorazione {
  id: string;
  reportId: string;
  groupKind: TipoGruppo;
  groupKey: string;
  description: string | null;
  version: number;
}

export interface Presente {
  workerId: string;
  name: string;
  qualification: string | null;
  hours: number;
  cigHours: number;
  confirmed: boolean;
}

/** Squadra, persona senza squadra o ditta, con le lavorazioni scritte nelle ore (`suggestion`). */
export interface Gruppo {
  kind: TipoGruppo;
  key: string;
  label: string;
  people: Presente[];
  hours: number;
  cigHours: number;
  suggestion: string | null;
}

export interface CantiereBreve {
  id: string;
  code: string;
  name: string;
}

export type StatoRacconto = 'recorded' | 'transcribing' | 'ready' | 'sorted' | 'failed';

/** Testo proposto dall'IA per un gruppo del rapportino (voce 1.13b). */
export interface ParteProposta {
  kind: TipoGruppo;
  key: string;
  label: string;
  text: string;
  uncertain: boolean;
}

export interface PropostaSmistamento {
  groups: ParteProposta[];
  notes: string | null;
  unassigned: string | null;
}

/** Racconto del capocantiere, a voce o scritto (voce 1.13b). */
export interface Racconto {
  id: string;
  reportId: string;
  siteId: string;
  reportDate: string;
  hasAudio: boolean;
  durationSeconds: number | null;
  text: string | null;
  status: StatoRacconto;
  error: string | null;
  proposal: PropostaSmistamento | null;
  createdBy: string | null;
  createdByName: string | null;
  createdAt: string;
  version: number;
}

/** Entità dell'audio dei racconti (allegati). */
export const ENTITA_AUDIO_RACCONTI = 'daily_report_dictations';

/** Risposta di `GET /api/daily-reports/day`. */
export interface GiornoRapportino {
  site: CantiereBreve;
  date: string;
  report: Rapportino | null;
  groups: Gruppo[];
  works: Lavorazione[];
  unconfirmed: number;
  dictations: Racconto[];
  /** Giorno mai scaricato dal server, aperto sul telefono come bozza (voce 4.4). */
  bozza?: BozzaGiorno;
}

/**
 * Bozza sul telefono: le schede di squadre, persone e ditte vengono dall'ultimo giorno scaricato dello stesso
 * cantiere (`da`, `null` se non ce n'è uno negli ultimi {@link GIORNI_BOZZA} giorni), senza ore; le lavorazioni di quel
 * giorno sono solo proposte (`suggestion`), mai scritte senza un tocco.
 */
export interface BozzaGiorno {
  da: string | null;
}

/** Fino a quanti giorni indietro si cercano le schede da copiare nella bozza. */
export const GIORNI_BOZZA = 7;

export interface Riepilogo {
  date: string;
  reportId: string | null;
  status: StatoRapportino | 'missing';
  weather: Meteo | null;
  people: number;
  hours: number;
}

export interface Archivio {
  site: CantiereBreve;
  days: Riepilogo[];
}

const RAPPORTINI = 'daily-reports';
const LAVORAZIONI = 'daily-report-works';
const RACCONTI = 'daily-report-dictations';

/**
 * Id derivato da un testo (UUID versione 8 da SHA-256): lo stesso rapportino (cantiere e giorno) o la stessa
 * lavorazione (rapportino e gruppo) creati offline su due dispositivi hanno lo stesso id.
 */
export async function idDa(testo: string): Promise<string> {
  const b = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(testo)),
  ).slice(0, 16);
  b[6] = (b[6] & 0x0f) | 0x80;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Gruppi da mostrare: quelli dei presenti più le ditte aggiunte a mano (lavorazioni senza presenti). */
export function gruppiConDitteAggiunte(gruppi: Gruppo[], lavori: Lavorazione[]): Gruppo[] {
  const chiavi = new Set(gruppi.map((g) => `${g.kind}|${g.key}`));
  const aggiunte = lavori
    .filter((l) => !chiavi.has(`${l.groupKind}|${l.groupKey}`))
    .map<Gruppo>((l) => ({
      kind: l.groupKind,
      key: l.groupKey,
      label: l.groupKey,
      people: [],
      hours: 0,
      cigHours: 0,
      suggestion: null,
    }))
    .sort((a, b) => a.label.localeCompare(b.label, 'it'));
  return [...gruppi, ...aggiunte];
}

/** CSV del rapportino con separatore «;» (Excel in italiano) e numeri con la virgola. */
export function csvRapportino(
  g: GiornoRapportino,
  gruppi: Gruppo[],
  lavori: Lavorazione[],
): string {
  // Un testo che inizia con = + - @ Excel lo eseguirebbe come formula: lo si fa precedere da un apostrofo.
  const testo = (s: string | null | undefined) =>
    `"${(s ?? '').replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;
  const num = (n: number) => String(n).replace('.', ',');
  const meteo = METEO.find((m) => m.valore === g.report?.weather)?.etichetta ?? '';
  const descrizione = (x: Gruppo) =>
    lavori.find((l) => l.groupKind === x.kind && l.groupKey === x.key)?.description ?? '';
  const righe = [
    ['Cantiere', testo(`${g.site.code} ${g.site.name}`)].join(';'),
    ['Giorno', g.date].join(';'),
    [
      'Meteo',
      testo(meteo),
      g.report?.temperature != null ? `${num(g.report.temperature)} °C` : '',
      testo(g.report?.weatherNote),
    ].join(';'),
    '',
    ['Gruppo', 'Persona', 'Qualifica', 'Ore', 'Cassa integrazione', 'Lavorazioni'].join(';'),
  ];
  for (const x of gruppi) {
    if (x.people.length === 0) {
      righe.push([testo(x.label), '', '', '', '', testo(descrizione(x))].join(';'));
    }
    x.people.forEach((p, i) =>
      righe.push(
        [
          testo(x.label),
          testo(p.name),
          testo(p.qualification),
          num(p.hours),
          num(p.cigHours),
          i === 0 ? testo(descrizione(x)) : '',
        ].join(';'),
      ),
    );
  }
  righe.push('', ['Note del giorno', testo(g.report?.notes)].join(';'));
  return righe.join('\r\n');
}

/**
 * Rapportini (voce 1.13a). Le letture vengono dal server e, offline, dalla copia locale (`daily_reports`,
 * `daily_report_works` e l'ultima risposta di ogni pagina in `daily_report_views`); le scritture passano solo dalla
 * outbox (`PUT /api/daily-reports/{id}`, `PUT`/`DELETE /api/daily-report-works/{id}`).
 */
@Injectable({ providedIn: 'root' })
export class RapportiniService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = inject(API_URL);
  private readonly db = inject(LOCAL_DB);
  private readonly sync = inject(SincronizzazioneService);
  private readonly profile = inject(ProfiloService);
  private readonly allegati = inject(AllegatiService);

  /** Rapportino di un cantiere in un giorno; `offline` è vero se i dati vengono solo dal dispositivo. */
  async giorno(
    siteId: string,
    date: string,
  ): Promise<{ giorno: GiornoRapportino | null; offline: boolean }> {
    const chiave = `day:${siteId}:${date}`;
    let remoto: GiornoRapportino;
    try {
      remoto = await firstValueFrom(
        this.http.get<GiornoRapportino>(`${this.apiUrl}/daily-reports/day`, {
          params: { siteId, date },
        }),
      );
    } catch {
      return { giorno: await this.giornoLocale(chiave, siteId, date), offline: true };
    }
    const tenantId = await this.tenantId();
    const inCodaR = await this.sync.pendingByEntity(RAPPORTINI);
    const inCodaL = await this.sync.pendingByEntity(LAVORAZIONI);
    const inCodaRac = await this.sync.pendingByEntity(RACCONTI);
    await this.db.transaction(
      'rw',
      [
        this.db.daily_reports,
        this.db.daily_report_works,
        this.db.daily_report_views,
        this.db.daily_report_dictations,
      ],
      async () => {
        if (remoto.report && !inCodaR.has(remoto.report.id)) {
          await this.db.daily_reports.put({ ...remoto.report, tenantId });
        }
        const reportId = remoto.report?.id ?? (await this.idRapportino(siteId, date));
        // Lavorazioni che il server non ha più (tolte altrove), tranne quelle ancora in coda.
        const locali = await this.db.daily_report_works
          .where('reportId')
          .equals(reportId)
          .toArray();
        const remote = new Set(remoto.works.map((l) => l.id));
        await this.db.daily_report_works.bulkDelete(
          locali.filter((l) => !remote.has(l.id) && !inCodaL.has(l.id)).map((l) => l.id),
        );
        await this.db.daily_report_works.bulkPut(
          remoto.works.filter((l) => !inCodaL.has(l.id)).map((l) => ({ ...l, tenantId })),
        );
        const raccontiLocali = await this.db.daily_report_dictations
          .where('reportId')
          .equals(reportId)
          .primaryKeys();
        const raccontiRemoti = new Set((remoto.dictations ?? []).map((r) => r.id));
        await this.db.daily_report_dictations.bulkDelete(
          raccontiLocali.filter((id) => !raccontiRemoti.has(id) && !inCodaRac.has(id)),
        );
        await this.db.daily_report_dictations.bulkPut(
          (remoto.dictations ?? [])
            .filter((r) => !inCodaRac.has(r.id))
            .map((r) => ({ ...r, tenantId })),
        );
        await this.db.daily_report_views.put({
          key: chiave,
          site: remoto.site,
          groups: remoto.groups,
          unconfirmed: remoto.unconfirmed,
        });
      },
    );
    return { giorno: await this.giornoLocale(chiave, siteId, date), offline: false };
  }

  /** Meteo, note, chiusura (`closed`) o riapertura (`open`). */
  async salvaRapportino(
    siteId: string,
    date: string,
    dati: Pick<Rapportino, 'weather' | 'temperature' | 'weatherNote' | 'notes' | 'status'>,
  ): Promise<Rapportino> {
    const esistente = await this.rapportinoLocale(siteId, date);
    const r: Rapportino = {
      id: esistente?.id ?? (await this.idRapportino(siteId, date)),
      siteId,
      reportDate: date,
      closedBy: dati.status === 'closed' ? (esistente?.closedBy ?? null) : null,
      closedAt: dati.status === 'closed' ? (esistente?.closedAt ?? new Date().toISOString()) : null,
      version: esistente?.version ?? 0,
      ...dati,
      weatherNote: dati.weatherNote?.trim() || null,
      notes: dati.notes?.trim() || null,
    };
    await this.db.daily_reports.put({ ...r, tenantId: await this.tenantId() });
    const { id, weather, temperature, weatherNote, notes, status } = r;
    // Dalla versione già nota al server: una modifica fatta su una copia vecchia diventa un conflitto da risolvere
    // (stessa regola della Beta: vince l'ultima, ma chi perde viene avvisato) invece di sovrascrivere.
    // Senza versione solo la prima scrittura di un rapportino nato sul telefono: il server non la lascia riaprire un
    // rapportino chiuso né sovrascrivere meteo e note di un altro (voce 4.4). Le successive in coda ripartono dalla
    // versione che il server restituisce alla prima (alignVersions).
    await this.sync.enqueue(
      RAPPORTINI,
      'update',
      { id, siteId, reportDate: date, weather, temperature, weatherNote, notes, status },
      esistente ? { baseVersion: esistente.version } : {},
    );
    void this.sync.flush();
    return r;
  }

  /** Lavorazioni di un gruppo; la prima scrittura del giorno crea anche il rapportino sul server. */
  async salvaLavorazione(
    siteId: string,
    date: string,
    kind: TipoGruppo,
    key: string,
    description: string | null,
  ): Promise<Lavorazione> {
    const reportId =
      (await this.rapportinoLocale(siteId, date))?.id ?? (await this.idRapportino(siteId, date));
    const esistente = (await this.db.daily_report_works
      .where('reportId')
      .equals(reportId)
      .filter((l) => l.groupKind === kind && l.groupKey === key)
      .first()) as unknown as Lavorazione | undefined;
    const l: Lavorazione = {
      id: esistente?.id ?? (await idDa(`daily_report_works|${reportId}|${kind}|${key}`)),
      reportId,
      groupKind: kind,
      groupKey: key,
      description: description?.trim() || null,
      version: esistente?.version ?? 0,
    };
    await this.db.daily_report_works.put({ ...l, tenantId: await this.tenantId() });
    await this.sync.enqueue(LAVORAZIONI, 'update', {
      id: l.id,
      reportId,
      siteId,
      reportDate: date,
      groupKind: kind,
      groupKey: key,
      description: l.description,
    });
    void this.sync.flush();
    return l;
  }

  /** «Togli questa ditta»: cancellazione logica sul server. */
  async togliLavorazione(l: Lavorazione): Promise<void> {
    await this.db.daily_report_works.delete(l.id);
    await this.sync.enqueue(LAVORAZIONI, 'delete', { id: l.id });
    void this.sync.flush();
  }

  /**
   * Nuovo racconto: scritto, oppure registrato (l'audio aspetta sul dispositivo con gli allegati e, quando arriva, il
   * server lo fa trascrivere). Crea anche il rapportino sul server se non c'è.
   */
  async nuovoRacconto(
    siteId: string,
    date: string,
    testo: string | null,
    audio: { blob: Blob; secondi: number } | null,
  ): Promise<Racconto> {
    const reportId =
      (await this.rapportinoLocale(siteId, date))?.id ?? (await this.idRapportino(siteId, date));
    const me = await this.profile.load();
    const r: Racconto = {
      id: uuidv7(),
      reportId,
      siteId,
      reportDate: date,
      hasAudio: !!audio,
      durationSeconds: audio ? Math.round(audio.secondi) : null,
      text: testo?.trim() || null,
      status: audio && !testo?.trim() ? 'recorded' : 'ready',
      error: null,
      proposal: null,
      createdBy: null,
      createdByName: me?.name ?? null,
      createdAt: new Date().toISOString(),
      version: 0,
    };
    await this.db.daily_report_dictations.put({ ...r, tenantId: me?.tenant?.id ?? '' });
    await this.sync.enqueue(RACCONTI, 'update', {
      id: r.id,
      reportId,
      siteId,
      reportDate: date,
      hasAudio: r.hasAudio,
      durationSeconds: r.durationSeconds,
      text: r.text,
    });
    if (audio) {
      await this.allegati.add(
        ENTITA_AUDIO_RACCONTI,
        r.id,
        new File([audio.blob], `racconto-${date}.wav`, { type: 'audio/wav' }),
      );
    }
    void this.sync.flush();
    return r;
  }

  /** Testo corretto a mano o «aggiunto al rapportino» (`sorted`). */
  async aggiornaRacconto(r: Racconto, text: string | null, status?: 'sorted'): Promise<Racconto> {
    const nuovo: Racconto = {
      ...r,
      text: text?.trim() || null,
      status: status ?? (text?.trim() && r.status !== 'sorted' ? 'ready' : r.status),
    };
    await this.db.daily_report_dictations.put({ ...nuovo, tenantId: await this.tenantId() });
    await this.sync.enqueue(RACCONTI, 'update', {
      id: r.id,
      reportId: r.reportId,
      siteId: r.siteId,
      reportDate: r.reportDate,
      hasAudio: r.hasAudio,
      durationSeconds: r.durationSeconds,
      text: nuovo.text,
      ...(status ? { status } : {}),
    });
    void this.sync.flush();
    return nuovo;
  }

  async eliminaRacconto(r: Racconto): Promise<void> {
    await this.db.daily_report_dictations.delete(r.id);
    await this.sync.enqueue(RACCONTI, 'delete', { id: r.id });
    void this.sync.flush();
  }

  /** «Smista tra le ditte» (serve la rete): la proposta dell'IA, senza scrivere nelle lavorazioni. */
  async smista(r: Racconto, text: string): Promise<Racconto> {
    await this.sync.flush();
    const nuovo = await firstValueFrom(
      this.http.post<Racconto>(`${this.apiUrl}/daily-report-dictations/${r.id}/sort`, { text }),
    );
    await this.db.daily_report_dictations.put({ ...nuovo, tenantId: await this.tenantId() });
    return nuovo;
  }

  /** «Trascrivi di nuovo» (serve la rete). */
  async trascrivi(r: Racconto): Promise<Racconto> {
    await this.sync.flush();
    await this.allegati.uploadPending();
    const nuovo = await firstValueFrom(
      this.http.post<Racconto>(`${this.apiUrl}/daily-report-dictations/${r.id}/transcribe`, {}),
    );
    await this.db.daily_report_dictations.put({ ...nuovo, tenantId: await this.tenantId() });
    return nuovo;
  }

  /** L'audio del racconto, dal dispositivo (se non è ancora partito) o dal server. */
  async audio(r: Racconto): Promise<Blob | null> {
    const allegato = await this.db.attachments
      .where('[entityType+entityId]')
      .equals([ENTITA_AUDIO_RACCONTI, r.id])
      .first();
    return allegato ? this.allegati.fetchFile(allegato) : null;
  }

  /** Archivio di un cantiere tra due giorni (compresi), dal più recente. */
  async archivio(
    siteId: string,
    from: string,
    to: string,
  ): Promise<{ archivio: Archivio | null; offline: boolean }> {
    const chiave = `archive:${siteId}:${from}:${to}`;
    try {
      const a = await firstValueFrom(
        this.http.get<Archivio>(`${this.apiUrl}/daily-reports`, { params: { siteId, from, to } }),
      );
      await this.db.daily_report_views.put({ key: chiave, site: a.site, days: a.days });
      return { archivio: a, offline: false };
    } catch {
      const salvata = await this.db.daily_report_views.get(chiave);
      return {
        archivio: salvata
          ? { site: salvata['site'] as CantiereBreve, days: salvata['days'] as Riepilogo[] }
          : null,
        offline: true,
      };
    }
  }

  /** Invia subito la coda (ad esempio prima di ricaricare dopo una riapertura). */
  invia(): Promise<number> {
    return this.sync.flush();
  }

  private async tenantId(): Promise<string> {
    return (await this.profile.load())?.tenant?.id ?? '';
  }

  /** Id del rapportino di un cantiere e giorno, anche se non esiste ancora (le foto del giorno si legano a questo). */
  idRapportino(siteId: string, date: string): Promise<string> {
    return idDa(`daily_reports|${siteId}|${date}`);
  }

  private async rapportinoLocale(siteId: string, date: string): Promise<Rapportino | undefined> {
    return (await this.db.daily_reports
      .where('siteId')
      .equals(siteId)
      .filter((r) => r.reportDate === date)
      .first()) as unknown as Rapportino | undefined;
  }

  private async giornoLocale(
    chiave: string,
    siteId: string,
    date: string,
  ): Promise<GiornoRapportino | null> {
    const vista = await this.db.daily_report_views.get(chiave);
    const report = (await this.rapportinoLocale(siteId, date)) ?? null;
    if (!vista && date > giornoIso()) {
      return null;
    }
    const prima = vista ? null : await this.schedeDelGiornoPrima(siteId, date);
    const reportId = report?.id ?? (await this.idRapportino(siteId, date));
    const works = (await this.db.daily_report_works
      .where('reportId')
      .equals(reportId)
      .toArray()) as unknown as Lavorazione[];
    const dictations = (
      (await this.db.daily_report_dictations
        .where('reportId')
        .equals(reportId)
        .toArray()) as unknown as Racconto[]
    ).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    return {
      site: (vista?.['site'] as CantiereBreve) ?? { id: siteId, code: '', name: '' },
      date,
      report,
      groups: vista ? (vista['groups'] as Gruppo[]) : (prima?.groups ?? []),
      works,
      unconfirmed: report?.status === 'closed' ? 0 : ((vista?.['unconfirmed'] as number) ?? 0),
      dictations,
      ...(vista ? {} : { bozza: { da: prima?.date ?? null } }),
    };
  }

  /**
   * Schede dell'ultimo giorno scaricato dello stesso cantiere, entro {@link GIORNI_BOZZA} giorni: nomi e qualifiche
   * senza ore (le ore arrivano dal server), le lavorazioni di quel giorno come proposte. Non scrive nulla.
   */
  private async schedeDelGiornoPrima(
    siteId: string,
    date: string,
  ): Promise<{ date: string; groups: Gruppo[] } | null> {
    const prefisso = `day:${siteId}:`;
    const vista = await this.db.daily_report_views
      .where(':id')
      .between(`${prefisso}${giornoIso(date, -GIORNI_BOZZA)}`, `${prefisso}${date}`, true, false)
      .last();
    if (!vista) {
      return null;
    }
    const da = vista.key.slice(prefisso.length);
    const reportId =
      (await this.rapportinoLocale(siteId, da))?.id ?? (await this.idRapportino(siteId, da));
    const lavori = (await this.db.daily_report_works
      .where('reportId')
      .equals(reportId)
      .toArray()) as unknown as Lavorazione[];
    const testo = (g: Pick<Gruppo, 'kind' | 'key'>) =>
      lavori.find((l) => l.groupKind === g.kind && l.groupKey === g.key)?.description ?? null;
    const schede = (vista['groups'] as Gruppo[]).map<Gruppo>((g) => ({
      ...g,
      people: g.people.map((p) => ({ ...p, hours: 0, cigHours: 0, confirmed: true })),
      hours: 0,
      cigHours: 0,
      suggestion: testo(g),
    }));
    const ditte = gruppiConDitteAggiunte(
      schede,
      lavori.filter((l) => l.groupKind === 'company'),
    ).slice(schede.length);
    return {
      date: da,
      groups: [...schede, ...ditte.map((g) => ({ ...g, suggestion: testo(g) }))],
    };
  }
}
