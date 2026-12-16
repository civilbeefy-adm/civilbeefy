import { Persona, TipoPersona, nomeCompleto } from './personale.service';

/** Filtri dell'elenco: «disponibili» sono le persone attive non impegnate su nessun cantiere. */
export type Gruppo = '' | TipoPersona | 'disponibili' | 'impegnati' | 'inattivi';

/**
 * Rispetto al cantiere scelto (voce 1.12i): le persone impegnate lì («In questo cantiere», come prima della voce) o
 * quelle impegnate su un altro cantiere («In altri cantieri», per sapere chi spostare). Con «Tutta l'azienda» (ADR 0064:
 * il cantiere è quello dell'intestazione) si vede l'intero elenco, anche chi è disponibile. Senza cantiere non conta.
 */
export type Dove = 'questo' | 'altri' | 'tutti';

export interface Filtri {
  gruppo: Gruppo;
  ricerca: string;
  /** Id del cantiere, oppure vuoto per tutti. */
  cantiere: string;
  /** Vale solo con un cantiere scelto; se manca è «In questo cantiere». */
  dove?: Dove;
}

/** Vero se la persona è impegnata sul cantiere scelto (`questo`) o su un altro (`altri`). */
export function nelCantiere(p: Persona, cantiere: string, dove: Dove = 'questo'): boolean {
  if (!cantiere || dove === 'tutti') {
    return true;
  }
  return dove === 'questo' ? p.siteId === cantiere : !!p.siteId && p.siteId !== cantiere;
}

/** Vero se la persona rientra nel gruppo. Le persone non attive compaiono solo nel loro gruppo. */
export function nelGruppo(p: Persona, gruppo: Gruppo): boolean {
  if (gruppo === 'inattivi') {
    return !p.active;
  }
  if (!p.active) {
    return false;
  }
  if (gruppo === 'disponibili') {
    return !p.siteId;
  }
  if (gruppo === 'impegnati') {
    return !!p.siteId;
  }
  return !gruppo || p.kind === gruppo;
}

export function filtra(persone: readonly Persona[], f: Filtri): Persona[] {
  const q = f.ricerca.trim().toLowerCase();
  return persone.filter(
    (p) =>
      nelGruppo(p, f.gruppo) &&
      nelCantiere(p, f.cantiere, f.dove) &&
      (!q ||
        [
          nomeCompleto(p),
          `${p.firstName} ${p.lastName}`,
          p.qualification ?? '',
          p.companyName ?? '',
        ].some((v) => v.toLowerCase().includes(q))),
  );
}

/** Quante persone attive in questo cantiere e in altri cantieri, per le etichette del filtro (voce 1.12i). */
export function conteggiCantiere(
  persone: readonly Persona[],
  cantiere: string,
): Record<Dove, number> {
  const attive = persone.filter((p) => p.active);
  return {
    tutti: attive.length,
    questo: attive.filter((p) => nelCantiere(p, cantiere, 'questo')).length,
    altri: attive.filter((p) => nelCantiere(p, cantiere, 'altri')).length,
  };
}

/** Quante persone per ogni gruppo, per le etichette dei filtri. */
export function conteggi(
  persone: readonly Persona[],
): Record<Exclude<Gruppo, ''>, number> & { tutti: number } {
  const n = {
    tutti: 0,
    company: 0,
    subcontract: 0,
    piecework: 0,
    disponibili: 0,
    impegnati: 0,
    inattivi: 0,
  };
  for (const p of persone) {
    for (const g of [
      '',
      'company',
      'subcontract',
      'piecework',
      'disponibili',
      'impegnati',
      'inattivi',
    ] as const) {
      if (nelGruppo(p, g)) {
        n[g || 'tutti']++;
      }
    }
  }
  return n;
}

/** Stato dell'impegno: libero, in corso, in corso senza data di fine, oppure scaduto (la data è passata). */
export type StatoImpegno = 'libero' | 'in-corso' | 'senza-fine' | 'scaduto';

export function statoImpegno(p: Persona, oggi: string): StatoImpegno {
  if (!p.active || !p.siteId) {
    return 'libero';
  }
  if (!p.siteUntil) {
    return 'senza-fine';
  }
  return p.siteUntil < oggi ? 'scaduto' : 'in-corso';
}

/** Da `yyyy-MM-dd` a `gg/mm/aaaa`. */
export function dataBreve(iso: string): string {
  const [a, m, g] = iso.split('-');
  return `${g}/${m}/${a}`;
}

/** Riga sotto il cantiere: «dal 10/12/2026 · fino al 31/03/2027», «fino a data da definire», «scaduto il …». */
export function testoImpegno(p: Persona, oggi: string): string {
  const stato = statoImpegno(p, oggi);
  if (stato === 'libero') {
    return '';
  }
  const dal = p.siteFrom ? `dal ${dataBreve(p.siteFrom)} · ` : '';
  if (stato === 'scaduto') {
    return `${dal}scaduto il ${dataBreve(p.siteUntil!)}`;
  }
  return stato === 'senza-fine'
    ? `${dal}fino a data da definire`
    : `${dal}fino al ${dataBreve(p.siteUntil!)}`;
}

/**
 * Dove sta rispetto alle squadre: in una, senza (la ditta) o fuori squadra (subappalto e cottimo, ADR 0060). Il nome
 * di una squadra di un cantiere fuori dall'ambito dell'utente non arriva (c'è solo l'id): si dice solo che è in squadra.
 */
export function testoSquadra(
  p: Pick<Persona, 'kind' | 'squadId' | 'squadName' | 'teamLeader'>,
): string {
  if (p.squadId) {
    const nome = p.squadName ?? 'Squadra di un altro cantiere';
    return p.teamLeader && p.squadName ? `${nome} · è il caposquadra` : nome;
  }
  return p.kind === 'company' ? 'Senza squadra' : 'Fuori squadra (subappalto e cottimo)';
}
