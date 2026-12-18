import { Scadenza } from './dati/modelli';
import { DatiCoda, PERMESSI_CODA, codaDaFare, haCoda } from './da-fare-adesso.component';

const CAPOCANTIERE = new Set<string>([
  PERMESSI_CODA.oreSubappalto,
  PERMESSI_CODA.segnalazioni,
  PERMESSI_CODA.scadenze,
  PERMESSI_CODA.rapportini,
  PERMESSI_CODA.archivioRapportini,
]);

function dati(cambi: Partial<DatiCoda> = {}): DatiCoda {
  return {
    permessi: CAPOCANTIERE,
    oreDaVerificare: 0,
    primaDaVerificare: null,
    oreMezziDaConfermare: 0,
    segnalazioniNuove: 0,
    scadenze: [],
    oggi: null,
    ...cambi,
  };
}

const scadenza = (days: number, kind: Scadenza['kind'] = 'inspection'): Scadenza => ({
  equipmentId: `m${days}`,
  equipmentName: 'Autocarro Iveco',
  kind,
  date: '2026-12-20',
  days,
  siteName: null,
});

describe('coda «Da fare adesso» (voce 4.8)', () => {
  it('un capocantiere con 6 ore da confermare arriva alla pagina filtrata, sul giorno e sul cantiere giusti', () => {
    const [ore] = codaDaFare(
      dati({ oreDaVerificare: 6, primaDaVerificare: { giorno: '2026-12-15', cantiere: 's1' } }),
    );
    expect(ore).toEqual(
      expect.objectContaining({
        numero: 6,
        testo: 'giornate di ore da verificare',
        link: '/maestranze/subappalto',
        query: { filtro: 'daVerificare', giorno: '2026-12-15', cantiere: 's1' },
      }),
    );
  });

  it('con la coda vuota non mostra elementi', () => {
    expect(codaDaFare(dati({ oggi: null, scadenze: null }))).toEqual([]);
  });

  it('ogni elemento compare solo con il permesso della pagina di arrivo', () => {
    const tutto = {
      oreDaVerificare: 2,
      oreMezziDaConfermare: 3,
      segnalazioniNuove: 1,
      scadenze: [scadenza(5)],
      oggi: { reportsNotClosed: 1 } as DatiCoda['oggi'],
    };
    expect(codaDaFare(dati({ ...tutto, permessi: new Set() }))).toEqual([]);
    // Le ore dei mezzi vogliono chi le conferma e la pagina delle ore.
    const soloConferma = new Set<string>([PERMESSI_CODA.oreMezzi]);
    expect(codaDaFare(dati({ ...tutto, permessi: soloConferma }))).toEqual([]);
    const mezzi = new Set<string>([PERMESSI_CODA.oreMezzi, PERMESSI_CODA.paginaOreMezzi]);
    expect(codaDaFare(dati({ ...tutto, permessi: mezzi })).map((e) => e.id)).toEqual(['ore-mezzi']);
    expect(haCoda(new Set())).toBe(false);
    expect(haCoda(soloConferma)).toBe(false);
    expect(haCoda(CAPOCANTIERE)).toBe(true);
  });

  it('mette prima le scadenze superate, e dice la gravità anche a parole', () => {
    const coda = codaDaFare(
      dati({
        segnalazioniNuove: 2,
        oggi: { reportsNotClosed: 1 } as DatiCoda['oggi'],
        scadenze: [scadenza(-3), scadenza(10, 'insurance')],
      }),
    );
    expect(coda.map((e) => e.id)).toEqual(['scadenze', 'segnalazioni', 'rapportini']);
    expect(coda[0]).toEqual(
      expect.objectContaining({
        tono: 'critico',
        testo: 'scadenze dei mezzi',
        dettaglio: '1 già superata, 1 entro 30 giorni',
        link: '/attrezzature/inventario',
        query: { filtro: 'scadenze' },
      }),
    );
    expect(coda[2].link).toBe('/rapportini/archivio');
  });

  it('con una sola scadenza nomina il mezzo', () => {
    const [s] = codaDaFare(dati({ scadenze: [scadenza(-1)] }));
    expect(s.dettaglio).toBe('Revisione superata · Autocarro Iveco');
  });

  it("senza l'archivio, i rapportini aperti portano al rapportino del giorno", () => {
    const permessi = new Set<string>([PERMESSI_CODA.rapportini]);
    const [r] = codaDaFare(dati({ permessi, oggi: { reportsNotClosed: 2 } as DatiCoda['oggi'] }));
    expect(r).toEqual(
      expect.objectContaining({ testo: 'rapportini da chiudere', link: '/rapportini/giorno' }),
    );
  });
});
