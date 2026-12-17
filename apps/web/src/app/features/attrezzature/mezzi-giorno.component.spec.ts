import { CALENDARIO_PREDEFINITO } from '../gantt/gantt.calendario';
import { Attrezzatura, NUOVA } from './attrezzature.model';
import { costoDelGiorno } from './mezzi-giorno.component';

function mezzo(extra: Partial<Attrezzatura>): Attrezzatura {
  return {
    ...NUOVA,
    id: 'm',
    version: 0,
    assignments: [],
    costsVisible: true,
    ...extra,
  } as Attrezzatura;
}

describe('costoDelGiorno (voce 1.16f)', () => {
  const gru = mezzo({
    origin: 'rented',
    rentalFrom: '2026-12-01',
    rentalRate: 3150,
    rentalRateUnit: 'month',
  });

  it('il noleggio costa la quota del giorno lavorativo, con 2 o 8 ore', () => {
    // Dicembre 2026: 21 giorni lavorativi, 3.150 € / 21 = 150 € al giorno.
    expect(costoDelGiorno(gru, 2, '2026-12-14', CALENDARIO_PREDEFINITO).costo).toBe(150);
    expect(costoDelGiorno(gru, 8, '2026-12-14', CALENDARIO_PREDEFINITO).costo).toBe(150);
    expect(costoDelGiorno(gru, 8, '2026-12-08', CALENDARIO_PREDEFINITO)).toEqual({
      costo: 0,
      spiegazione: 'giorno non lavorativo',
    });
    expect(
      costoDelGiorno({ ...gru, returnedOn: '2026-12-10' }, 8, '2026-12-14', CALENDARIO_PREDEFINITO)
        .costo,
    ).toBeNull();
  });

  it('il mezzo di proprietà costa ore × costo orario', () => {
    const escavatore = mezzo({ origin: 'owned', hourlyCost: 45 });
    const r = costoDelGiorno(escavatore, 6.5, '2026-12-14', CALENDARIO_PREDEFINITO);
    expect(r.costo).toBe(292.5);
    expect(r.spiegazione).toMatch(/^6,5 h × /);
  });

  it('niente costo per chi non vede i costi', () => {
    expect(
      costoDelGiorno({ ...gru, costsVisible: false }, 8, '2026-12-14', CALENDARIO_PREDEFINITO)
        .costo,
    ).toBeNull();
  });
});
