import { COLONNE, ContestoImport, righeExport, righeImport } from './personale.excel';
import { Persona } from './personale.service';

function persona(campi: Partial<Persona>): Persona {
  return {
    id: crypto.randomUUID(),
    kind: 'company',
    firstName: 'Mario',
    lastName: 'Rossi',
    qualification: null,
    companyName: null,
    hourlyCost: 25,
    phone: null,
    email: null,
    active: true,
    siteId: null,
    siteFrom: null,
    siteUntil: null,
    teamLeader: false,
    teamLeaderId: null,
    squadId: null,
    squadName: null,
    userId: null,
    notes: null,
    version: 3,
    ...campi,
  };
}

const cantieri = [
  { id: 's1', etichetta: 'C01 · Scuola Verdi', fine: '2027-06-30' },
  { id: 's2', etichetta: 'C02 · Ponte Nord', fine: null },
];
const nomeCantiere = (id: string) => cantieri.find((c) => c.id === id)?.etichetta ?? '?';

function contesto(persone: Persona[]): ContestoImport {
  return { persone, cantieri, nomeCantiere, oggi: '2026-12-16' };
}

/** Un foglio con le colonne dell'export e le righe date per nome di colonna. */
function foglio(...righe: Partial<Record<(typeof COLONNE)[number], string>>[]): string[][] {
  return [[...COLONNE], ...righe.map((r) => COLONNE.map((c) => r[c] ?? ''))];
}

