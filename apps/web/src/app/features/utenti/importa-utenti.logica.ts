import readXlsxFile from 'read-excel-file/browser';
import { RuoloDisponibile, UtenteAzienda } from './utenti.service';

/**
 * Logica dell'importazione degli utenti da Excel o CSV (voce 5.4): lettura del file, mappatura delle colonne,
 * costruzione e controllo delle righe. Funzioni pure, senza interfaccia: il file non lascia il browser e le righe
 * si creano una a una con `POST /api/users`, che rifà ogni controllo (piano, ruoli, duplicati).
 */

/** Righe massime per importazione: oltre, il file va diviso (ogni riga è una chiamata al provider di identità). */
export const RIGHE_MASSIME = 200;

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
  ruolo: number | null;
}

export const MAPPATURA_VUOTA: Mappatura = {
  email: null,
  nome: null,
  cognome: null,
  nomeCompleto: null,
  cognomePrima: true,
  ruolo: null,
};

/** Riga dell'anteprima: tutti i campi sono modificabili dall'utente prima della conferma. */
export interface RigaImport {
  /** Numero di riga nel file (la prima riga dati è la numero 1). */
  n: number;
  nome: string;
  cognome: string;
  email: string;
  /** Valore grezzo della colonna del ruolo (vuoto se il file non l'ha). */
  ruoloGrezzo: string;
  /** Codice del ruolo dell'azienda: proposto dall'associazione, poi scelto o cambiato dall'utente nell'anteprima. */
  ruolo: string | null;
  includi: boolean;
}

/** Associazione dei valori della colonna del ruolo ai codici ruolo dell'azienda (proposta dall'assistente). */
export type AssociazioneRuoli = Record<string, string>;

