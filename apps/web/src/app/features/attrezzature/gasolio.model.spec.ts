import { MovimentoGasolio, consumi, giacenza, inRiserva, quota } from './gasolio.model';

function mov(p: Partial<MovimentoGasolio>): MovimentoGasolio {
  return {
    id: crypto.randomUUID(),
    tankId: 't1',
    siteId: 's1',
    kind: 'refuel',
    movementDate: '2026-12-10',
    liters: 100,
    equipmentId: 'e1',
    hourMeter: null,
    supplier: null,
    unitPrice: null,
    notes: null,
    version: 0,
    ...p,
  };
}

describe('registro gasolio', () => {
  it('la giacenza è carichi meno rifornimenti della stessa cisterna', () => {
    const lista = [
      mov({ kind: 'load', liters: 1000, equipmentId: null }),
      mov({ liters: 250.5 }),
      mov({ tankId: 't2', kind: 'load', liters: 500, equipmentId: null }),
    ];
    expect(giacenza('t1', lista)).toBe(749.5);
    expect(giacenza('t2', lista)).toBe(500);
  });

  it('il travaso toglie dalla cisterna di partenza e aggiunge a quella di arrivo (voce 1.16i)', () => {
    const lista = [
      mov({ kind: 'load', liters: 2000, equipmentId: null }),
      mov({ tankId: 't2', kind: 'load', liters: 1000, equipmentId: null }),
      mov({ kind: 'transfer', liters: 500, equipmentId: null, targetTankId: 't2' }),
    ];
    expect(giacenza('t1', lista)).toBe(1500);
    expect(giacenza('t2', lista)).toBe(1500);
    expect(consumi(lista)).toEqual([]);
  });

  it('sotto il 20% della capacità la cisterna è in riserva', () => {
    expect(inRiserva({ capacityLiters: 1000, stockLiters: 199 })).toBe(true);
    expect(inRiserva({ capacityLiters: 1000, stockLiters: 200 })).toBe(false);
    expect(quota({ capacityLiters: 1000, stockLiters: 1500 })).toBe(1);
  });

  it('il consumo medio esclude il primo rifornimento', () => {
    const lista = [
      mov({ movementDate: '2026-12-01', liters: 200, hourMeter: 1000 }),
      mov({ movementDate: '2026-12-05', liters: 120, hourMeter: 1010 }),
      mov({ movementDate: '2026-12-09', liters: 80, hourMeter: 1020 }),
      mov({ equipmentId: 'e2', liters: 50, hourMeter: 300 }),
    ];
    const [e1, e2] = consumi(lista);
    // (120 + 80) l in 20 h = 10 l/h; i 200 l del primo pieno non contano.
    expect(e1).toEqual({ equipmentId: 'e1', litri: 400, rifornimenti: 3, litriOra: 10 });
    expect(e2.litriOra).toBeNull();
  });

  it('conta anche i litri dei rifornimenti senza contaore tra due letture', () => {
    const lista = [
      mov({ movementDate: '2026-12-01', hourMeter: 100 }),
      mov({ movementDate: '2026-12-02', liters: 50 }),
      mov({ movementDate: '2026-12-03', liters: 50, hourMeter: 120 }),
    ];
    expect(consumi(lista)[0].litriOra).toBe(5);
  });
});
