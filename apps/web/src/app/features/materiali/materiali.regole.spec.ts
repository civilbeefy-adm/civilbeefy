import {
  Materiale,
  abbinaMateriale,
  bloccoConferma,
  csvMateriali,
  duplica,
  nuovaRiga,
  ripartizione,
  togliRiga,
  valutaQuantita,
  wbsEffettiva,
} from './materiali.service';

describe('valutaQuantita', () => {
  it('calcola le operazioni scritte nel campo quantità', () => {
    expect(valutaQuantita('12*3+4')).toBe(40);
    expect(valutaQuantita('2,5 * 4')).toBe(10);
    expect(valutaQuantita('(10+5)/3')).toBe(5);
    expect(valutaQuantita('100')).toBe(100);
    expect(valutaQuantita('1/3')).toBe(0.333);
  });

  it("rifiuta il testo che non è un'operazione", () => {
    expect(valutaQuantita('')).toBeNull();
    expect(valutaQuantita('alert(1)')).toBeNull();
    expect(valutaQuantita('12*')).toBeNull();
    expect(valutaQuantita('(3+4')).toBeNull();
    expect(valutaQuantita('5/0')).toBeNull();
  });
});

describe('Duplica', () => {
  it('propone la differenza ancora da assegnare: 100 → 60 + 40 → 60 + 25 + 15', () => {
    let righe = [
      nuovaRiga({ description: 'Cemento', quantity: 100, unit: 'sacchi', wbsTaskId: 'scavi' }),
    ];
    righe = duplica(righe, righe[0].id);
    expect(righe.map((r) => r.quantity)).toEqual([100, null]);
    // Il capocantiere scrive 60 nella prima: duplicando di nuovo la proposta è la differenza.
    righe = [{ ...righe[0], quantity: 60 }, righe[1]];
    expect(ripartizione(righe, righe[0].splitGroup!)).toEqual({
      totale: 100,
      assegnato: 60,
      differenza: 40,
    });
    righe = [righe[0], { ...righe[1], quantity: 25 }];
    righe = duplica(righe, righe[1].id);
    expect(righe.map((r) => r.quantity)).toEqual([60, 25, 15]);
    expect(
      righe.every((r) => r.splitGroup === righe[0].splitGroup && r.originalQuantity === 100),
    ).toBe(true);
    // La copia non eredita la voce WBS: serve proprio a cambiarla.
    expect(righe[2].wbsTaskId).toBeNull();
    expect(righe[2].description).toBe('Cemento');
  });

  it('dice quanto manca o quanto è in più', () => {
    let righe = [nuovaRiga({ description: 'Ferro', quantity: 100 })];
    righe = duplica(righe, righe[0].id);
    righe = [
      { ...righe[0], quantity: 70 },
      { ...righe[1], quantity: 50 },
    ];
    expect(ripartizione(righe, righe[0].splitGroup!).differenza).toBe(-20);
  });

  it("togliendo una riga, l'ultima rimasta del gruppo torna una riga normale", () => {
    let righe = [nuovaRiga({ description: 'Sabbia', quantity: 10 })];
    righe = duplica(righe, righe[0].id);
    righe = togliRiga(righe, righe[1].id);
    expect(righe).toHaveLength(1);
    expect(righe[0].splitGroup).toBeNull();
    expect(righe[0].originalQuantity).toBeNull();
  });
});

describe('regole del DDT', () => {
  it('la voce WBS viene dalla riga, altrimenti dal DDT', () => {
    expect(wbsEffettiva(nuovaRiga({ wbsTaskId: 'riga' }), { wbsTaskId: 'ddt' })).toBe('riga');
    expect(wbsEffettiva(nuovaRiga(), { wbsTaskId: 'ddt' })).toBe('ddt');
    expect(wbsEffettiva(nuovaRiga(), { wbsTaskId: null })).toBeNull();
  });

  it('non si conferma senza righe o senza quantità', () => {
    expect(bloccoConferma([])).toContain('almeno una riga');
    expect(bloccoConferma([nuovaRiga({ description: 'Calce', quantity: null })])).toContain(
      'Calce',
    );
    expect(bloccoConferma([nuovaRiga({ description: 'Calce', quantity: 2 })])).toBeNull();
  });

  it('abbina la descrizione al materiale con lo stesso nome', () => {
    const m = { id: 'm1', name: 'Cemento 32,5' } as Materiale;
    expect(abbinaMateriale(' cemento 32,5 ', [m])).toBe(m);
    expect(abbinaMateriale('Cemento', [m])).toBeNull();
  });

  it('esporta i materiali in CSV senza formule e con i costi solo se richiesti', () => {
    const m = {
      name: '=SOMMA',
      unit: 'pz',
      category: null,
      supplierName: null,
      quantityIn: 2.5,
      minStock: null,
      unitCost: 3,
    } as unknown as Materiale;
    const conCosti = csvMateriali([m], true).split('\r\n');
    expect(conCosti[0]).toContain('Costo unitario');
    expect(conCosti[1]).toBe(`"'=SOMMA";"pz";"";"";2,5;;3`);
    expect(csvMateriali([m], false)).not.toContain('Costo');
  });
});
