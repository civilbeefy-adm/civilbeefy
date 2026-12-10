import {
  MAPPATURA_VUOTA,
  associaRuoliAutomatica,
  controllaRighe,
  costruisciRighe,
  csvErrori,
  formaCella,
  generaUsername,
  leggiCsv,
  mappaturaCompleta,
  suggerisciMappatura,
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
  it('propone nome, cognome, email, ruolo dai titoli', () => {
    const m = suggerisciMappatura(['Cognome', 'Nome', 'E-mail', 'Mansione']);
    expect(m).toMatchObject({ cognome: 0, nome: 1, email: 2, ruolo: 3, nomeCompleto: null, username: null });
    expect(mappaturaCompleta(m)).toBe(true);
  });

  it('«Nome utente» è lo username, non il nome', () => {
    const m = suggerisciMappatura(['Nome utente', 'Nome', 'Cognome', 'Posta elettronica']);
    expect(m).toMatchObject({ username: 0, nome: 1, cognome: 2, email: 3 });
  });

  it('una colonna «Nome e cognome» diventa nomeCompleto', () => {
    const m = suggerisciMappatura(['Nome e cognome', 'Email']);
    expect(m).toMatchObject({ nomeCompleto: 0, email: 1, nome: null, cognome: null });
    expect(mappaturaCompleta(m)).toBe(true);
  });

  it('senza email la mappatura non è completa', () => {
    expect(mappaturaCompleta(suggerisciMappatura(['Nome', 'Cognome']))).toBe(false);
    expect(mappaturaCompleta(MAPPATURA_VUOTA)).toBe(false);
  });

  it('associa i valori ai ruoli con lo stesso nome, ignorando maiuscole e accenti', () => {
    expect(associaRuoliAutomatica(['capocantiere', 'OPERATORE', 'Geometra'], RUOLI)).toEqual({
      capocantiere: 'capo',
      OPERATORE: 'operator',
    });
  });
});

describe('righe e controlli', () => {
  const ctx = (esistenti: UtenteAzienda[] = [], predefinito: string | null = 'operator') => ({
    esistenti,
    ruoli: RUOLI,
    associazione: { perValore: { Capo: 'capo' }, predefinito },
  });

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
    const righe = costruisciRighe([['Mario', 'Rossi', 'm@x.it', 'Capo']], { ...MAPPATURA_VUOTA, nome: 0, cognome: 1, email: 2, ruolo: 3 }, []);
    expect(controllaRighe(righe, ctx())).toEqual([[]]);
  });

  it('segnala campi mancanti, email non valida, ruolo non associato', () => {
    const righe = costruisciRighe(
      [['', 'Rossi', 'non-una-mail', 'Geometra']],
      { ...MAPPATURA_VUOTA, nome: 0, cognome: 1, email: 2, ruolo: 3 },
      [],
    );
    const [problemi] = controllaRighe(righe, ctx(undefined, null));
    expect(problemi).toContain('manca il nome');
    expect(problemi).toContain('email non valida');
    expect(problemi).toContain('manca il nome utente');
    expect(problemi).toContain('ruolo «Geometra» non associato');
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
