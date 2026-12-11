import { CALENDARIO_PREDEFINITO } from './gantt.calendario';
import { percorsoCritico, ricalcolaSuccessive } from './gantt.pianificazione';
import { Attivita, Collegamento } from './gantt.service';

const cal = CALENDARIO_PREDEFINITO;

function att(
  id: string,
  inizio: string,
  fine: string,
  links: Collegamento[] = [],
  extra: Partial<Attivita> = {},
): Attivita {
  return {
    id,
    siteId: 's',
    parentId: null,
    name: id,
    startDate: inizio,
    endDate: fine,
    progress: 0,
    milestone: false,
    color: null,
    assignee: null,
    links,
    notes: null,
    version: 0,
    sortOrder: 0,
    ...extra,
  };
}
const fs = (id: string, lag = 0): Collegamento => ({ id, type: 'FS', lag });

describe('gantt.pianificazione — ricalcolo', () => {
  it('sposta in avanti la successiva fine-inizio, saltando il weekend', () => {
    // A: lun 14 → ven 18 dic 2026, già spostata di una settimana; B (3 giorni) dipendeva da A.
    const lista = [
      att('a', '2026-12-14', '2026-12-18'),
      att('b', '2026-12-15', '2026-12-17', [fs('a')]),
    ];
    expect(ricalcolaSuccessive(lista, cal)).toEqual([
      { id: 'b', startDate: '2026-12-21', endDate: '2026-12-23' },
    ]);
  });

  it('non anticipa mai e non cambia ciò che già rispetta i vincoli', () => {
    const lista = [
      att('a', '2026-12-14', '2026-12-15'),
      att('b', '2027-01-11', '2027-01-12', [fs('a')]),
    ];
    expect(ricalcolaSuccessive(lista, cal)).toEqual([]);
  });

  it('applica il ritardo in giorni lavorativi', () => {
    const lista = [
      att('a', '2026-12-14', '2026-12-14'),
      att('b', '2026-12-14', '2026-12-14', [fs('a', 2)]),
    ];
    // a finisce lunedì 14; +1 per il giorno dopo, +2 di ritardo → giovedì 17.
    expect(ricalcolaSuccessive(lista, cal)[0]).toMatchObject({ id: 'b', startDate: '2026-12-17' });
  });

  it('gestisce inizio-inizio e fine-fine', () => {
    const lista = [
      att('a', '2026-12-14', '2026-12-18'),
      att('ss', '2026-12-14', '2026-12-15', [{ id: 'a', type: 'SS', lag: 2 }]),
      att('ff', '2026-12-14', '2026-12-15', [{ id: 'a', type: 'FF', lag: 0 }]),
    ];
    const r = ricalcolaSuccessive(lista, cal);
    expect(r.find((x) => x.id === 'ss')).toMatchObject({
      startDate: '2026-12-16',
      endDate: '2026-12-17',
    });
    // FF: finisce venerdì 18 come A, durata 2 giorni → inizia giovedì 17.
    expect(r.find((x) => x.id === 'ff')).toMatchObject({
      startDate: '2026-12-17',
      endDate: '2026-12-18',
    });
  });

  it('propaga la catena e tiene ferma una milestone sul giorno', () => {
    const lista = [
      att('a', '2026-12-14', '2026-12-18'),
      att('b', '2026-12-14', '2026-12-15', [fs('a')]),
      att('m', '2026-12-16', '2026-12-16', [fs('b')], { milestone: true }),
    ];
    const r = ricalcolaSuccessive(lista, cal);
    expect(r.map((x) => x.id)).toEqual(['b', 'm']);
    expect(r[1].startDate).toBe(r[1].endDate);
  });

  it('ignora i collegamenti circolari e i raggruppamenti', () => {
    const ciclo = [
      att('a', '2026-12-14', '2026-12-15', [fs('b')]),
      att('b', '2026-12-16', '2026-12-17', [fs('a')]),
    ];
    expect(ricalcolaSuccessive(ciclo, cal)).toEqual([]);
    const gruppo = [
      att('g', '2026-12-14', '2026-12-18'),
      att('f', '2026-12-14', '2026-12-15', [], { parentId: 'g' }),
    ];
    expect(ricalcolaSuccessive(gruppo, cal)).toEqual([]);
  });
});

describe('gantt.pianificazione — percorso critico', () => {
  it('segna la catena più lunga e non il ramo con margine', () => {
    // A(5) → B(3) → C(2); D(2) → C: D ha margine.
    const lista = [
      att('a', '2026-12-14', '2026-12-18'),
      att('b', '2026-12-21', '2026-12-23', [fs('a')]),
      att('d', '2026-12-14', '2026-12-15'),
      att('c', '2026-12-24', '2026-12-28', [fs('b'), fs('d')]),
    ];
    expect([...percorsoCritico(lista, cal)].sort()).toEqual(['a', 'b', 'c']);
  });

  it('non segna le attività isolate né i raggruppamenti', () => {
    const lista = [
      att('x', '2026-12-14', '2026-12-18'),
      att('g', '2026-12-14', '2026-12-18'),
      att('f', '2026-12-14', '2026-12-15', [], { parentId: 'g' }),
    ];
    expect(percorsoCritico(lista, cal).size).toBe(0);
  });

  it('tiene conto del tipo di collegamento e del ritardo', () => {
    // B parte 2 giorni dopo l'inizio di A (SS+2) e dura più di A: B è critica, A no.
    const lista = [
      att('a', '2026-12-14', '2026-12-15'),
      att('b', '2026-12-16', '2026-12-22', [{ id: 'a', type: 'SS', lag: 2 }]),
    ];
    expect([...percorsoCritico(lista, cal)]).toContain('b');
  });
});
