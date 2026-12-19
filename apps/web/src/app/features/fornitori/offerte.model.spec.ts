import { chiave } from './fornitori.regole';
import {
  RichiestaOfferta,
  ammesso,
  aziendeAdatte,
  contatori,
  inRitardo,
  indicePasso,
  modificabile,
  nuovoCodice,
  offerteInOrdine,
  ordina,
  totaleOfferta,
} from './offerte.model';

const CAPO = { chiede: true, gestisce: false };
const UFFICIO = { chiede: false, gestisce: true };

function richiesta(parziale: Partial<RichiestaOfferta>): RichiestaOfferta {
  return {
    id: 'r',
    siteId: 's',
    code: 'RDO-2612-AAAA',
    description: 'Calcestruzzo',
    category: 'materials',
    neededBy: null,
    urgency: 'normal',
    notes: null,
    suggestedSupplier: null,
    lines: [],
    suppliers: [],
    offers: [],
    status: 'sent',
    previousStatus: null,
    rejectionReason: null,
    chosenOfferId: null,
    chosenSupplier: null,
    chosenSupplierId: null,
    orderedOn: null,
    expectedDelivery: null,
    arrivedOn: null,
    requestedBy: 'u-cc',
    requestedByName: null,
    ...parziale,
  };
}

describe('richieste di offerta', () => {
  it('il capocantiere annulla solo finché è inviata, segna l’arrivo e riapre', () => {
    expect(ammesso(richiesta({ status: 'sent' }), 'cancelled', CAPO)).toBe(true);
    expect(ammesso(richiesta({ status: 'taken' }), 'cancelled', CAPO)).toBe(false);
    expect(ammesso(richiesta({ status: 'ordered' }), 'arrived', CAPO)).toBe(true);
    expect(ammesso(richiesta({ status: 'sent' }), 'taken', CAPO)).toBe(false);
    expect(ammesso(richiesta({ status: 'cancelled', previousStatus: 'sent' }), 'sent', CAPO)).toBe(
      true,
    );
    expect(ammesso(richiesta({ status: 'rejected', previousStatus: 'taken' }), 'taken', CAPO)).toBe(
      false,
    );
  });

  it('l’ufficio lavora i passi prima dell’ordine, ordina, respinge e riapre al passo di prima', () => {
    expect(ammesso(richiesta({ status: 'sent' }), 'received', UFFICIO)).toBe(true);
    expect(ammesso(richiesta({ status: 'received' }), 'ordered', UFFICIO)).toBe(true);
    expect(ammesso(richiesta({ status: 'ordered' }), 'rejected', UFFICIO)).toBe(false);
    expect(ammesso(richiesta({ status: 'sent' }), 'cancelled', UFFICIO)).toBe(false);
    expect(
      ammesso(richiesta({ status: 'rejected', previousStatus: 'taken' }), 'taken', UFFICIO),
    ).toBe(true);
    expect(
      ammesso(richiesta({ status: 'rejected', previousStatus: 'taken' }), 'received', UFFICIO),
    ).toBe(false);
  });

  it('modificabile dal richiedente solo se inviata', () => {
    expect(modificabile(richiesta({ status: 'sent' }), CAPO)).toBe(true);
    expect(modificabile(richiesta({ status: 'taken' }), CAPO)).toBe(false);
    expect(modificabile(richiesta({ status: 'ordered' }), UFFICIO)).toBe(true);
    expect(modificabile(richiesta({ status: 'cancelled' }), UFFICIO)).toBe(false);
  });

  it('in ritardo solo se la data è passata e non è ancora ordinata', () => {
    expect(inRitardo(richiesta({ neededBy: '2026-12-10' }), '2026-12-18')).toBe(true);
    expect(inRitardo(richiesta({ neededBy: '2026-12-18' }), '2026-12-18')).toBe(false);
    expect(inRitardo(richiesta({ neededBy: '2026-12-10', status: 'ordered' }), '2026-12-18')).toBe(
      false,
    );
  });

  it('ordina: in ritardo, urgenti, data più vicina', () => {
    const lista = [
      richiesta({ id: 'a', neededBy: '2026-12-30' }),
      richiesta({ id: 'b', neededBy: '2026-12-25', urgency: 'urgent' }),
      richiesta({ id: 'c', neededBy: '2026-12-01' }),
      richiesta({ id: 'd', neededBy: '2026-12-20' }),
    ];
    expect(ordina(lista, '2026-12-18').map((r) => r.id)).toEqual(['c', 'b', 'd', 'a']);
    expect(contatori(lista, '2026-12-18')).toEqual({
      nuove: 4,
      inLavorazione: 0,
      daRicevere: 0,
      inRitardo: 1,
    });
  });

  it('il totale dell’offerta si calcola dai prezzi delle righe', () => {
    const righe = [
      { id: 'l1', materialId: null, description: 'Cls', quantity: 30, unit: 'm³' },
      { id: 'l2', materialId: null, description: 'Ferro', quantity: 2000, unit: 'kg' },
    ];
    const o = {
      id: 'o',
      supplierName: 'Beton',
      amount: null,
      deliveryDate: null,
      notes: null,
      lines: [
        { lineId: 'l1', unitPrice: 95 },
        { lineId: 'l2', unitPrice: 0.9 },
      ],
    };
    expect(totaleOfferta(o, righe)).toBe(4650);
    expect(totaleOfferta({ ...o, lines: [], amount: 100 }, righe)).toBe(100);
    expect(
      offerteInOrdine({
        offers: [
          { ...o, id: 'x', amount: null },
          { ...o, id: 'y', amount: 10 },
        ],
      }).map((x) => x.id),
    ).toEqual(['y', 'x']);
  });

  it('codice leggibile e passo della barra', () => {
    expect(nuovoCodice(new Date(2026, 11, 18), () => 0)).toBe('RDO-2612-AAAA');
    expect(indicePasso({ status: 'rejected', previousStatus: 'received' })).toBe(3);
    expect(indicePasso({ status: 'arrived', previousStatus: null })).toBe(5);
  });

  it('in alto le aziende adatte: stessa categoria e una parola della richiesta', () => {
    const r = richiesta({
      description: 'Calcestruzzo per il getto',
      lines: [{ id: 'l', materialId: null, description: 'Ferro B450C', quantity: 1, unit: 'kg' }],
    });
    const aziende = [
      {
        name: 'Zeta Noleggi',
        id: null,
        category: 'rentals',
        keywords: 'calcestruzzo',
        usedFor: [],
      },
      { name: 'Beton Sud', id: 'b', category: 'materials', keywords: 'calcestruzzo', usedFor: [] },
      {
        name: 'Acciai Riuniti',
        id: null,
        category: 'materials',
        keywords: null,
        usedFor: ['Ferro'],
      },
      { name: 'Alfa Legnami', id: null, category: 'materials', keywords: 'travi', usedFor: [] },
    ];
    expect(aziendeAdatte(r, aziende, chiave).map((p) => [p.azienda.name, p.adatta])).toEqual([
      ['Acciai Riuniti', true],
      ['Beton Sud', true],
      ['Alfa Legnami', false],
      ['Zeta Noleggi', false],
    ]);
  });
});
