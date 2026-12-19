import type { Cell, Row } from 'write-excel-file/browser';
import { ConsumoMezzo, MovimentoGasolio } from './gasolio.model';

/**
 * Export del registro gasolio in un vero file Excel (.xlsx, come nella Beta), con la libreria `write-excel-file`
 * già usata dalla Contabilità e caricata solo quando serve. Due fogli: i movimenti (travasi compresi, voce 1.16i) e il
 * consumo per mezzo. Prezzo e importo ci sono solo per chi vede i costi.
 */
const TESTATA = '#D9E2F3';

function intestazione(testi: string[]): Row {
  return testi.map((t) => ({ value: t, fontWeight: 'bold', backgroundColor: TESTATA }));
}

function numero(v: number | null | undefined, format = '#,##0.0'): Cell {
  return v == null ? null : { value: v, type: Number, format };
}

export async function esportaGasolio(
  movimenti: readonly MovimentoGasolio[],
  consumi: readonly ConsumoMezzo[],
  cisterna: (id: string) => string,
  mezzo: (id: string | null) => string,
  prezzi: boolean,
  nomeFile: string,
): Promise<void> {
  const { default: writeXlsxFile } = await import('write-excel-file/browser');
  const testa = ['Data', 'Tipo', 'Cisterna', 'Mezzo', 'Litri', 'Contaore (h)', 'Note'];
  if (prezzi) testa.push('Fornitore', 'Prezzo (€/l)', 'Importo (€)');
  const righe: Row[] = [
    intestazione(testa),
    ...[...movimenti]
      .sort((a, b) => a.movementDate.localeCompare(b.movementDate))
      .map((m): Row => {
        const carico = m.kind === 'load';
        const travaso = m.kind === 'transfer';
        const riga: Row = [
          { value: new Date(`${m.movementDate}T00:00:00`), type: Date, format: 'dd/mm/yyyy' },
          { value: carico ? 'Carico' : travaso ? 'Travaso' : 'Rifornimento' },
          {
            value: travaso
              ? `${cisterna(m.tankId)} → ${cisterna(m.targetTankId ?? '')}`
              : cisterna(m.tankId),
          },
          m.kind === 'refuel' ? { value: mezzo(m.equipmentId) } : null,
          // Il travaso resta sul cantiere: i litri sono quelli spostati, senza segno.
          numero(carico || travaso ? m.liters : -m.liters),
          numero(m.hourMeter),
          m.notes ? { value: m.notes } : null,
        ];
        if (prezzi) {
          riga.push(
            m.supplier ? { value: m.supplier } : null,
            numero(m.unitPrice, '#,##0.0000'),
            numero(m.unitPrice == null ? null : m.unitPrice * m.liters, '#,##0.00'),
          );
        }
        return riga;
      }),
  ];
  const consumo: Row[] = [
    intestazione(['Mezzo', 'Rifornimenti', 'Litri dati', 'Consumo medio (l/h)']),
    ...consumi.map((c): Row => [
      { value: mezzo(c.equipmentId) },
      numero(c.rifornimenti, '0'),
      numero(c.litri),
      numero(c.litriOra),
    ]),
  ];
  await writeXlsxFile([
    {
      data: righe,
      sheet: 'Movimenti',
      columns: testa.map((t) => ({ width: Math.max(12, t.length + 2) })),
    },
    {
      data: consumo,
      sheet: 'Consumi',
      columns: [{ width: 32 }, { width: 14 }, { width: 14 }, { width: 22 }],
    },
  ]).toFile(nomeFile);
}
