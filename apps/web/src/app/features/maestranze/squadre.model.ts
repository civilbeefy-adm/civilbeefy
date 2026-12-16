import { ETICHETTE_TIPO, Persona, nomeCompleto } from './personale.service';

/**
 * Squadre (voce 1.12q, ADR 0066): la squadra è un caposquadra con le persone che lo hanno come caposquadra. Non è
 * un'entità: si ricava dall'elenco personale.
 */
export interface SquadraDiCapo {
  capo: Persona;
  membri: Persona[];
}

const perNome = (a: Persona, b: Persona) => nomeCompleto(a).localeCompare(nomeCompleto(b), 'it');

/** Solo il personale della ditta entra nelle squadre (ADR 0066, punto 5; subappalto e cottimo: punto aperto). */
export function assegnabile(p: Persona): boolean {
  return p.active && p.kind === 'company';
}

/** Un caposquadra che guida davvero una squadra: attivo, della ditta e con un cantiere (come `caposquadra_di`, V38). */
function guida(p: Persona): boolean {
  return assegnabile(p) && p.teamLeader && p.siteId !== null;
}

/** «Squadra di Mario Rossi» (nome prima del cognome, come lo scrive il server). */
export function nomeSquadra(capo: Pick<Persona, 'firstName' | 'lastName'>): string {
  return `Squadra di ${capo.firstName} ${capo.lastName}`.trim();
}

/** Le squadre dei caposquadra del cantiere, in ordine di nome, ciascuna con le sue persone. */
export function squadreDelCantiere(persone: readonly Persona[], siteId: string): SquadraDiCapo[] {
  return persone
    .filter((p) => guida(p) && p.siteId === siteId)
    .sort(perNome)
    .map((capo) => ({
      capo,
      membri: persone
        .filter((p) => p.active && !p.teamLeader && p.teamLeaderId === capo.id)
        .sort(perNome),
    }));
}

/**
 * Le persone attive del cantiere e quelle disponibili (senza cantiere) che non guidano né stanno in una squadra.
 * Chi ha ancora come caposquadra qualcuno che non guida più una squadra conta come libero.
 */
export function personeSenzaSquadra(persone: readonly Persona[], siteId: string): Persona[] {
  const capi = new Set(persone.filter(guida).map((p) => p.id));
  return persone
    .filter(
      (p) =>
        p.active &&
        !capi.has(p.id) &&
        !(p.teamLeaderId !== null && capi.has(p.teamLeaderId)) &&
        (p.siteId === siteId || p.siteId === null),
    )
    .sort(perNome);
}

/** Ricerca per nome, cognome, qualifica, ditta o tipo, senza badare a maiuscole e accenti. */
export function corrisponde(p: Persona, testo: string): boolean {
  const cerca = normalizza(testo);
  if (!cerca) {
    return true;
  }
  const dove = normalizza(
    [nomeCompleto(p), p.firstName, p.qualification, p.companyName, ETICHETTE_TIPO[p.kind]].join(
      ' ',
    ),
  );
  return cerca.split(/\s+/).every((parola) => dove.includes(parola));
}

function normalizza(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();
}

const FORMATO_DATA = new Intl.DateTimeFormat('it-IT', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

/** `yyyy-MM-dd` come data italiana (`gg/mm/aaaa`), a mezzogiorno locale: nessuno slittamento per il fuso. */
export function dataItaliana(iso: string): string {
  const [a, m, g] = iso.split('-').map(Number);
  return FORMATO_DATA.format(new Date(a, m - 1, g, 12));
}
