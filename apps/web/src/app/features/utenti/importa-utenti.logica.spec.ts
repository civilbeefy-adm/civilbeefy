import {
  MAPPATURA_VUOTA,
  controllaRighe,
  giaPresenti,
  rigaCorrisponde,
  statoRiga,
  costruisciRighe,
  csvErrori,
  formaCella,
  leggiCsv,
  mappaturaCompleta,
  valoriRuoloInviabili,
} from './importa-utenti.logica';
import { RuoloDisponibile, UtenteAzienda } from './utenti.service';

/** Solo i testi dei problemi, riga per riga. */
function testi(...args: Parameters<typeof controllaRighe>): string[][] {
  return controllaRighe(...args).map((ps) => ps.map((p) => p.testo));
}

const RUOLI: RuoloDisponibile[] = [
  { code: 'admin', label: 'Amministratore', kind: 'system' },
  { code: 'operator', label: 'Operatore', kind: 'standard' },
  { code: 'capo', label: 'Capocantiere', kind: 'custom' },
];

function utente(username: string, email: string): UtenteAzienda {
  return {
    id: username,
    username,
    email,
    firstName: 'A',
    lastName: 'B',
    enabled: true,
    roles: [],
    createdAt: null,
  };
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

  it('divide «Rossi Mario» in cognome e nome', () => {
    const [r] = costruisciRighe([['Rossi Mario De Luca', 'a@x.it']], {
      ...MAPPATURA_VUOTA,
      nomeCompleto: 0,
      email: 1,
    });
    expect(r).toMatchObject({ cognome: 'Rossi', nome: 'Mario De Luca' });
  });

  it('una riga valida non ha problemi', () => {
    const righe = costruisciRighe(
      [['Mario', 'Rossi', 'm@x.it', 'Capo']],
      { ...MAPPATURA_VUOTA, nome: 0, cognome: 1, email: 2, ruolo: 3 },
      ASSOCIAZIONE,
    );
    expect(righe[0].ruolo).toBe('capo');
    expect(testi(righe, ctx())).toEqual([[]]);
  });

  it('segnala campi mancanti, email non valida, ruolo non associato', () => {
    const righe = costruisciRighe([['', 'Rossi', 'non-una-mail', 'Geometra']], {
      ...MAPPATURA_VUOTA,
      nome: 0,
      cognome: 1,
      email: 2,
      ruolo: 3,
    });
    const [problemi] = testi(righe, ctx());
    expect(problemi).toContain('manca il nome');
    expect(problemi).toContain('email non valida');
    expect(problemi).toContain('scegli il ruolo («Geometra» non è associato)');
  });

  it('il ruolo scelto o cambiato a mano nell’anteprima fa sparire il problema', () => {
    const [riga] = costruisciRighe([['Mario', 'Rossi', 'm@x.it']], {
      ...MAPPATURA_VUOTA,
      nome: 0,
      cognome: 1,
      email: 2,
    });
    expect(riga.ruolo).toBeNull();
    expect(testi([riga], ctx())[0]).toEqual(['scegli il ruolo']);
    riga.ruolo = 'operator';
    expect(testi([riga], ctx())[0]).toEqual([]);
    riga.ruolo = 'sparito';
    expect(testi([riga], ctx())[0]).toEqual(['ruolo non più disponibile']);
  });

  it('chi è già nell’azienda va tra i «già presenti», non tra gli errori; i duplicati nel file sì', () => {
    const righe = costruisciRighe(
      [
        ['Anna', 'Bianchi', 'anna@x.it'],
        ['Anna', 'Bianchi', 'anna@x.it'],
        ['Luca', 'Verdi', 'esiste@x.it'],
      ],
      { ...MAPPATURA_VUOTA, nome: 0, cognome: 1, email: 2 },
    );
    righe.forEach((r) => (r.ruolo = 'operator'));
    const esistente = utente('altro', 'ESISTE@x.it');
    const problemi = controllaRighe(righe, ctx([esistente]));
    expect(problemi[0]).toEqual([]);
    expect(problemi[1]).toEqual([{ campo: 'email', testo: 'email ripetuta nel file' }]);
    expect(problemi[2]).toEqual([]);
    const presenti = giaPresenti(righe, [esistente]);
    expect(presenti).toEqual([null, null, esistente]);
    expect(righe.map((r, i) => statoRiga(r, problemi[i], presenti[i]))).toEqual([
      'nuova',
      'correggere',
      'presente',
    ]);
    righe[1].includi = false;
    expect(testi(righe, ctx())[1]).toEqual([]);
    expect(statoRiga(righe[1], [], null)).toBe('scartata');
  });

  it('la ricerca nelle righe guarda nome, cognome, email e ruolo del file', () => {
    const [r] = costruisciRighe([['Lucìa', 'Verdi', 'l@x.it', 'Capo']], {
      ...MAPPATURA_VUOTA,
      nome: 0,
      cognome: 1,
      email: 2,
      ruolo: 3,
    });
    expect(rigaCorrisponde(r, 'lucia capo')).toBe(true);
    expect(rigaCorrisponde(r, 'rossi')).toBe(false);
    expect(rigaCorrisponde(r, '')).toBe(true);
  });

  it('il CSV degli errori ha una riga per persona non importata, con il motivo', () => {
    const csv = csvErrori([
      {
        firstName: 'Anna',
        lastName: 'Bianchi',
        email: 'anna@x.it',
        ruoli: 'Operaio',
        error: 'Piano pieno',
      },
    ]);
    expect(csv.split('\r\n')).toHaveLength(2);
    expect(csv).toContain('"Piano pieno"');
  });
});

describe('file di prova con righe incomplete', () => {
  // Nome, Cognome, Ruolo, Mail, Ditta: una riga con «Mario Rossi» tutto nella colonna del nome, email e ruoli mancanti.
  const csv =
    'Nome;Cognome;Ruolo;Mail;Ditta\nPippo;Pluto;Manager;g@mail.it;aria\nCiccio ;pasticcio;Operaio;;fuoco\nMario Rossi;;Giocoliere;;\nPierino;Frassica;;;';
  const mappatura = { ...MAPPATURA_VUOTA, nome: 0, cognome: 1, ruolo: 2, email: 3 };
  const [, ...corpo] = leggiCsv(csv);
  const righe = costruisciRighe(corpo, mappatura, { Manager: 'capo', Operaio: 'operator' });
  const problemi = testi(righe, { esistenti: [], ruoli: RUOLI });

  it('divide «Mario Rossi» della colonna del nome riga per riga e ripulisce gli spazi', () => {
    expect(righe.map((r) => [r.nome, r.cognome])).toEqual([
      ['Pippo', 'Pluto'],
      ['Ciccio', 'pasticcio'],
      ['Mario', 'Rossi'],
      ['Pierino', 'Frassica'],
    ]);
  });

  it('assegna i ruoli associati e lascia da scegliere gli altri', () => {
    expect(righe.map((r) => r.ruolo)).toEqual(['capo', 'operator', null, null]);
  });

  it('segnala solo ciò che manca davvero: email e ruolo', () => {
    expect(problemi[0]).toEqual([]);
    expect(problemi[1]).toEqual(['manca l’email']);
    expect(problemi[2]).toEqual([
      'manca l’email',
      'scegli il ruolo («Giocoliere» non è associato)',
    ]);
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
    expect(
      valoriRuoloInviabili(
        Array.from({ length: 40 }, (_, i) => `r${i}`),
        100,
      ),
    ).toEqual([]);
  });
});
