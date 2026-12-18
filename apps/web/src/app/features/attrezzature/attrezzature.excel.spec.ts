import { COLONNE, chiaveMatricola, righeExport, righeImport } from './attrezzature.excel';
import { Attrezzatura, DatiAttrezzatura, NUOVA } from './attrezzature.model';

function attrezzatura(campi: Partial<Attrezzatura>): Attrezzatura {
  return {
    ...NUOVA,
    id: crypto.randomUUID(),
    name: 'Escavatore',
    assignments: [],
    costsVisible: true,
    version: 2,
    ...campi,
  };
}

/** Un foglio con le colonne dell'export e le righe date per nome di colonna. */
function foglio(...righe: Partial<Record<(typeof COLONNE)[number], string>>[]): string[][] {
  return [[...COLONNE], ...righe.map((r) => COLONNE.map((c) => r[c] ?? ''))];
}

describe('import del parco da Excel (1.16h)', () => {
  it('20 righe importate due volte danno 20 attrezzature, non 40', () => {
    const righe = Array.from({ length: 20 }, (_, i) =>
      i % 2 === 0
        ? { Nome: `Escavatore ${i}`, 'Matricola o targa': `MT-${i}` }
        : { Nome: `Puntelli ${i}`, Quantità: '25' },
    );
    const prima = righeImport(foglio(...righe), []);
    expect(prima.every((r) => r.esito === 'nuova')).toBe(true);

    // Dopo il primo import il parco ha le 20 attrezzature salvate.
    const parco = prima.map((r) => attrezzatura(r.dati as DatiAttrezzatura));
    const seconda = righeImport(foglio(...righe), parco);
    expect(seconda.map((r) => r.esito)).toEqual(Array(20).fill('invariata'));
    expect(new Set(seconda.map((r) => r.esistente!.id)).size).toBe(20);
  });

  it('riconosce la matricola anche scritta diversa e aggiorna solo le celle piene', () => {
    const gru = attrezzatura({
      name: 'Gru',
      serial: 'AB 123-CD',
      detailed: true,
      hourlyCost: 40,
      notes: 'Revisionata',
    });
    const [r] = righeImport(
      foglio({
        Nome: 'Gru a torre',
        'Matricola o targa': 'ab123cd',
        'Costo orario (€/h)': '45,50',
      }),
      [gru],
    );
    expect(r.esito).toBe('aggiornata');
    expect(r.esistente).toBe(gru);
    expect(r.dati).toEqual(
      expect.objectContaining({
        name: 'Gru a torre',
        serial: 'AB 123-CD',
        hourlyCost: 45.5,
        notes: 'Revisionata',
      }),
    );
    expect(chiaveMatricola('ab 123-cd')).toBe('AB123CD');
  });

  it('senza matricola riconosce dal nome; con più omonimi chiede la matricola', () => {
    const transenne = attrezzatura({ name: 'Transenne', quantity: 40 });
    const [r] = righeImport(foglio({ Nome: 'transenne', Quantità: '50' }), [transenne]);
    expect(r).toEqual(expect.objectContaining({ esito: 'aggiornata', esistente: transenne }));
    expect(r.dati!.quantity).toBe(50);

    const due = [attrezzatura({ name: 'Betoniera' }), attrezzatura({ name: 'Betoniera' })];
    expect(righeImport(foglio({ Nome: 'Betoniera' }), due)[0].errore).toContain('matricola');
  });

  it("una matricola nuova si aggiunge all'unica omonima che non l'ha, invece di duplicarla", () => {
    const senza = attrezzatura({ name: 'Rullo' });
    const [r] = righeImport(foglio({ Nome: 'Rullo', 'Matricola o targa': 'R-9' }), [senza]);
    expect(r).toEqual(expect.objectContaining({ esito: 'aggiornata', esistente: senza }));
    expect(r.dati!.serial).toBe('R-9');
  });

  it('scarta le righe sbagliate con il motivo', () => {
    const noleggio = attrezzatura({ origin: 'rented', serial: 'NOL1', siteId: 's1' });
    const caricata = attrezzatura({
      name: 'Puntelli',
      quantity: 40,
      assignments: [{ id: 'c', equipmentId: 'x', siteId: 's1', quantity: 25, version: 0 }],
    });
    const righe = righeImport(
      foglio(
        { Nome: '' },
        { Nome: 'Pala', Quantità: '2,5' },
        { Nome: 'Pala', Stato: 'rotta' },
        { Nome: 'Pala', 'Scadenza revisione': '31/13/2027' },
        { Nome: 'Pala', 'Con scheda': 'forse' },
        { Nome: 'Pala', 'Con scheda': 'Sì', Quantità: '3' },
        { Nome: 'Cestello', 'Matricola o targa': 'nol1' },
        { Nome: 'Puntelli', Quantità: '10' },
        { Nome: 'Martello', 'Matricola o targa': 'M1' },
        { Nome: 'Martello demolitore', 'Matricola o targa': 'M-1' },
      ),
      [noleggio, caricata],
    );
    expect(righe.map((r) => r.esito)).toEqual([
      'errore',
      'errore',
      'errore',
      'errore',
      'errore',
      'errore',
      'errore',
      'errore',
      'nuova',
      'errore',
    ]);
    expect(righe[0].errore).toBe('manca il nome');
    expect(righe[6].errore).toContain('noleggio');
    expect(righe[7].errore).toContain('caricate 25');
    expect(righe[9].errore).toContain('riga 10');
  });

  it('una nuova con matricola ha la scheda, senza è una riga a quantità; date e stato in italiano', () => {
    const [mezzo, minuteria] = righeImport(
      foglio(
        {
          Nome: 'Autocarro',
          'Matricola o targa': 'FG123AB',
          Stato: 'In manutenzione',
          'Scadenza assicurazione': '15/03/2027',
        },
        { Nome: 'Morsetti', Quantità: '200' },
      ),
      [],
    );
    expect(mezzo.dati).toEqual(
      expect.objectContaining({
        origin: 'owned',
        detailed: true,
        quantity: 1,
        condition: 'maintenance',
        insuranceDue: '2027-03-15',
      }),
    );
    expect(minuteria.dati).toEqual(expect.objectContaining({ detailed: false, quantity: 200 }));
  });

  it('senza la colonna Nome il file non si legge', () => {
    expect(() => righeImport([['Matricola'], ['X1']], [])).toThrow('Nome');
  });
});

describe('export del parco (1.16h)', () => {
  it('reimportato senza modifiche non cambia nulla; senza costi la colonna non c’è', () => {
    const gru = attrezzatura({
      name: 'Gru',
      serial: 'G1',
      detailed: true,
      hourlyCost: 30,
      inspectionDue: '2027-01-31',
    });
    const righe = righeExport([gru], true);
    expect(righe[0]).toHaveLength(COLONNE.length);
    expect(righeExport([gru], false)[0]).toHaveLength(COLONNE.length - 1);
    expect(righeExport([], true)).toHaveLength(1);

    // Come il foglio torna indietro letto da Excel (testi, date gg/mm/aaaa).
    const tabella = righe.map((r) =>
      r.map((c) => {
        if (!c) return '';
        const v = (c as { value: unknown }).value;
        return v instanceof Date
          ? `${v.getDate()}/${v.getMonth() + 1}/${v.getFullYear()}`
          : String(v);
      }),
    );
    expect(righeImport(tabella, [gru])[0].esito).toBe('invariata');
  });
});
