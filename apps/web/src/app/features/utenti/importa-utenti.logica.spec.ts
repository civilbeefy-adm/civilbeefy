import {
  MAPPATURA_VUOTA,
  controllaRighe,
  costruisciRighe,
  csvErrori,
  formaCella,
  generaUsername,
  leggiCsv,
  mappaturaCompleta,
  valoriRuoloInviabili,
} from './importa-utenti.logica';
import { RuoloDisponibile, UtenteAzienda } from './utenti.service';

const RUOLI: RuoloDisponibile[] = [
  { code: 'admin', label: 'Amministratore', kind: 'system' },
  { code: 'operator', label: 'Operatore', kind: 'standard' },
  { code: 'capo', label: 'Capocantiere', kind: 'custom' },
];

function utente(username: string, email: string): UtenteAzienda {
  return { id: username, username, email, firstName: 'A', lastName: 'B', enabled: true, roles: [], createdAt: null };
}

describe('lettura CSV', () => {
  it('riconosce il separatore, le virgolette e il BOM', () => {
    const t = leggiCsv('﻿Cognome;Nome;Email\r\n"Rossi";"Mario ""Gigi"""; m@x.it\r\n\r\n');
    expect(t).toEqual([
      ['Cognome', 'Nome', 'Email'],
      ['Rossi', 'Mario "Gigi"', 'm@x.it'],
    ]);
  });

  it('funziona anche con la virgola e scarta le righe vuote', () => {
    expect(leggiCsv('a,b\n1,2\n,\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });
});

describe('mappatura delle colonne', () => {
  it('serve almeno l’email e un modo di avere nome e cognome', () => {
    expect(mappaturaCompleta({ ...MAPPATURA_VUOTA, email: 2, nome: 1, cognome: 0 })).toBe(true);
    expect(mappaturaCompleta({ ...MAPPATURA_VUOTA, email: 1, nomeCompleto: 0 })).toBe(true);
    expect(mappaturaCompleta({ ...MAPPATURA_VUOTA, nome: 0, cognome: 1 })).toBe(false);
    expect(mappaturaCompleta(MAPPATURA_VUOTA)).toBe(false);
  });
});

describe('righe e controlli', () => {
  const ctx = (esistenti: UtenteAzienda[] = []) => ({ esistenti, ruoli: RUOLI });
  const ASSOCIAZIONE = { Capo: 'capo' };

  it('genera lo username da nome e cognome e lo rende unico', () => {
    expect(generaUsername('Màrio', "D'Angelo")).toBe('mario.dangelo');
    const righe = costruisciRighe(
      [
        ['Mario', 'Rossi', 'a@x.it'],
        ['Mario', 'Rossi', 'b@x.it'],
      ],
      { ...MAPPATURA_VUOTA, nome: 0, cognome: 1, email: 2 },
      [utente('mario.rossi', 'z@x.it')],
    );
    expect(righe.map((r) => r.username)).toEqual(['mario.rossi2', 'mario.rossi3']);
  });

  it('divide «Rossi Mario» in cognome e nome', () => {
    const [r] = costruisciRighe([['Rossi Mario De Luca', 'a@x.it']], { ...MAPPATURA_VUOTA, nomeCompleto: 0, email: 1 }, []);
    expect(r).toMatchObject({ cognome: 'Rossi', nome: 'Mario De Luca' });
  });

  it('una riga valida non ha problemi', () => {
    const righe = costruisciRighe(
      [['Mario', 'Rossi', 'm@x.it', 'Capo']],
      { ...MAPPATURA_VUOTA, nome: 0, cognome: 1, email: 2, ruolo: 3 },
      [],
      ASSOCIAZIONE,
    );
    expect(righe[0].ruolo).toBe('capo');
    expect(controllaRighe(righe, ctx())).toEqual([[]]);
  });

  it('segnala campi mancanti, email non valida, ruolo non associato', () => {
    const righe = costruisciRighe(
      [['', 'Rossi', 'non-una-mail', 'Geometra']],
      { ...MAPPATURA_VUOTA, nome: 0, cognome: 1, email: 2, ruolo: 3 },
      [],
    );
    const [problemi] = controllaRighe(righe, ctx());
    expect(problemi).toContain('manca il nome');
    expect(problemi).toContain('email non valida');
    expect(problemi).toContain('manca il nome utente');
    expect(problemi).toContain('scegli il ruolo («Geometra» non è associato)');
  });

  it('il ruolo scelto o cambiato a mano nell’anteprima fa sparire il problema', () => {
    const [riga] = costruisciRighe([['Mario', 'Rossi', 'm@x.it']], { ...MAPPATURA_VUOTA, nome: 0, cognome: 1, email: 2 }, []);
    expect(riga.ruolo).toBeNull();
    expect(controllaRighe([riga], ctx())[0]).toEqual(['scegli il ruolo']);
    riga.ruolo = 'operator';
    expect(controllaRighe([riga], ctx())[0]).toEqual([]);
    riga.ruolo = 'sparito';
    expect(controllaRighe([riga], ctx())[0]).toEqual(['ruolo non più disponibile']);
  });

  it('segnala utenti già presenti e duplicati nel file; una riga scartata non conta', () => {
    const righe = costruisciRighe(
      [
        ['Anna', 'Bianchi', 'anna@x.it'],
        ['Anna', 'Bianchi', 'anna@x.it'],
        ['Luca', 'Verdi', 'esiste@x.it'],
      ],
      { ...MAPPATURA_VUOTA, nome: 0, cognome: 1, email: 2 },
      [],
    );
    righe.forEach((r) => (r.ruolo = 'operator'));
    const esiti = controllaRighe(righe, ctx([utente('altro', 'ESISTE@x.it')]));
    expect(esiti[0]).toEqual([]);
    expect(esiti[1]).toEqual(expect.arrayContaining(['email ripetuta nel file']));
    expect(esiti[2]).toContain('email già presente nell’azienda');
    righe[1].includi = false;
    expect(controllaRighe(righe, ctx())[1]).toEqual([]);
  });

  it('il CSV degli errori contiene solo le righe fallite, con il motivo', () => {
    const [riga] = costruisciRighe([['Anna', 'Bianchi', 'anna@x.it']], { ...MAPPATURA_VUOTA, nome: 0, cognome: 1, email: 2 }, []);
    const csv = csvErrori([
      { riga, stato: 'errore', messaggio: 'Piano pieno' },
      { riga, stato: 'creato', messaggio: null },
    ]);
    expect(csv.split('\r\n')).toHaveLength(2);
    expect(csv).toContain('"Piano pieno"');
  });
});

describe('file di prova con righe incomplete', () => {
  // Nome, Cognome, Ruolo, Mail, Ditta: una riga con «Mario Rossi» tutto nella colonna del nome, email e ruoli mancanti.
  const csv = 'Nome;Cognome;Ruolo;Mail;Ditta\nPippo;Pluto;Manager;g@mail.it;aria\nCiccio ;pasticcio;Operaio;;fuoco\nMario Rossi;;Giocoliere;;\nPierino;Frassica;;;';
  const mappatura = { ...MAPPATURA_VUOTA, nome: 0, cognome: 1, ruolo: 2, email: 3 };
  const [, ...corpo] = leggiCsv(csv);
  const righe = costruisciRighe(corpo, mappatura, [], { Manager: 'capo', Operaio: 'operator' });
  const problemi = controllaRighe(righe, { esistenti: [], ruoli: RUOLI });

  it('divide «Mario Rossi» della colonna del nome riga per riga e ripulisce gli spazi', () => {
    expect(righe.map((r) => [r.nome, r.cognome, r.username])).toEqual([
      ['Pippo', 'Pluto', 'pippo.pluto'],
      ['Ciccio', 'pasticcio', 'ciccio.pasticcio'],
      ['Mario', 'Rossi', 'mario.rossi'],
      ['Pierino', 'Frassica', 'pierino.frassica'],
    ]);
  });

  it('assegna i ruoli associati e lascia da scegliere gli altri', () => {
    expect(righe.map((r) => r.ruolo)).toEqual(['capo', 'operator', null, null]);
  });

  it('segnala solo ciò che manca davvero: email e ruolo', () => {
    expect(problemi[0]).toEqual([]);
    expect(problemi[1]).toEqual(['manca l’email']);
    expect(problemi[2]).toEqual(['manca l’email', 'scegli il ruolo («Giocoliere» non è associato)']);
    expect(problemi[3]).toEqual(['manca l’email', 'scegli il ruolo']);
  });
});

describe('dati inviati all’assistente', () => {
  it('le celle diventano solo forma: nessun nome, email o codice vero', () => {
    expect(formaCella('Mario Rossi')).toBe('Xxxxx Xxxxx');
    expect(formaCella('m.rossi@ditta.it')).toBe('x.xxxxx@xxxxx.xx');
    expect(formaCella('RSSMRA80A01H501U')).toBe('XXXXXX99X99X999X');
    expect(formaCella('a-b-'.repeat(25))).toHaveLength(40);
  });

  it('i valori del ruolo partono solo se sono mansioni ripetute, non una colonna di nomi', () => {
    expect(valoriRuoloInviabili(['Capo', 'Geometra'], 10)).toEqual(['Capo', 'Geometra']);
    expect(valoriRuoloInviabili(['Mario Rossi', 'Luca Verdi'], 2)).toEqual([]);
    expect(valoriRuoloInviabili(['a@x.it', 'b@x.it'], 10)).toEqual([]);
    expect(valoriRuoloInviabili(Array.from({ length: 40 }, (_, i) => `r${i}`), 100)).toEqual([]);
  });
});
