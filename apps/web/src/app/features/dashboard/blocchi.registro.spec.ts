import { BLOCCHI, bloccoVisibile, disponi, layoutDa } from './blocchi.registro';

const vis = (permessi: string[], funzionalita: string[] = []) => ({
  permessi: new Set(permessi),
  funzionalita: new Set(funzionalita),
});
const ids = (permessi: string[], funzionalita: string[] = []): string[] =>
  BLOCCHI.filter((b) => bloccoVisibile(b, vis(permessi, funzionalita))).map((b) => b.id);

describe('registro dei blocchi della dashboard', () => {
  it('senza permessi mostra solo i blocchi aperti a tutti', () => {
    expect(ids([])).toEqual(['operativa-oggi', 'accessi-rapidi', 'sincronizzazione']);
  });

  it("l'operaio vede l'operativa, non il semaforo né le segnalazioni di tutti", () => {
    const visti = ids([
      'maestranze-ore:view',
      'cantieri-elenco:view',
      'attrezzature-segnalazioni:view',
    ]);
    expect(visti).toContain('operativa-oggi');
    expect(visti).not.toContain('semaforo-cantieri');
    expect(visti).not.toContain('segnalazioni');
    expect(visti).not.toContain('presenze');
  });

  it('il capocantiere vede rapportino, presenze, segnalazioni e scadenze, non i numeri', () => {
    const visti = ids([
      'rapportini-giorno:view',
      'maestranze-personale:view',
      'attrezzature-segnalazioni:edit',
      'attrezzature-inventario:view',
      'cantieri-elenco:view',
    ]);
    expect(visti).toEqual(
      expect.arrayContaining(['rapportino-oggi', 'presenze', 'segnalazioni', 'scadenze']),
    );
    expect(visti).not.toContain('numeri');
    expect(visti).not.toContain('costi-operativi');
    expect(visti).not.toContain('semaforo-cantieri');
  });

  it("la direzione vede numeri, costi e semaforo; l'amministratore vede utenti e piano", () => {
    expect(
      ids(['home-oggi:view', 'home-numeri:view', 'home-costi:view', 'cantieri-elenco:view']),
    ).toEqual(expect.arrayContaining(['numeri', 'costi-operativi', 'semaforo-cantieri']));
    expect(ids(['users:manage'])).toContain('utenti-piano');
  });

  it('il caposquadra con Oggi e rapportino (barra in basso) non vede il semaforo', () => {
    expect(ids(['home-oggi:view', 'rapportini-giorno:view', 'cantieri-elenco:view'])).not.toContain(
      'semaforo-cantieri',
    );
  });

  it('gli id sono unici', () => {
    expect(new Set(BLOCCHI.map((b) => b.id)).size).toBe(BLOCCHI.length);
  });
});

describe('disposizione dei blocchi', () => {
  const blocchi = BLOCCHI.filter((b) =>
    ['operativa-oggi', 'accessi-rapidi', 'sincronizzazione'].includes(b.id),
  );

  it('senza preferenze vale l’ordine del registro, tutto visibile', () => {
    const d = disponi(blocchi, null);
    expect(d.map((x) => x.blocco.id)).toEqual([
      'operativa-oggi',
      'accessi-rapidi',
      'sincronizzazione',
    ]);
    expect(d.every((x) => x.visibile)).toBe(true);
  });

  it('applica ordine, visibilità e dimensione; i blocchi nuovi vanno in fondo', () => {
    const d = disponi(blocchi, {
      versione: 1,
      blocchi: [
        { id: 'sincronizzazione', visibile: false, ordine: 0, dimensione: 'grande' },
        { id: 'accessi-rapidi', visibile: true, ordine: 1, dimensione: 'piccolo' },
        { id: 'da-fare', visibile: true, ordine: 2, dimensione: 'medio' },
      ],
    });
    expect(d.map((x) => x.blocco.id)).toEqual([
      'sincronizzazione',
      'accessi-rapidi',
      'operativa-oggi',
    ]);
    expect(d[0]).toMatchObject({ visibile: false, dimensione: 'grande' });
    expect(d[2]).toMatchObject({ visibile: true, dimensione: 'medio' });
  });

  it('il salvataggio conserva le scelte sui blocchi che oggi non si vedono', () => {
    const precedente = {
      versione: 1,
      blocchi: [{ id: 'numeri', visibile: false, ordine: 0, dimensione: 'grande' }],
    };
    const layout = layoutDa(disponi(blocchi, null), precedente);
    expect(layout.blocchi.map((b) => b.id)).toEqual([
      'operativa-oggi',
      'accessi-rapidi',
      'sincronizzazione',
      'numeri',
    ]);
    expect(layout.blocchi.at(-1)).toMatchObject({ visibile: false, ordine: 3 });
  });
});
