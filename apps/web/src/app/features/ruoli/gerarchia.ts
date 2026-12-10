import { Ruolo } from './ruoli.service';

/** Livelli dall'alto in basso; ogni livello elenca i codici dei ruoli che lo occupano. */
export type Livelli = string[][];

type RuoloGerarchia = Pick<Ruolo, 'code' | 'label' | 'hierarchyLevel' | 'kind'>;

/** Gerarchia predefinita (stessa del server, `ModelliRuolo`): Operaio e Subappaltatore / Cottimista pari livello. */
const LIVELLO_PREDEFINITO: Record<string, number> = {
  proprieta: 0,
  amministrativo: 1,
  manager: 2,
  capocantiere: 3,
  caposquadra: 4,
  operaio: 5,
  subappaltatore: 5,
};
const LIVELLO_BASE = 5;

/** Il ruolo di sistema (tutto il catalogo, non dipende da nessuno) non entra mai nei livelli. */
function raggruppa(ruoli: RuoloGerarchia[], livelloDi: (r: RuoloGerarchia) => number): Livelli {
  const perLivello = new Map<number, RuoloGerarchia[]>();
  for (const r of ruoli.filter((x) => x.kind !== 'system')) {
    const l = livelloDi(r);
    perLivello.set(l, [...(perLivello.get(l) ?? []), r]);
  }
  return [...perLivello.entries()]
    .sort(([a], [b]) => a - b)
    .map(([, gruppo]) =>
      gruppo.sort((a, b) => a.label.localeCompare(b.label, 'it')).map((r) => r.code),
    );
}

/** I livelli salvati dall'azienda (i livelli vuoti non esistono: restano solo quelli occupati). */
export function livelliDa(ruoli: RuoloGerarchia[]): Livelli {
  return raggruppa(ruoli, (r) => r.hierarchyLevel ?? LIVELLO_BASE);
}

/** La gerarchia predefinita; un ruolo personalizzato va al livello di base (quello di Operaio). */
export function livelliPredefiniti(ruoli: RuoloGerarchia[]): Livelli {
  return raggruppa(ruoli, (r) => LIVELLO_PREDEFINITO[r.code] ?? LIVELLO_BASE);
}

export function uguali(a: Livelli, b: Livelli): boolean {
  return (
    a.length === b.length &&
    a.every((l, i) => l.length === b[i].length && l.every((c, j) => c === b[i][j]))
  );
}

export function indiceLivello(livelli: Livelli, code: string): number {
  return livelli.findIndex((l) => l.includes(code));
}

function copiaSenza(livelli: Livelli, code: string): Livelli {
  return livelli.map((l) => l.filter((c) => c !== code));
}

/** Mette il ruolo nel livello indicato (indice nei livelli attuali); un livello rimasto vuoto sparisce. */
export function spostaInLivello(livelli: Livelli, code: string, destinazione: number): Livelli {
  if (indiceLivello(livelli, code) < 0 || destinazione < 0 || destinazione >= livelli.length) {
    return livelli;
  }
  const copia = copiaSenza(livelli, code);
  copia[destinazione].push(code);
  return copia.filter((l) => l.length > 0);
}

/** Crea un livello nuovo con il solo ruolo, nella posizione indicata (0 = sopra tutti, n = sotto tutti). */
export function nuovoLivello(livelli: Livelli, code: string, posizione: number): Livelli {
  if (indiceLivello(livelli, code) < 0) {
    return livelli;
  }
  const copia = copiaSenza(livelli, code);
  copia.splice(Math.min(Math.max(posizione, 0), copia.length), 0, [code]);
  return copia.filter((l) => l.length > 0);
}

/** Il ruolo passa al livello sopra (si unisce ai ruoli che ci sono). */
export function alza(livelli: Livelli, code: string): Livelli {
  const i = indiceLivello(livelli, code);
  return i > 0 ? spostaInLivello(livelli, code, i - 1) : livelli;
}

/** Il ruolo passa al livello sotto. */
export function abbassa(livelli: Livelli, code: string): Livelli {
  const i = indiceLivello(livelli, code);
  return i >= 0 && i < livelli.length - 1 ? spostaInLivello(livelli, code, i + 1) : livelli;
}

/** Il ruolo lascia i pari livello e ne occupa uno suo, subito sotto. */
export function separa(livelli: Livelli, code: string): Livelli {
  const i = indiceLivello(livelli, code);
  return i >= 0 && livelli[i].length > 1 ? nuovoLivello(livelli, code, i + 1) : livelli;
}

export interface Parentela {
  superiori: Set<string>;
  inferiori: Set<string>;
  pari: Set<string>;
  /** Ruoli del livello subito sopra e subito sotto: «risponde a» e «coordina». */
  rispondeA: string[];
  coordina: string[];
}

/** Chi sta sopra, sotto e allo stesso livello di un ruolo. */
export function parentela(livelli: Livelli, code: string): Parentela {
  const i = indiceLivello(livelli, code);
  const vuota: Parentela = {
    superiori: new Set(),
    inferiori: new Set(),
    pari: new Set(),
    rispondeA: [],
    coordina: [],
  };
  if (i < 0) {
    return vuota;
  }
  return {
    superiori: new Set(livelli.slice(0, i).flat()),
    inferiori: new Set(livelli.slice(i + 1).flat()),
    pari: new Set(livelli[i].filter((c) => c !== code)),
    rispondeA: livelli[i - 1] ?? [],
    coordina: livelli[i + 1] ?? [],
  };
}
