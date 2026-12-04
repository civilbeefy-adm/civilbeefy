import { CATALOGO } from './fixture-catalogo';
import {
  abilitato,
  implicati,
  implicanti,
  imposta,
  raggruppa,
  richiestoDaAltri,
  visibili,
} from './permessi-editor';

describe('logica dell’editor dei permessi', () => {
  it('scegliere «modificare» seleziona anche «vedere»', () => {
    const scelti = imposta(new Set(), 'attachments:write', true, CATALOGO);
    expect([...scelti].sort()).toEqual(['attachments:read', 'attachments:write']);
  });

  it('togliere «vedere» toglie anche «modificare»; togliere «modificare» lascia «vedere»', () => {
    const entrambi = new Set(['attachments:read', 'attachments:write']);
    expect([...imposta(entrambi, 'attachments:read', false, CATALOGO)]).toEqual([]);
    expect([...imposta(entrambi, 'attachments:write', false, CATALOGO)]).toEqual(['attachments:read']);
  });

  it('non modifica l’insieme ricevuto', () => {
    const iniziale = new Set<string>();
    imposta(iniziale, 'attachments:write', true, CATALOGO);
    expect(iniziale.size).toBe(0);
  });

  it('segue le implicazioni a catena', () => {
    const catena = [
      { ...CATALOGO[0], code: 'a', implies: ['b'] },
      { ...CATALOGO[0], code: 'b', implies: ['c'] },
      { ...CATALOGO[1], code: 'c', implies: [] },
    ];
    expect([...implicati('a', catena)].sort()).toEqual(['b', 'c']);
    expect([...implicanti('c', catena)].sort()).toEqual(['a', 'b']);
  });

  it('«vedere» è richiesto finché c’è «modificare»', () => {
    const scelti = new Set(['attachments:read', 'attachments:write']);
    expect(richiestoDaAltri('attachments:read', scelti, CATALOGO)).toBe(true);
    expect(richiestoDaAltri('attachments:write', scelti, CATALOGO)).toBe(false);
  });
});

describe('visibilità dei permessi', () => {
  it('nasconde quelli esclusi dal piano se il ruolo non li ha, ma li mostra se già presenti (per poterli togliere)', () => {
    expect(visibili(CATALOGO, new Set()).map((x) => x.code)).not.toContain('assistant:use');
    expect(visibili(CATALOGO, new Set(['assistant:use'])).map((x) => x.code)).toContain('assistant:use');
  });

  it('mostra i permessi «solo interfaccia» e quelli che chi agisce non ha (disattivati)', () => {
    const codici = visibili(CATALOGO, new Set()).map((x) => x.code);
    expect(codici).toContain('management:view');
    expect(codici).toContain('users:manage');
  });

  it('un permesso non concedibile non si spunta, ma se è già scelto si può togliere', () => {
    const manage = CATALOGO.find((x) => x.code === 'users:manage')!;
    expect(abilitato(manage, new Set(), CATALOGO)).toBe(false);
    expect(abilitato(manage, new Set(['users:manage']), CATALOGO)).toBe(true);
  });

  it('non si spunta un permesso se uno di quelli che implica non è concedibile', () => {
    const catalogo = [
      { ...CATALOGO[0], code: 'x:edit', implies: ['x:view'] },
      { ...CATALOGO[1], code: 'x:view', grantable: false, reason: 'non lo hai' },
    ];
    expect(abilitato(catalogo[0], new Set(), catalogo)).toBe(false);
  });
});

describe('raggruppamento', () => {
  it('raggruppa per modulo e ordina i livelli dal meno al più potente', () => {
    const gruppi = raggruppa(CATALOGO);
    expect(gruppi.map((g) => g.module)).toEqual(['allegati', 'assistente', 'direzione', 'utenti']);
    expect(gruppi[0].permessi.map((x) => x.code)).toEqual(['attachments:read', 'attachments:write']);
  });
});
