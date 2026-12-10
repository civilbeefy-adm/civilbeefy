import readXlsxFile from 'read-excel-file/browser';
import { RuoloDisponibile, UtenteAzienda } from './utenti.service';

/**
 * Logica dell'importazione degli utenti da Excel o CSV (voce 5.4): lettura del file, associazione delle colonne,
 * costruzione e controllo delle righe. Funzioni pure, senza interfaccia: il file non lascia il browser e le righe
 * si creano una a una con `POST /api/users`, che rifà ogni controllo (piano, ruoli, duplicati).
 */

/** Righe massime per importazione: oltre, il file va diviso (ogni riga è una chiamata al provider di identità). */
export const RIGHE_MASSIME = 200;

/** Stesso formato accettato dal server per il nome utente (`UtentiAziendaDtos.USERNAME`). */
const USERNAME = /^[a-zA-Z0-9._@-]{3,60}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type Tabella = string[][];

export interface Foglio {
  nome: string;
  dati: Tabella;
}

/** Colonne (indici nella tabella, `null` = non presente nel file) associate ai dati richiesti dal provider. */
export interface Mappatura {
  email: number | null;
  nome: number | null;
  cognome: number | null;
  /** Alternativa a nome e cognome separati: una sola colonna («Mario Rossi» o «Rossi Mario»). */
  nomeCompleto: number | null;
  cognomePrima: boolean;
  username: number | null;
  ruolo: number | null;
}

export const MAPPATURA_VUOTA: Mappatura = {
  email: null,
  nome: null,
  cognome: null,
  nomeCompleto: null,
  cognomePrima: true,
  username: null,
  ruolo: null,
};

/** Riga dell'anteprima: gli unici campi modificabili dall'utente prima della conferma. */
export interface RigaImport {
  /** Numero di riga nel file (la prima riga dati è la numero 1). */
  n: number;
  nome: string;
  cognome: string;
  email: string;
  username: string;
  /** Valore grezzo della colonna del ruolo (vuoto se il file non l'ha). */
  ruoloGrezzo: string;
  includi: boolean;
}

/** Associazione dei valori della colonna del ruolo ai codici ruolo dell'azienda; `predefinito` per gli altri. */
export interface AssociazioneRuoli {
  perValore: Record<string, string>;
  predefinito: string | null;
}

export interface ContestoControllo {
  esistenti: readonly UtenteAzienda[];
  ruoli: readonly RuoloDisponibile[];
  associazione: AssociazioneRuoli;
}

/** Minuscolo, senza accenti né simboli: confronto tollerante tra intestazioni, ruoli e utenti. */
export function normalizza(testo: string): string {
  return testo
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/** Nome utente automatico `nome.cognome`: minuscolo, senza accenti, spazi e simboli. */
export function generaUsername(nome: string, cognome: string): string {
  const n = normalizza(nome);
  const c = normalizza(cognome);
  return n && c ? `${n}.${c}` : '';
}

// ---------------------------------------------------------------- lettura del file

function testoCella(valore: unknown): string {
  if (valore === null || valore === undefined) {
    return '';
  }
  if (valore instanceof Date) {
    return valore.toISOString().slice(0, 10);
  }
  return String(valore).trim();
}

/** Legge un CSV (separatore `;`, `,` o tabulazione rilevato dalla prima riga; virgolette e BOM gestiti). */
export function leggiCsv(testo: string): Tabella {
  const contenuto = testo.replace(/^﻿/, '');
  const primaRiga = contenuto.split(/\r?\n/, 1)[0] ?? '';
  const separatore = [';', '\t', ','].reduce((migliore, s) =>
    primaRiga.split(s).length > primaRiga.split(migliore).length ? s : migliore,
  );
  const righe: string[][] = [];
  let riga: string[] = [];
  let campo = '';
  let tra = false;
  for (let i = 0; i < contenuto.length; i++) {
    const c = contenuto[i];
    if (tra) {
      if (c === '"' && contenuto[i + 1] === '"') {
        campo += '"';
        i++;
      } else if (c === '"') {
        tra = false;
      } else {
        campo += c;
      }
    } else if (c === '"') {
      tra = true;
    } else if (c === separatore) {
      riga.push(campo.trim());
      campo = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && contenuto[i + 1] === '\n') {
        i++;
      }
      riga.push(campo.trim());
      righe.push(riga);
      riga = [];
      campo = '';
    } else {
      campo += c;
    }
  }
  if (campo !== '' || riga.length > 0) {
    riga.push(campo.trim());
    righe.push(riga);
  }
  return pulisci(righe);
}

/** Toglie le righe interamente vuote e porta tutte le righe alla stessa larghezza. */
function pulisci(righe: string[][]): Tabella {
  const piene = righe.filter((r) => r.some((c) => c !== ''));
  const larghezza = Math.max(0, ...piene.map((r) => r.length));
  return piene.map((r) => Array.from({ length: larghezza }, (_, i) => r[i] ?? ''));
}