export interface ContestoControllo {
  esistenti: readonly UtenteAzienda[];
  ruoli: readonly RuoloDisponibile[];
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
  const contenuto = testo.replace(/^\uFEFF/, '');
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

/** I dati minimi per proseguire: email e un modo di avere nome e cognome. */
export function mappaturaCompleta(m: Mappatura): boolean {
  return m.email !== null && (m.nomeCompleto !== null || (m.nome !== null && m.cognome !== null));
}

const senzaAccenti = (t: string) =>
  t
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .trim();

/** Quota di celle non vuote della colonna che soddisfano `prova`. */
function quota(dati: Tabella, colonna: number, prova: (v: string) => boolean): number {
  const valori = dati.map((r) => r[colonna] ?? '').filter((v) => v !== '');
  return valori.length === 0 ? 0 : valori.filter(prova).length / valori.length;
}

const SOLO_NOME = /^[\p{L}][\p{L}'’.\- ]*$/u;

/**
 * Riconoscimento locale delle colonne, senza assistente: dai titoli (se ci sono) e dalla forma dei dati veri, che qui
 * restano nel browser. Riconosce email, nome e cognome (separati o in una colonna) e la colonna del ruolo; i valori del
 * ruolo si associano ai ruoli dell'azienda se coincidono per nome o codice. Ciò che non è chiaro resta vuoto.
 */
export function riconosciColonne(
  dati: Tabella,
  titoli: readonly string[] | null,
  ruoli: readonly RuoloDisponibile[],
): { mappatura: Mappatura; associazione: AssociazioneRuoli } {
  const larghezza = dati[0]?.length ?? titoli?.length ?? 0;
  const colonne = Array.from({ length: larghezza }, (_, i) => i);
  const titolo = (i: number) => senzaAccenti(titoli?.[i] ?? '');
  const trova = (re: RegExp, escludi: (number | null)[] = []) =>
    colonne.find((i) => !escludi.includes(i) && re.test(titolo(i))) ?? null;

  const email =
    colonne.find((i) => quota(dati, i, (v) => EMAIL.test(v)) >= 0.6) ??
    trova(/\b(e ?mail|mail|posta)\b/);

  let nome = trova(/^(nome|first name|given name|name)$/, [email]);
  let cognome = trova(/^(cognome|surname|last name|family name)$/, [email]);
  let nomeCompleto = trova(
    /(nominativo|nome e cognome|cognome e nome|nome cognome|cognome nome|nome completo|full name|dipendente|persona)/,
    [email, nome, cognome],
  );
  let cognomePrima = true;

  // «Cognome» da solo con celle di più parole: è il nome completo scritto «Rossi Mario».
  if (nome === null && cognome !== null && quota(dati, cognome, (v) => /\s/.test(v)) >= 0.6) {
    nomeCompleto = cognome;
    cognome = null;
  } else if (cognome === null && nome !== null && quota(dati, nome, (v) => /\s/.test(v)) >= 0.6) {
    nomeCompleto = nome;
    nome = null;
    cognomePrima = false;
  }
  if (nomeCompleto !== null) {
    const t = titolo(nomeCompleto);
    cognomePrima =
      !/^(nome e cognome|nome cognome|nome completo|full name|nome)/.test(t) && cognomePrima;
    nome = null;
    cognome = null;
  }

  // Senza titoli utili: colonne di sole lettere, a due a due (nome e cognome) o una sola con più parole.
  if (nomeCompleto === null && (nome === null || cognome === null)) {
    const testuali = colonne.filter(
      (i) =>
        i !== email &&
        i !== nome &&
        i !== cognome &&
        quota(dati, i, (v) => SOLO_NOME.test(v)) >= 0.8,
    );
    if (nome === null && cognome === null) {
      if (testuali.length >= 2) {
        [cognome, nome] = [testuali[0], testuali[1]];
      } else if (testuali.length === 1 && quota(dati, testuali[0], (v) => /\s/.test(v)) >= 0.6) {
        nomeCompleto = testuali[0];
      }
    }
  }

  const usate = [email, nome, cognome, nomeCompleto];
  const nomiRuolo = new Map<string, string>();
  for (const r of ruoli) {
    nomiRuolo.set(senzaAccenti(r.label), r.code);
    nomiRuolo.set(senzaAccenti(r.code), r.code);
  }
  const perTitolo = trova(/^(ruolo|mansione|qualifica|funzione|profilo|livello)/, usate);
  const perValori = colonne.find(
    (i) => !usate.includes(i) && quota(dati, i, (v) => nomiRuolo.has(senzaAccenti(v))) >= 0.5,
  );
  const ruolo = perTitolo ?? perValori ?? null;
  const associazione: AssociazioneRuoli = {};
  if (ruolo !== null) {
    for (const v of valoriDistinti(dati, ruolo)) {
      const codice = nomiRuolo.get(senzaAccenti(v));
      if (codice) associazione[v] = codice;
    }
  }

  return {
    mappatura: { email, nome, cognome, nomeCompleto, cognomePrima, ruolo },
    associazione,
  };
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
  return ripetuti && valori.length <= 30 && !valori.some((v) => v.includes('@'))
    ? valori.map((v) => v.slice(0, 100))
    : [];
}

/** Valori distinti (non vuoti) di una colonna, nell'ordine di apparizione. */
export function valoriDistinti(dati: Tabella, colonna: number): string[] {
  return [...new Set(dati.map((r) => r[colonna] ?? '').filter((v) => v !== ''))];
}

// ---------------------------------------------------------------- righe e controlli

function dividiNomeCompleto(
  testo: string,
  cognomePrima: boolean,
): { nome: string; cognome: string } {
  const parti = testo.split(/\s+/).filter(Boolean);
  if (parti.length < 2) {
    return cognomePrima ? { nome: '', cognome: testo } : { nome: testo, cognome: '' };
  }
  // Un solo termine per l'altro dato: i cognomi e i nomi doppi si correggono nell'anteprima.
  return cognomePrima
    ? { cognome: parti[0], nome: parti.slice(1).join(' ') }
    : { nome: parti[0], cognome: parti.slice(1).join(' ') };
}

/**
 * Nome e cognome da due colonne. Se il cognome manca ma il nome ha più parole («Mario Rossi» nella colonna del nome)
 * la cella si divide: la prima parola è il nome, il resto il cognome. Capita riga per riga, quindi lo decide il codice
 * sui dati veri, non l'assistente (che vede solo la forma).
 */
function nomeECognome(nome: string, cognome: string): { nome: string; cognome: string } {
  const parti = nome.split(/\s+/).filter(Boolean);
  return cognome === '' && parti.length >= 2
    ? { nome: parti[0], cognome: parti.slice(1).join(' ') }
    : { nome, cognome };
}

/** Costruisce le righe dell'anteprima. Il nome di accesso è l'email (ADR 0045): nessun nome utente da generare. */
export function costruisciRighe(
  dati: Tabella,
  mappatura: Mappatura,
  associazione: AssociazioneRuoli = {},
): RigaImport[] {
  const cella = (r: string[], i: number | null) => (i === null ? '' : (r[i] ?? ''));
  return dati.map((r, idx) => {
    const persona =
      mappatura.nomeCompleto !== null
        ? dividiNomeCompleto(cella(r, mappatura.nomeCompleto), mappatura.cognomePrima)
        : nomeECognome(cella(r, mappatura.nome), cella(r, mappatura.cognome));
    return {
      n: idx + 1,
      nome: persona.nome,
      cognome: persona.cognome,
      email: cella(r, mappatura.email),
      ruoloGrezzo: cella(r, mappatura.ruolo),
      ruolo: associazione[cella(r, mappatura.ruolo)] ?? null,
      includi: true,
    };
  });
}

/** Un problema di una riga, legato alla cella da correggere (così la pagina evidenzia proprio quella). */
export interface Problema {
  campo: 'nome' | 'cognome' | 'email' | 'ruolo';
  testo: string;
}

/**
 * Controlla tutte le righe insieme (i duplicati dipendono dalle altre). Una riga scartata dall'utente non conta
 * come duplicato e non ha errori da mostrare. Restituisce, per ogni riga, i problemi (vuoto = nessun problema).
 * Un'email già presente nell'azienda NON è un problema: la riga va tra le «già presenti» ({@link giaPresenti}).
 */
export function controllaRighe(righe: readonly RigaImport[], ctx: ContestoControllo): Problema[][] {
  const codici = new Set(ctx.ruoli.map((r) => r.code));
  const emailNelFile = new Set<string>();
  return righe.map((r) => {
    if (!r.includi) {
      return [];
    }
    const problemi: Problema[] = [];
    const email = r.email.trim().toLowerCase();
    if (r.nome.trim() === '') problemi.push({ campo: 'nome', testo: 'manca il nome' });
    if (r.cognome.trim() === '') problemi.push({ campo: 'cognome', testo: 'manca il cognome' });
    if (email === '') problemi.push({ campo: 'email', testo: 'manca l’email' });
    else if (!EMAIL.test(email) || email.length > 255)
      problemi.push({ campo: 'email', testo: 'email non valida' });
    else if (emailNelFile.has(email))
      problemi.push({ campo: 'email', testo: 'email ripetuta nel file' });
    if (r.ruolo === null)
      problemi.push({
        campo: 'ruolo',
        testo:
          r.ruoloGrezzo !== ''
            ? `scegli il ruolo («${r.ruoloGrezzo}» non è associato)`
            : 'scegli il ruolo',
      });
    else if (!codici.has(r.ruolo))
      problemi.push({ campo: 'ruolo', testo: 'ruolo non più disponibile' });
    if (email !== '') emailNelFile.add(email);
    return problemi;
  });
}

/** Per ogni riga, l'utente dell'azienda con la stessa email (`null` se è una persona nuova). */
export function giaPresenti(
  righe: readonly RigaImport[],
  esistenti: readonly UtenteAzienda[],
): (UtenteAzienda | null)[] {
  const perEmail = new Map(
    esistenti.filter((u) => u.email).map((u) => [(u.email as string).toLowerCase(), u]),
  );
  return righe.map((r) => perEmail.get(r.email.trim().toLowerCase()) ?? null);
}

/** Gruppo di una riga nell'anteprima: solo le «nuove» si creano. */
export type StatoRiga = 'nuova' | 'presente' | 'correggere' | 'scartata';

export function statoRiga(
  riga: RigaImport,
  problemi: readonly Problema[],
  esistente: UtenteAzienda | null,
): StatoRiga {
  if (!riga.includi) return 'scartata';
  if (esistente) return 'presente';
  return problemi.length > 0 ? 'correggere' : 'nuova';
}

/** Ricerca nell'anteprima: nome, cognome, email e ruolo del file; maiuscole e accenti non contano. */
export function rigaCorrisponde(riga: RigaImport, testo: string): boolean {
  const norm = (v: string) =>
    v
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  const testoRiga = norm([riga.nome, riga.cognome, riga.email, riga.ruoloGrezzo].join(' '));
  return norm(testo)
    .split(/\s+/)
    .filter(Boolean)
    .every((p) => testoRiga.includes(p));
}

// ---------------------------------------------------------------- esito

/** Riga non importata, dallo storico delle importazioni (voce 2.11c). */
export interface RigaNonImportata {
  firstName: string;
  lastName: string;
  email: string;
  ruoli: string;
  error: string | null;
}

/** CSV (`;`, con BOM: si apre bene in Excel) delle righe non importate, con il motivo, da correggere e riprovare. */
export function csvErrori(righe: readonly RigaNonImportata[]): string {
  const cella = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const tabella = [['Nome', 'Cognome', 'Email', 'Ruolo', 'Motivo']];
  for (const r of righe) {
    tabella.push([r.firstName, r.lastName, r.email, r.ruoli, r.error ?? '']);
  }
  return '\ufeff' + tabella.map((r) => r.map(cella).join(';')).join('\r\n');
}