describe('elenco personale in Excel', () => {
  it('esporta una riga per persona con il cantiere o «Disponibile»', () => {
    const righe = righeExport(
      [
        persona({ siteId: 's1', siteFrom: '2026-12-01' }),
        persona({ lastName: 'Bianchi', kind: 'subcontract', companyName: 'Edil Sud' }),
      ],
      nomeCantiere,
    );
    expect(righe).toHaveLength(3);
    expect(righe[1]?.[9]).toEqual({ value: 'C01 · Scuola Verdi' });
    expect(righe[2]?.[2]).toEqual({ value: 'Subappalto' });
    expect(righe[2]?.[9]).toEqual({ value: 'Disponibile' });
  });

  it('aggiunge le persone nuove e aggiorna quelle già in elenco senza duplicarle', () => {
    const rossi = persona({ email: 'mario.rossi@example.com', phone: '333' });
    const verdi = persona({ lastName: 'Verdi', firstName: 'Luca' });
    const esiti = righeImport(
      foglio(
        {
          Cognome: 'Rossi',
          Nome: 'Mario',
          Email: 'MARIO.ROSSI@example.com',
          'Costo orario (€/h)': '28,50',
        },
        { Cognome: 'verdi', Nome: 'luca' },
        {
          Cognome: 'Gialli',
          Nome: 'Anna',
          Tipo: 'Cottimo',
          Ditta: 'Ferri Srl',
          Cantiere: 'Ponte Nord',
        },
      ),
      contesto([rossi, verdi]),
    );
    expect(esiti.map((e) => e.esito)).toEqual(['aggiornata', 'aggiornata', 'nuova']);
    expect(esiti[0]?.esistente?.id).toBe(rossi.id);
    expect(esiti[0]?.dati?.hourlyCost).toBe(28.5);
    expect(esiti[0]?.dati?.phone).toBe('333'); // la cella vuota non cancella
    expect(esiti[2]?.dati).toEqual(
      expect.objectContaining({
        kind: 'piecework',
        companyName: 'Ferri Srl',
        siteId: 's2',
        siteFrom: '2026-12-16',
      }),
    );
  });

  it('riconosce la riga esportata e reimportata come invariata', () => {
    const p = persona({
      siteId: 's1',
      siteFrom: '2026-12-01',
      siteUntil: '2027-06-30',
      email: 'a@b.it',
    });
    const tabella = righeExport([p], nomeCantiere).map((r) =>
      r.map((c) => {
        const v = (c as { value?: unknown } | null)?.value;
        if (v instanceof Date) {
          const due = (n: number) => String(n).padStart(2, '0');
          return `${v.getFullYear()}-${due(v.getMonth() + 1)}-${due(v.getDate())}`;
        }
        return v == null ? '' : String(v);
      }),
    );
    const [esito] = righeImport(tabella, contesto([p]));
    expect(esito?.esito).toBe('invariata');
  });

  it('impegna sul cantiere con la fine prevista e rilascia con «Disponibile»', () => {
    const libero = persona({ lastName: 'Neri' });
    const impegnato = persona({ lastName: 'Blu', siteId: 's2', siteFrom: '2026-11-01' });
    const [a, b] = righeImport(
      foglio(
        { Cognome: 'Neri', Nome: 'Mario', Cantiere: 'C01' },
        { Cognome: 'Blu', Nome: 'Mario', Cantiere: 'Disponibile' },
      ),
      contesto([libero, impegnato]),
    );
    expect(a?.dati).toEqual(
      expect.objectContaining({ siteId: 's1', siteFrom: '2026-12-16', siteUntil: '2027-06-30' }),
    );
    expect(b?.dati).toEqual(expect.objectContaining({ siteId: null, siteFrom: null }));
  });

  it("riconosce chi è della propria impresa anche se nel file c'è il nome della ditta", () => {
    const p = persona({ lastName: 'Gallo', firstName: 'Ugo' });
    const [e] = righeImport(
      foglio({ Cognome: 'Gallo', Nome: 'Ugo', Ditta: 'Impresa Madre Srl', Tipo: 'Ditta' }),
      contesto([p]),
    );
    expect(e?.esistente?.id).toBe(p.id);
    expect(e?.esito).toBe('invariata');
  });

  it('non sposta chi è in squadra ma aggiorna il resto, con un avviso', () => {
    const p = persona({ siteId: 's1', squadId: 'q1', squadName: 'Squadra A' });
    const [e] = righeImport(
      foglio({ Cognome: 'Rossi', Nome: 'Mario', Cantiere: 'C02', Qualifica: 'Ferraiolo' }),
      contesto([p]),
    );
    expect(e?.esito).toBe('aggiornata');
    expect(e?.dati?.siteId).toBe('s1');
    expect(e?.dati?.qualification).toBe('Ferraiolo');
    expect(e?.avviso).toContain('Gestione squadre');
  });

  it('non sposta su un altro cantiere chi è già impegnato: prima va rilasciato', () => {
    const p = persona({ siteId: 's1', siteFrom: '2026-12-01' });
    const [e] = righeImport(
      foglio({ Cognome: 'Rossi', Nome: 'Mario', Cantiere: 'C02', Qualifica: 'Ferraiolo' }),
      contesto([p]),
    );
    expect(e?.dati?.siteId).toBe('s1');
    expect(e?.dati?.qualification).toBe('Ferraiolo');
    expect(e?.avviso).toContain('prima va rilasciata');
  });

  it('scarta le righe con errori e dice perché', () => {
    const omonimi = [
      persona({ companyName: null }),
      persona({ kind: 'subcontract', companyName: 'X' }),
    ];
    const esiti = righeImport(
      foglio(
        { Cognome: 'Solo' },
        { Cognome: 'A', Nome: 'B', Tipo: 'Socio' },
        { Cognome: 'A', Nome: 'B', Tipo: 'Subappalto' },
        { Cognome: 'A', Nome: 'B', 'Costo orario (€/h)': 'tanto' },
        { Cognome: 'A', Nome: 'B', Email: 'non-una-mail' },
        { Cognome: 'A', Nome: 'B', Cantiere: 'Inesistente' },
        {
          Cognome: 'A',
          Nome: 'B',
          Cantiere: 'C01',
          'In cantiere dal': '10/12/2026',
          'Fino al': '01/12/2026',
        },
        { Cognome: 'Rossi', Nome: 'Mario' },
        { Cognome: 'C', Nome: 'D' },
        { Cognome: 'c', Nome: 'd' },
      ),
      contesto(omonimi),
    );
    expect(esiti.map((e) => e.esito)).toEqual([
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
    expect(esiti[2]?.errore).toContain('ditta');
    expect(esiti[7]?.errore).toContain('più persone');
    expect(esiti[9]?.errore).toContain('riga 10');
  });

  it('rifiuta un file senza le colonne Cognome e Nome', () => {
    expect(() => righeImport([['Nominativo'], ['Rossi Mario']], contesto([]))).toThrowError(
      /Cognome/,
    );
  });
});
