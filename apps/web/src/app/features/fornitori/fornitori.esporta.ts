import type { Row } from 'write-excel-file/browser';
import { Azienda, MODULI, etichettaCategoria } from './fornitori.regole';

const INTESTAZIONE = [
  'Azienda',
  'Categoria',
  'Partita IVA',
  'Città',
  'Indirizzo',
  'Referente',
  'Telefono',
  'Email',
  'PEC',
  'Sito',
  'Valutazione (0-5)',
  'Cosa fa o vende',
  'Già usata per',
  'Trovata in',
  'Scheda',
  'Note',
];

/** Righe del file Excel dell'Indagine di mercato (le aziende filtrate, nell'ordine dell'elenco). */
export function righeExcel(aziende: readonly Azienda[]): Row[] {
  const t = (s: string | null | undefined) => (s ? { value: s } : null);
  return [
    INTESTAZIONE.map((value) => ({ value, fontWeight: 'bold' as const })),
    ...aziende.map((a): Row => [
      t(a.name),
      t(etichettaCategoria(a.category)),
      t(a.vatNumber),
      t(a.city),
      t(a.address),
      t(a.contactName),
      t(a.phone),
      t(a.email),
      t(a.pec),
      t(a.website),
      a.rating == null ? null : { value: a.rating, type: Number },
      t(a.keywords),
      t(a.usedFor.join(', ')),
      t(a.foundIn.map((m) => MODULI[m] ?? m).join(', ')),
      t(a.toComplete ? 'Da completare' : 'Completa'),
      t(a.notes),
    ]),
  ];
}

/** Scarica il file .xlsx (libreria `write-excel-file`, MIT, caricata solo quando serve). */
export async function esportaExcel(aziende: readonly Azienda[]): Promise<void> {
  const { default: writeXlsxFile } = await import('write-excel-file/browser');
  await writeXlsxFile(righeExcel(aziende), {
    sheet: 'Aziende',
    columns: [32, 18, 14, 16, 28, 20, 16, 26, 26, 24, 10, 36, 36, 24, 14, 36].map((width) => ({
      width,
    })),
  }).toFile('indagine-di-mercato.xlsx');
}
