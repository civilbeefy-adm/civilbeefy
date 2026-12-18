/**
 * Regole comuni agli import da Excel delle anagrafiche (personale 1.12i, attrezzature 1.16h): lettura
 * dell'intestazione, Sì/No, date e l'esito di ogni riga mostrato nell'anteprima prima di salvare.
 */

export type EsitoImport = 'nuova' | 'aggiornata' | 'invariata' | 'errore';

/** Una riga dell'anteprima: cosa succederà salvando. */
export interface RigaAnteprima {
  /** Numero della riga nel file (la prima è l'intestazione). */
  riga: number;
  nome: string;
  esito: EsitoImport;
  /** Perché la riga è scartata. */
  errore?: string;
  /** Cosa non si è potuto applicare, senza scartare la riga. */
  avviso?: string;
}

/** Testo senza accenti, maiuscole né punteggiatura, per confrontare intestazioni e valori. */
export const normalizza = (t: string) =>
  t
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** Indice di ogni colonna riconosciuta nell'intestazione (nomi già normalizzati). */
export function trovaColonne<C extends string>(
  intestazione: readonly string[],
  nomi: Record<C, readonly string[]>,
): Partial<Record<C, number>> {
  const norm = intestazione.map(normalizza);
  const trovate: Partial<Record<C, number>> = {};
  for (const [campo, alias] of Object.entries(nomi) as [C, readonly string[]][]) {
    const i = norm.findIndex((h) => alias.includes(h));
    if (i >= 0) {
      trovate[campo] = i;
    }
  }
  return trovate;
}

export function siNo(v: string): boolean | null {
  const n = normalizza(v);
  if (['si', 's', 'x', '1', 'vero', 'true'].includes(n)) return true;
  if (['no', 'n', '0', 'falso', 'false'].includes(n)) return false;
  return null;
}

/** Da `gg/mm/aaaa` o `aaaa-mm-gg` (anche con l'ora) a `aaaa-mm-gg`; null se non è una data. */
export function dataDaTesto(v: string): string | null {
  let m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(v);
  if (m) {
    const iso = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    return Number.isNaN(Date.parse(iso)) ? null : iso;
  }
  m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
  return m && !Number.isNaN(Date.parse(m[0])) ? m[0] : null;
}
