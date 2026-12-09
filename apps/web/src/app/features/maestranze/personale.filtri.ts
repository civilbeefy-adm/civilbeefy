import { Persona, TipoPersona, nomeCompleto } from './personale.service';

/** Filtri dell'elenco: «disponibili» sono le persone attive non impegnate su nessun cantiere. */
export type Gruppo = '' | TipoPersona | 'disponibili' | 'inattivi';

export interface Filtri {
  gruppo: Gruppo;
  ricerca: string;
  /** Id del cantiere, oppure vuoto per tutti. */
  cantiere: string;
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
  return !gruppo || p.kind === gruppo;
}

export function filtra(persone: readonly Persona[], f: Filtri): Persona[] {
  const q = f.ricerca.trim().toLowerCase();
  return persone.filter(
    (p) =>
      nelGruppo(p, f.gruppo) &&
      (!f.cantiere || p.siteId === f.cantiere) &&
      (!q ||
        [
          nomeCompleto(p),
          `${p.firstName} ${p.lastName}`,
          p.qualification ?? '',
          p.companyName ?? '',
        ].some((v) => v.toLowerCase().includes(q))),
  );
}

/** Quante persone per ogni gruppo, per le etichette dei filtri. */
export function conteggi(
  persone: readonly Persona[],
): Record<Exclude<Gruppo, ''>, number> & { tutti: number } {
  const n = { tutti: 0, company: 0, subcontract: 0, piecework: 0, disponibili: 0, inattivi: 0 };
  for (const p of persone) {
    for (const g of [
      '',
      'company',
      'subcontract',
      'piecework',
      'disponibili',
      'inattivi',
    ] as const) {
      if (nelGruppo(p, g)) {
        n[g || 'tutti']++;
      }
    }
  }
  return n;
}
