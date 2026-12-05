import { BLOCCHI, bloccoVisibile } from './blocchi.registro';

const vis = (permessi: string[], funzionalita: string[] = []) => ({
  permessi: new Set(permessi),
  funzionalita: new Set(funzionalita),
});
const ids = (permessi: string[], funzionalita: string[] = []): string[] =>
  BLOCCHI.filter((b) => bloccoVisibile(b, vis(permessi, funzionalita))).map((b) => b.id);

describe('registro dei blocchi della dashboard', () => {
  it('senza permessi mostra solo i blocchi aperti a tutti', () => {
    expect(ids([])).toEqual(['da-fare', 'accessi-rapidi', 'sincronizzazione']);
  });

  it('il capocantiere vede il rapportino, non i numeri della direzione', () => {
    const visti = ids(['rapportini-giorno:view', 'maestranze-ore:view']);
    expect(visti).toContain('rapportino-oggi');
    expect(visti).toContain('ore-squadra');
    expect(visti).not.toContain('costi-margine');
  });

  it("la direzione vede ricavi e costi; l'amministratore vede utenti e piano", () => {
    expect(ids(['home-numeri:view', 'home-costi:view'])).toEqual(
      expect.arrayContaining(['costi-margine', 'costi-operativi']),
    );
    expect(ids(['users:manage'])).toContain('utenti-piano');
  });

  it('i blocchi senza modulo sono segnaposto con il modulo atteso', () => {
    const segnaposto = BLOCCHI.filter((b) => b.moduloAtteso);
    expect(segnaposto.length).toBeGreaterThan(0);
    expect(segnaposto.every((b) => !!b.permesso)).toBe(true);
  });

  it('gli id sono unici', () => {
    expect(new Set(BLOCCHI.map((b) => b.id)).size).toBe(BLOCCHI.length);
  });
});
