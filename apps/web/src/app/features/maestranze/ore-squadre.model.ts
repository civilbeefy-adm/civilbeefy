import {
  DatiCapocantiere,
  RigaOre,
  cigDiversa,
  cigEffettiva,
  etichettaMotivo,
  oreDiverse,
} from './ore.service';
import { formatoOre } from './ore-comandi';

/**
 * Stato delle ore di una persona nel giorno, come lo mostra «Gestione squadre» (voce 1.12r). Il colore accompagna
 * sempre il testo.
 */
export type StatoOre = 'da-segnare' | 'non-inviate' | 'inviate' | 'diverse' | 'confermate';

export const ETICHETTE_STATO: Record<StatoOre, string> = {
  'da-segnare': 'Non inviate',
  'non-inviate': 'Salvate, non inviate',
  inviate: 'Inviate, da confermare',
  diverse: 'Diverse da quelle inviate',
  confermate: 'Confermate',
};

export function statoOre(r: RigaOre | undefined): StatoOre {
  if (!r) {
    return 'da-segnare';
  }
  if (r.confirmedAt) {
    return 'confermate';
  }
  if (r.workerSentAt && (oreDiverse(r) || cigDiversa(r))) {
    return 'diverse';
  }
  if (r.workerSentAt) {
    return 'inviate';
  }
  return r.workerHours != null || r.managerHours != null ? 'non-inviate' : 'da-segnare';
}

/**
 * Lo stato in un'unica etichetta per il capocantiere (voce 1.12t): con le ore inviate dentro, così non serve una
 * colonna a parte. Es. «Inviate 8 h, da confermare», «Inviate 8 h, modificate».
 */
export function testoStato(stato: StatoOre, inviate: string | null): string {
  if (inviate && stato === 'inviate') {
    return `Inviate ${inviate}, da confermare`;
  }
  if (inviate && stato === 'diverse') {
    return `Inviate ${inviate}, modificate`;
  }
  return ETICHETTE_STATO[stato];
}

/** Le righe con ore segnate e non ancora confermate: quelle che «Conferma tutte» conferma. */
export function daConfermare(righe: readonly (RigaOre | undefined)[]): RigaOre[] {
  return righe.filter(
    (r): r is RigaOre => !!r && !r.confirmedAt && (r.managerHours != null || r.workerHours != null),
  );
}

/** Ciò che l'operaio ha inviato, in breve: «8 h», «6 h · CIG 2 h pioggia», oppure null se non ha inviato. */
export function inviateInBreve(r: RigaOre | undefined): string | null {
  if (!r?.workerSentAt || r.workerHours == null) {
    return null;
  }
  const cig = r.workerCigHours
    ? ` · CIG ${formatoOre(r.workerCigHours)} h ${etichettaMotivo(r.workerCigReason).toLowerCase()}`
    : '';
  return `${formatoOre(r.workerHours)} h${cig}`;
}

/** Valori di partenza del capocantiere: le sue ore se le ha scritte, altrimenti quelle inviate. */
export function partenzaCapocantiere(r: RigaOre | undefined): {
  ore: number | null;
  cig: number | null;
  motivo: RigaOre['cigReason'];
} {
  const cig = r ? cigEffettiva(r) : { ore: null, motivo: null };
  return {
    ore: r ? (r.managerHours ?? r.workerHours) : null,
    cig: cig.ore,
    motivo: cig.motivo,
  };
}

/** Ciò che il capocantiere cambia in una riga: le ore, la cassa integrazione o la conferma. */
export type CambioCapocantiere = Partial<
  Pick<DatiCapocantiere, 'managerHours' | 'cigHours' | 'cigReason' | 'confirmed'>
>;

/** I valori completi da salvare: quelli cambiati, il resto come è già sulla riga. */
export function datiCapocantiere(
  prima: RigaOre | undefined,
  cambio: CambioCapocantiere,
): DatiCapocantiere {
  return {
    managerHours:
      'managerHours' in cambio ? (cambio.managerHours ?? null) : (prima?.managerHours ?? null),
    managerActivity: prima?.managerActivity ?? null,
    cigHours: 'cigHours' in cambio ? (cambio.cigHours ?? null) : (prima?.cigHours ?? null),
    cigReason: 'cigReason' in cambio ? (cambio.cigReason ?? null) : (prima?.cigReason ?? null),
    confirmed: cambio.confirmed ?? !!prima?.confirmedAt,
  };
}
