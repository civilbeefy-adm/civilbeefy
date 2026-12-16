import { Persona } from './personale.service';
import {
  assegnabile,
  corrisponde,
  dataItaliana,
  nomeSquadra,
  personeSenzaSquadra,
  squadreDelCantiere,
} from './squadre.model';

function persona(id: string, campi: Partial<Persona> = {}): Persona {
  return {
    id,
    kind: 'company',
    firstName: 'Mario',
    lastName: id,
    qualification: null,
    companyName: null,
    hourlyCost: 0,
    phone: null,
    email: null,
    active: true,
    siteId: 'A',
    siteFrom: null,
    siteUntil: null,
    teamLeader: false,
    teamLeaderId: null,
    squadId: null,
    squadName: null,
    userId: null,
    notes: null,
    version: 0,
    ...campi,
  };
}

describe('squadre del caposquadra', () => {
  const verdi = persona('Verdi', { teamLeader: true });
  const neri = persona('Neri', { teamLeader: true, siteId: 'B' });
  const rossi = persona('Rossi', { teamLeaderId: 'Verdi' });
  const bianchi = persona('Bianchi');
  const libero = persona('Gialli', { siteId: null });
  const altrove = persona('Blu', { siteId: 'B' });
  const exMembro = persona('Viola', { teamLeaderId: 'Revocato' });
  const revocato = persona('Revocato');
  const sub = persona('Edile', { kind: 'subcontract', companyName: 'Edil Sud' });
  const tutti = [verdi, neri, rossi, bianchi, libero, altrove, exMembro, revocato, sub];

  it('una squadra per caposquadra del cantiere, con le sue persone', () => {
    const squadre = squadreDelCantiere(tutti, 'A');
    expect(squadre.map((s) => s.capo.id)).toEqual(['Verdi']);
    expect(squadre[0].membri.map((p) => p.id)).toEqual(['Rossi']);
    expect(squadreDelCantiere(tutti, 'B').map((s) => s.capo.id)).toEqual(['Neri']);
  });

  it('sotto restano le persone del cantiere e le disponibili, non quelle in squadra', () => {
    expect(personeSenzaSquadra(tutti, 'A').map((p) => p.id)).toEqual([
      'Bianchi',
      'Edile',
      'Gialli',
      'Revocato',
      'Viola',
    ]);
  });

  it('un caposquadra senza cantiere o non attivo non guida una squadra', () => {
    const fermo = persona('Fermo', { teamLeader: true, active: false });
    const senza = persona('Senza', { teamLeader: true, siteId: null });
    expect(squadreDelCantiere([fermo, senza], 'A')).toEqual([]);
    expect(personeSenzaSquadra([fermo, senza], 'A').map((p) => p.id)).toEqual(['Senza']);
  });

  it('solo il personale della ditta si assegna', () => {
    expect(assegnabile(bianchi)).toBe(true);
    expect(assegnabile(sub)).toBe(false);
    expect(assegnabile(persona('X', { active: false }))).toBe(false);
  });

  it('cerca per nome, qualifica, ditta e tipo, senza accenti', () => {
    const p = persona('Nicolò', { qualification: 'Muratore' });
    expect(corrisponde(p, 'nicolo')).toBe(true);
    expect(corrisponde(p, 'mur mario')).toBe(true);
    expect(corrisponde(p, 'gruista')).toBe(false);
    expect(corrisponde(sub, 'edil')).toBe(true);
    expect(corrisponde(sub, 'subappalto')).toBe(true);
    expect(corrisponde(p, '  ')).toBe(true);
  });

  it('nome della squadra e date', () => {
    expect(nomeSquadra(verdi)).toBe('Squadra di Mario Verdi');
    expect(dataItaliana('2026-12-05')).toBe('05/12/2026');
  });
});