/** Legge un file `.xlsx` o `.csv` e ne restituisce i fogli (il CSV ne ha uno solo). */
export async function leggiFile(file: File): Promise<Foglio[]> {
  if (/\.csv$/i.test(file.name) || file.type === 'text/csv') {
    return [{ nome: file.name, dati: leggiCsv(await file.text()) }];
  }
  const fogli = await readXlsxFile(file);
  return fogli.map((f) => ({
    nome: f.sheet,
    dati: pulisci((f.data as unknown[][]).map((r) => r.map(testoCella))),
  }));
}

// ---------------------------------------------------------------- mappatura

const PAROLE = {
  email: /mail|posta/,
  username: /username|nomeutente|login|userid|^utente$/,
  ruolo: /ruolo|mansione|qualifica|profilo|funzione|role/,
  cognomeEsatto: /^cognome$|surname|lastname|familyname/,
  nomeEsatto: /^nome$|^name$|firstname|givenname/,
  completo: /nominativo|nome.*cognome|cognome.*nome|fullname|dipendente|persona/,
  cognome: /cognome/,
  nome: /^nome/,
} as const;

/** Propone l'associazione dalle intestazioni; l'utente la può sempre correggere. */
export function suggerisciMappatura(intestazioni: readonly string[]): Mappatura {
  const norm = intestazioni.map(normalizza);
  const usate = new Set<number>();
  const trova = (campo: keyof typeof PAROLE): number | null => {
    const i = norm.findIndex((h, idx) => h !== '' && !usate.has(idx) && PAROLE[campo].test(h));
    if (i >= 0) {
      usate.add(i);
    }
    return i >= 0 ? i : null;
  };
  // L'ordine conta: «nome utente» è lo username, non il nome; «nome e cognome» è una colonna sola.
  const username = trova('username');
  const email = trova('email');
  const ruolo = trova('ruolo');
  let cognome = trova('cognomeEsatto');
  let nome = trova('nomeEsatto');
  let nomeCompleto: number | null = null;
  if (cognome === null || nome === null) {
    nomeCompleto = trova('completo');
    if (nomeCompleto !== null) {
      cognome = nome = null;
    } else {
      cognome ??= trova('cognome');
      nome ??= trova('nome');
    }
  }
  return { email, nome, cognome, nomeCompleto, cognomePrima: true, username, ruolo };
}

/** I dati minimi per proseguire: email e un modo di avere nome e cognome. */
export function mappaturaCompleta(m: Mappatura): boolean {
  return m.email !== null && (m.nomeCompleto !== null || (m.nome !== null && m.cognome !== null));
}

/**
 * Riduce una cella alla sua forma (maiuscole `X`, minuscole `x`, cifre `9`, resto invariato): è tutto ciò che
 * dell'esempio arriva all'assistente, mai il dato vero. Lo stesso fa il server (`SuggerimentoImportazioneService`).
 */
export function formaCella(testo: string): string {
  return testo
    .slice(0, 40)
    .replace(/\p{Lu}/gu, 'X')
    .replace(/\p{Ll}/gu, 'x')
    .replace(/\p{Nd}/gu, '9');
}

/**
 * Valori della colonna del ruolo che si possono mandare all'assistente: servono (non si associa «Geometra» a un ruolo
 * senza leggerlo), ma una colonna di nomi non deve partire per errore. Si mandano solo se sono mansioni, cioè pochi e
 * ripetuti nel file: una colonna in cui quasi ogni riga ha un valore diverso, o con indirizzi email, resta qui.
 */
export function valoriRuoloInviabili(valori: readonly string[], righe: number): string[] {
  const ripetuti = valori.length < righe;
  return ripetuti && valori.length <= 30 && !valori.some((v) => v.includes('@')) ? valori.map((v) => v.slice(0, 100)) : [];
}

/** Valori distinti (non vuoti) di una colonna, nell'ordine di apparizione. */
export function valoriDistinti(dati: Tabella, colonna: number): string[] {
  return [...new Set(dati.map((r) => r[colonna] ?? '').filter((v) => v !== ''))];
}

/** Associa in automatico i valori del file ai ruoli dell'azienda che hanno lo stesso nome (o codice). */
export function associaRuoliAutomatica(valori: readonly string[], ruoli: readonly RuoloDisponibile[]): Record<string, string> {
  const risultato: Record<string, string> = {};
  for (const v of valori) {
    const n = normalizza(v);
    const ruolo = ruoli.find((r) => normalizza(r.label) === n || normalizza(r.code) === n);
    if (ruolo) {
      risultato[v] = ruolo.code;
    }
  }
  return risultato;
}

// ---------------------------------------------------------------- righe e controlli

function dividiNomeCompleto(testo: string, cognomePrima: boolean): { nome: string; cognome: string } {
  const parti = testo.split(/\s+/).filter(Boolean);
  if (parti.length < 2) {
    return cognomePrima ? { nome: '', cognome: testo } : { nome: testo, cognome: '' };
  }
  // Un solo termine per l'altro dato: i cognomi e i nomi doppi si correggono nell'anteprima.
  return cognomePrima
    ? { cognome: parti[0], nome: parti.slice(1).join(' ') }
    : { nome: parti[0], cognome: parti.slice(1).join(' ') };
}

