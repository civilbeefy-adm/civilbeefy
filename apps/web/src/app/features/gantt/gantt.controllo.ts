import { Calendario, giorniTra, lavorativiTra } from './gantt.calendario';
import { Attivita, ordineAttivita } from './gantt.service';

/** Riga della baseline: fotografia di un'attività (voce 1.10d). */
export interface RigaBaseline {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
}

export interface Baseline {
  id: string;
  siteId: string;
  name: string;
  tasks: RigaBaseline[];
  createdAt: string;
  version: number;
}

/** Riga della vista WBS: attività con codice gerarchico («1», «1.2», «1.2.1»). */
export interface RigaWbs {
  attivita: Attivita;
  codice: string;
  livello: number;
  eGruppo: boolean;
  /** Durata in giorni lavorativi (0 per una milestone). */
  giorniLavorativi: number;
}

/** Elenco in ordine di albero (sorelle nell'ordine del Gantt) con il codice WBS di ogni attività. */
export function righeWbs(lista: readonly Attivita[], cal: Calendario): RigaWbs[] {
  const presenti = new Set(lista.map((a) => a.id));
  const figli = (padre: string | null) =>
    lista
      .filter((a) =>
        padre === null ? !a.parentId || !presenti.has(a.parentId) : a.parentId === padre,
      )
      .sort(ordineAttivita);
  const righe: RigaWbs[] = [];
  const visita = (padre: string | null, prefisso: string, livello: number) => {
    figli(padre).forEach((a, i) => {
      const codice = prefisso ? `${prefisso}.${i + 1}` : `${i + 1}`;
      const sotto = figli(a.id);
      righe.push({
        attivita: a,
        codice,
        livello,
        eGruppo: sotto.length > 0,
        giorniLavorativi: a.milestone ? 0 : lavorativiTra(cal, a.startDate, a.endDate),
      });
      visita(a.id, codice, livello + 1);
    });
  };
  visita(null, '', 0);
  return righe;
}

export type StatoConfronto = 'in-linea' | 'in-ritardo' | 'in-anticipo' | 'nuova';

export interface Scostamento {
  /** Giorni di calendario tra l'inizio della baseline e quello attuale (positivo = più tardi). */
  inizio: number;
  fine: number;
  stato: StatoConfronto;
}

/**
 * Confronto tra il piano attuale e una baseline, per attività. La fine decide lo stato (in ritardo se più tardi della
 * baseline, in anticipo se prima); le attività assenti dalla baseline sono «nuova».
 */
export function confrontaConBaseline(
  lista: readonly Attivita[],
  baseline: Baseline,
): Map<string, Scostamento> {
  const base = new Map(baseline.tasks.map((r) => [r.id, r]));
  const risultato = new Map<string, Scostamento>();
  for (const a of lista) {
    const b = base.get(a.id);
    if (!b) {
      risultato.set(a.id, { inizio: 0, fine: 0, stato: 'nuova' });
      continue;
    }
    const inizio = giorniTra(b.startDate, a.startDate);
    const fine = giorniTra(b.endDate, a.endDate);
    risultato.set(a.id, {
      inizio,
      fine,
      stato: fine > 0 ? 'in-ritardo' : fine < 0 ? 'in-anticipo' : 'in-linea',
    });
  }
  return risultato;
}

/** Attività presenti nella baseline e non più nel piano. */
export function rimosseDallaBaseline(
  lista: readonly Attivita[],
  baseline: Baseline,
): RigaBaseline[] {
  const presenti = new Set(lista.map((a) => a.id));
  return baseline.tasks.filter((r) => !presenti.has(r.id));
}

/** Fotografia del piano attuale, da salvare come baseline. */
export function fotografia(lista: readonly Attivita[]): RigaBaseline[] {
  return lista.map((a) => ({ id: a.id, name: a.name, startDate: a.startDate, endDate: a.endDate }));
}

/** «+3 g», «−2 g», «in linea». */
export function etichettaScostamento(giorni: number): string {
  return giorni === 0 ? 'in linea' : `${giorni > 0 ? '+' : '−'}${Math.abs(giorni)} g`;
}

/**
 * PDF di una sola pagina che contiene un'immagine JPEG (nessuna libreria): la pagina ha le proporzioni dell'immagine,
 * a 96 dpi (1 px = 0,75 pt), e stampando si adatta al foglio.
 */
export function pdfDaJpeg(jpeg: Uint8Array, larghezza: number, altezza: number): Uint8Array {
  const w = Math.round(larghezza * 0.75);
  const h = Math.round(altezza * 0.75);
  const enc = new TextEncoder();
  const pezzi: Uint8Array[] = [];
  const offset: number[] = [];
  let lunghezza = 0;
  const scrivi = (p: Uint8Array | string) => {
    const b = typeof p === 'string' ? enc.encode(p) : p;
    pezzi.push(b);
    lunghezza += b.length;
  };
  const oggetto = (n: number, corpo: string) => {
    offset[n] = lunghezza;
    scrivi(`${n} 0 obj\n${corpo}\nendobj\n`);
  };
  scrivi('%PDF-1.4\n');
  oggetto(1, '<< /Type /Catalog /Pages 2 0 R >>');
  oggetto(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  oggetto(
    3,
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`,
  );
  offset[4] = lunghezza;
  scrivi(
    `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${larghezza} /Height ${altezza} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`,
  );
  scrivi(jpeg);
  scrivi('\nendstream\nendobj\n');
  const contenuto = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`;
  oggetto(5, `<< /Length ${contenuto.length} >>\nstream\n${contenuto}\nendstream`);
  const xref = lunghezza;
  let tabella = 'xref\n0 6\n0000000000 65535 f \n';
  for (let n = 1; n <= 5; n++) {
    tabella += `${String(offset[n]).padStart(10, '0')} 00000 n \n`;
  }
  scrivi(`${tabella}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const fuori = new Uint8Array(lunghezza);
  let posizione = 0;
  for (const p of pezzi) {
    fuori.set(p, posizione);
    posizione += p.length;
  }
  return fuori;
}