/** Costruisce le righe dell'anteprima. Gli username mancanti si generano e si rendono unici. */
export function costruisciRighe(
  dati: Tabella,
  mappatura: Mappatura,
  esistenti: readonly UtenteAzienda[],
): RigaImport[] {
  const presi = new Set(esistenti.map((u) => u.username.toLowerCase()));
  const cella = (r: string[], i: number | null) => (i === null ? '' : (r[i] ?? ''));
  return dati.map((r, idx) => {
    const persona =
      mappatura.nomeCompleto !== null
        ? dividiNomeCompleto(cella(r, mappatura.nomeCompleto), mappatura.cognomePrima)
        : { nome: cella(r, mappatura.nome), cognome: cella(r, mappatura.cognome) };
    let username = cella(r, mappatura.username);
    if (username === '') {
      const base = generaUsername(persona.nome, persona.cognome);
      username = base;
      for (let k = 2; base !== '' && presi.has(username.toLowerCase()); k++) {
        username = `${base}${k}`;
      }
    }
    if (username !== '') {
      presi.add(username.toLowerCase());
    }
    return {
      n: idx + 1,
      nome: persona.nome,
      cognome: persona.cognome,
      email: cella(r, mappatura.email),
      username,
      ruoloGrezzo: cella(r, mappatura.ruolo),
      includi: true,
    };
  });
}

/** Ruolo (codice) della riga: quello associato al suo valore, altrimenti il predefinito. */
export function ruoloDellaRiga(riga: RigaImport, associazione: AssociazioneRuoli): string | null {
  return (riga.ruoloGrezzo !== '' ? associazione.perValore[riga.ruoloGrezzo] : undefined) ?? associazione.predefinito;
}

/**
 * Controlla tutte le righe insieme (i duplicati dipendono dalle altre). Una riga scartata dall'utente non conta
 * come duplicato e non ha errori da mostrare. Restituisce, per ogni riga, i problemi in italiano (vuoto = pronta).
 */
export function controllaRighe(righe: readonly RigaImport[], ctx: ContestoControllo): string[][] {
  const usernameEsistenti = new Set(ctx.esistenti.map((u) => u.username.toLowerCase()));
  const emailEsistenti = new Set(ctx.esistenti.map((u) => (u.email ?? '').toLowerCase()).filter(Boolean));
  const codici = new Set(ctx.ruoli.map((r) => r.code));
  const usernameNelFile = new Set<string>();
  const emailNelFile = new Set<string>();
  return righe.map((r) => {
    if (!r.includi) {
      return [];
    }
    const problemi: string[] = [];
    const username = r.username.trim().toLowerCase();
    const email = r.email.trim().toLowerCase();
    if (r.nome.trim() === '') problemi.push('manca il nome');
    if (r.cognome.trim() === '') problemi.push('manca il cognome');
    if (email === '') problemi.push('manca l’email');
    else if (!EMAIL.test(email) || email.length > 255) problemi.push('email non valida');
    if (username === '') problemi.push('manca il nome utente');
    else if (!USERNAME.test(r.username.trim())) problemi.push('nome utente non valido (3-60 caratteri: lettere, numeri . _ @ -)');
    const ruolo = ruoloDellaRiga(r, ctx.associazione);
    if (ruolo === null) problemi.push(r.ruoloGrezzo !== '' ? `ruolo «${r.ruoloGrezzo}» non associato` : 'manca il ruolo');
    else if (!codici.has(ruolo)) problemi.push('ruolo non più disponibile');
    if (username !== '' && usernameEsistenti.has(username)) problemi.push('nome utente già in uso nell’azienda');
    else if (username !== '' && usernameNelFile.has(username)) problemi.push('nome utente ripetuto nel file');
    if (email !== '' && emailEsistenti.has(email)) problemi.push('email già presente nell’azienda');
    else if (email !== '' && emailNelFile.has(email)) problemi.push('email ripetuta nel file');
    if (username !== '') usernameNelFile.add(username);
    if (email !== '') emailNelFile.add(email);
    return problemi;
  });
}

// ---------------------------------------------------------------- esito

export interface EsitoRiga {
  riga: RigaImport;
  stato: 'creato' | 'senzaInvito' | 'errore';
  messaggio: string | null;
}

/** CSV (`;`, con BOM: si apre bene in Excel) delle righe non importate, con il motivo, da correggere e riprovare. */
export function csvErrori(esiti: readonly EsitoRiga[]): string {
  const cella = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const righe = [['Nome', 'Cognome', 'Email', 'Nome utente', 'Ruolo', 'Motivo']];
  for (const e of esiti.filter((x) => x.stato === 'errore')) {
    righe.push([e.riga.nome, e.riga.cognome, e.riga.email, e.riga.username, e.riga.ruoloGrezzo, e.messaggio ?? '']);
  }
  return '﻿' + righe.map((r) => r.map(cella).join(';')).join('\r\n');
}
