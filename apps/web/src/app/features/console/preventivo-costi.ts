/**
 * Preventivo dei costi di esercizio di Civil Beefy (console di piattaforma, ADR 0041).
 *
 * Catalogo delle voci e calcolo, senza dipendenze da Angular: la pagina lo mostra, i test lo verificano.
 * I prezzi sono stime di mercato (EUR, IVA esclusa) da verificare sui listini prima di ogni decisione:
 * si correggono dalla pagina, qui stanno solo i valori di partenza.
 */

/** Data in cui i valori di partenza sono stati confrontati con i listini pubblici. */
export const VERIFICA_PREZZI = '7 dicembre 2026';

export type Hosting = 'vps' | 'kubernetes';
export type Database = 'docker' | 'gestito';

export interface Scenario {
  hosting: Hosting;
  database: Database;
}

/** Ipotesi di utilizzo da cui dipendono le quantità. */
export interface Ipotesi {
  aziende: number;
  utentiPerAzienda: number;
  gbPerAzienda: number;
  gbBackup: number;
  gbUscitaPerAzienda: number;
  mailPerUtente: number;
  richiesteAiPerUtente: number;
  tokenIn: number;
  tokenOut: number;
  minutiVocePerUtente: number;
  pagineDocPerUtente: number;
  waServizioPerUtente: number;
  waCodiciPerUtente: number;
  waPromozionaliPerAzienda: number;
  waRisposteLiberePerUtente: number;
}

export const IPOTESI_BASE: Readonly<Ipotesi> = {
  aziende: 10,
  utentiPerAzienda: 8,
  gbPerAzienda: 20,
  gbBackup: 30,
  gbUscitaPerAzienda: 5,
  mailPerUtente: 40,
  richiesteAiPerUtente: 60,
  tokenIn: 3000,
  tokenOut: 500,
  minutiVocePerUtente: 10,
  pagineDocPerUtente: 30,
  waServizioPerUtente: 20,
  waCodiciPerUtente: 2,
  waPromozionaliPerAzienda: 0,
  waRisposteLiberePerUtente: 10,
};

export interface CampoIpotesi {
  chiave: keyof Ipotesi;
  etichetta: string;
  unita: string;
}

export interface GruppoIpotesi {
  titolo: string;
  campi: CampoIpotesi[];
}

export const GRUPPI_IPOTESI: readonly GruppoIpotesi[] = [
  {
    titolo: 'Clienti',
    campi: [
      { chiave: 'aziende', etichetta: 'Aziende clienti', unita: 'aziende' },
      { chiave: 'utentiPerAzienda', etichetta: 'Utenti per azienda', unita: 'utenti' },
    ],
  },
  {
    titolo: 'Archiviazione e posta',
    campi: [
      { chiave: 'gbPerAzienda', etichetta: 'Allegati per azienda', unita: 'GB' },
      { chiave: 'gbUscitaPerAzienda', etichetta: 'Download al mese per azienda', unita: 'GB' },
      { chiave: 'gbBackup', etichetta: 'Copie del database fuori sede', unita: 'GB' },
      { chiave: 'mailPerUtente', etichetta: 'E-mail al mese per utente', unita: 'mail' },
    ],
  },
  {
    titolo: 'Assistente AI',
    campi: [
      {
        chiave: 'richiesteAiPerUtente',
        etichetta: 'Richieste al mese per utente',
        unita: 'richieste',
      },
      { chiave: 'tokenIn', etichetta: 'Testo medio inviato al modello', unita: 'token' },
      { chiave: 'tokenOut', etichetta: 'Risposta media del modello', unita: 'token' },
      {
        chiave: 'minutiVocePerUtente',
        etichetta: 'Messaggi vocali al mese per utente',
        unita: 'minuti',
      },
      {
        chiave: 'pagineDocPerUtente',
        etichetta: 'Foto e pagine di documenti per utente',
        unita: 'pagine',
      },
    ],
  },
  {
    titolo: 'WhatsApp',
    campi: [
      {
        chiave: 'waServizioPerUtente',
        etichetta: 'Avvisi di servizio per utente',
        unita: 'messaggi',
      },
      {
        chiave: 'waCodiciPerUtente',
        etichetta: 'Codici di verifica per utente',
        unita: 'messaggi',
      },
      {
        chiave: 'waPromozionaliPerAzienda',
        etichetta: 'Messaggi promozionali per azienda',
        unita: 'messaggi',
      },
      {
        chiave: 'waRisposteLiberePerUtente',
        etichetta: 'Risposte entro 24 ore per utente',
        unita: 'messaggi',
      },
    ],
  },
];

export type Categoria =
  | 'Server e rete'
  | 'Database'
  | 'Dominio e certificati'
  | 'Archiviazione S3'
  | 'Posta in uscita'
  | 'Assistente AI'
  | 'WhatsApp'
  | 'Strumenti e distribuzione';

export const CATEGORIE: readonly Categoria[] = [
  'Server e rete',
  'Database',
  'Dominio e certificati',
  'Archiviazione S3',
  'Posta in uscita',
  'Assistente AI',
  'WhatsApp',
  'Strumenti e distribuzione',
];

export interface VoceCosto {
  id: string;
  categoria: Categoria;
  nome: string;
  /** Unità del prezzo, ad esempio «mese», «GB», «milione di token». */
  unita: string;
  /** `anno`: il prezzo è annuale e il preventivo lo divide per dodici. */
  periodo: 'mese' | 'anno';
  /** Prezzo unitario di partenza, EUR IVA esclusa. */
  prezzo: number;
  quantita: (i: Ipotesi) => number;
  /** Se presente, la voce conta solo negli scenari per cui restituisce vero. */
  quando?: (s: Scenario) => boolean;
  nota?: string;
  fonte?: string;
}

const utenti = (i: Ipotesi): number => i.aziende * i.utentiPerAzienda;
const milioni = (n: number): number => n / 1_000_000;

export const VOCI: readonly VoceCosto[] = [
  // Server e rete
  {
    id: 'vps-produzione',
    categoria: 'Server e rete',
    nome: 'Server di produzione (4 vCPU, 8 GB) con Docker Compose',
    unita: 'mese',
    periodo: 'mese',
    prezzo: 25,
    quantita: () => 1,
    quando: (s) => s.hosting === 'vps',
    nota: 'Hetzner ha rincarato due volte nel 2026: confronta anche OVHcloud, Scaleway, Contabo.',
    fonte: 'https://www.hetzner.com/cloud',
  },
  {
    id: 'vps-backup',
    categoria: 'Server e rete',
    nome: 'Copie automatiche del server',
    unita: 'mese',
    periodo: 'mese',
    prezzo: 5,
    quantita: () => 1,
    quando: (s) => s.hosting === 'vps',
  },
  {
    id: 'vps-prova',
    categoria: 'Server e rete',
    nome: 'Server di prova (collaudo prima del rilascio)',
    unita: 'mese',
    periodo: 'mese',
    prezzo: 10,
    quantita: () => 1,
    quando: (s) => s.hosting === 'vps',
  },
  {
    id: 'k8s-nodi',
    categoria: 'Server e rete',
    nome: 'Nodi di lavoro Kubernetes (4 vCPU, 8 GB)',
    unita: 'nodo al mese',
    periodo: 'mese',
    prezzo: 25,
    quantita: () => 3,
    quando: (s) => s.hosting === 'kubernetes',
    nota: 'Tre nodi per tollerare il guasto di uno.',
    fonte: 'https://www.digitalocean.com/pricing/kubernetes',
  },
  {
    id: 'k8s-controllo',
    categoria: 'Server e rete',
    nome: 'Piano di controllo gestito',
    unita: 'mese',
    periodo: 'mese',
    prezzo: 0,
    quantita: () => 1,
    quando: (s) => s.hosting === 'kubernetes',
    nota: 'Gratuito presso alcuni fornitori, circa 70 € su Amazon EKS.',
  },
  {
    id: 'k8s-bilanciatore',
    categoria: 'Server e rete',
    nome: 'Bilanciatore di carico',
    unita: 'mese',
    periodo: 'mese',
    prezzo: 12,
    quantita: () => 1,
    quando: (s) => s.hosting === 'kubernetes',
  },
  {
    id: 'k8s-volumi',
    categoria: 'Server e rete',
    nome: 'Volumi persistenti',
    unita: 'GB al mese',
    periodo: 'mese',
    prezzo: 0.1,
    quantita: () => 100,
    quando: (s) => s.hosting === 'kubernetes',
  },
  {
    id: 'k8s-prova',
    categoria: 'Server e rete',
    nome: 'Ambiente di prova (un nodo)',
    unita: 'mese',
    periodo: 'mese',
    prezzo: 25,
    quantita: () => 1,
    quando: (s) => s.hosting === 'kubernetes',
  },

  // Database
  {
    id: 'db-docker',
    categoria: 'Database',
    nome: 'PostgreSQL in un contenitore Docker: volume dedicato e copie',
    unita: 'mese',
    periodo: 'mese',
    prezzo: 5,
    quantita: () => 1,
    quando: (s) => s.database === 'docker',
    nota: 'Costa poco, ma senza replica: copie, aggiornamenti e ripristino sono a carico nostro.',
  },
  {
    id: 'db-gestito',
    categoria: 'Database',
    nome: 'PostgreSQL gestito (2 vCPU, 4 GB, copie giornaliere)',
    unita: 'mese',
    periodo: 'mese',
    prezzo: 35,
    quantita: () => 1,
    quando: (s) => s.database === 'gestito',
    nota: 'Con replica di riserva per l’alta disponibilità circa il doppio.',
    fonte: 'https://www.digitalocean.com/pricing/managed-databases',
  },

  // Dominio e certificati
  {
    id: 'dominio',
    categoria: 'Dominio e certificati',
    nome: 'Dominio principale (.it o .com)',
    unita: 'anno',
    periodo: 'anno',
    prezzo: 15,
    quantita: () => 1,
  },
  {
    id: 'dominio-sotto',
    categoria: 'Dominio e certificati',
    nome: 'Dominio di riserva per la posta e i marchi (.eu)',
    unita: 'anno',
    periodo: 'anno',
    prezzo: 8,
    quantita: () => 1,
  },
  {
    id: 'tls',
    categoria: 'Dominio e certificati',
    nome: 'Certificati TLS (Let’s Encrypt, rinnovo automatico)',
    unita: 'mese',
    periodo: 'mese',
    prezzo: 0,
    quantita: () => 1,
  },

  // Archiviazione S3
  {
    id: 's3-allegati',
    categoria: 'Archiviazione S3',
    nome: 'Allegati e foto di cantiere',
    unita: 'GB al mese',
    periodo: 'mese',
    prezzo: 0.025,
    quantita: (i) => i.aziende * i.gbPerAzienda,
    fonte: 'https://aws.amazon.com/s3/pricing/',
  },
  {
    id: 's3-contratti',
    categoria: 'Archiviazione S3',
    nome: 'Contratti firmati delle aziende (bucket dedicato)',
    unita: 'GB al mese',
    periodo: 'mese',
    prezzo: 0.025,
    quantita: (i) => i.aziende * 0.1,
  },
  {
    id: 's3-rilasci',
    categoria: 'Archiviazione S3',
    nome: 'Installer Windows e APK Android (bucket dei rilasci)',
    unita: 'GB al mese',
    periodo: 'mese',
    prezzo: 0.025,
    quantita: () => 1,
  },
  {
    id: 's3-backup',
    categoria: 'Archiviazione S3',
    nome: 'Copie del database fuori sede',
    unita: 'GB al mese',
    periodo: 'mese',
    prezzo: 0.025,
    quantita: (i) => i.gbBackup,
  },
  {
    id: 's3-uscita',
    categoria: 'Archiviazione S3',
    nome: 'Traffico in uscita (download di allegati e installer)',
    unita: 'GB',
    periodo: 'mese',
    prezzo: 0.09,
    quantita: (i) => i.aziende * i.gbUscitaPerAzienda,
    nota: 'Presso fornitori compatibili S3 europei (Scaleway, OVHcloud, Hetzner) è spesso incluso.',
  },

  // Posta in uscita
  {
    id: 'mail-invio',
    categoria: 'Posta in uscita',
    nome: 'Invio e-mail del sistema (inviti, avvisi, scadenze)',
    unita: '1.000 e-mail',
    periodo: 'mese',
    prezzo: 0.1,
    quantita: (i) => (utenti(i) * i.mailPerUtente) / 1000,
    fonte: 'https://aws.amazon.com/ses/pricing/',
    nota: 'Amazon SES dal 21 luglio 2026 propone anche piani con canone: controlla quale conviene.',
  },
  {
    id: 'mail-caselle',
    categoria: 'Posta in uscita',
    nome: 'Caselle del dominio (assistenza, amministrazione)',
    unita: 'casella al mese',
    periodo: 'mese',
    prezzo: 6,
    quantita: () => 2,
    nota: 'Servono per ricevere le risposte e per SPF, DKIM e DMARC credibili. Alternative più economiche: Zoho, Infomaniak.',
  },

  // Assistente AI
  {
    id: 'ai-ingresso',
    categoria: 'Assistente AI',
    nome: 'Testo inviato al modello (domande, contesto, strumenti)',
    unita: 'milione di token',
    periodo: 'mese',
    prezzo: 0.5,
    quantita: (i) => milioni(utenti(i) * i.richiesteAiPerUtente * i.tokenIn),
    nota: 'Prezzo di un modello veloce della fascia media: cambia molto da un provider all’altro (ADR 0038).',
  },
  {
    id: 'ai-uscita',
    categoria: 'Assistente AI',
    nome: 'Risposte del modello',
    unita: 'milione di token',
    periodo: 'mese',
    prezzo: 3,
    quantita: (i) => milioni(utenti(i) * i.richiesteAiPerUtente * i.tokenOut),
  },
  {
    id: 'ai-voce',
    categoria: 'Assistente AI',
    nome: 'Trascrizione dei messaggi vocali',
    unita: 'minuto',
    periodo: 'mese',
    prezzo: 0.006,
    quantita: (i) => utenti(i) * i.minutiVocePerUtente,
  },
  {
    id: 'ai-documenti',
    categoria: 'Assistente AI',
    nome: 'Lettura di foto e documenti (fatture, DDT, rapportini)',
    unita: 'pagina',
    periodo: 'mese',
    prezzo: 0.004,
    quantita: (i) => utenti(i) * i.pagineDocPerUtente,
  },

  // WhatsApp
  {
    id: 'wa-servizio',
    categoria: 'WhatsApp',
    nome: 'Avvisi di servizio (scadenze, richieste, presa visione)',
    unita: 'messaggio',
    periodo: 'mese',
    prezzo: 0.0248,
    quantita: (i) => utenti(i) * i.waServizioPerUtente,
    nota: 'Categoria «utility»: Meta addebita ogni messaggio consegnato, con sconti a scaglioni.',
    fonte: 'https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing',
  },
  {
    id: 'wa-codici',
    categoria: 'WhatsApp',
    nome: 'Codici di verifica',
    unita: 'messaggio',
    periodo: 'mese',
    prezzo: 0.0248,
    quantita: (i) => utenti(i) * i.waCodiciPerUtente,
    nota: 'Categoria «authentication».',
  },
  {
    id: 'wa-promozionali',
    categoria: 'WhatsApp',
    nome: 'Messaggi promozionali e comunicazioni commerciali',
    unita: 'messaggio',
    periodo: 'mese',
    prezzo: 0.0658,
    quantita: (i) => i.aziende * i.waPromozionaliPerAzienda,
    nota: 'La tariffa per l’Italia è la più alta: le fonti consultate non concordano (0,057–0,066 €).',
  },
  {
    id: 'wa-risposte',
    categoria: 'WhatsApp',
    nome: 'Risposte entro 24 ore da un messaggio dell’utente',
    unita: 'messaggio',
    periodo: 'mese',
    prezzo: 0,
    quantita: (i) => utenti(i) * i.waRisposteLiberePerUtente,
    nota: 'Gratuite: l’assistente su WhatsApp costa solo i token AI.',
  },
  {
    id: 'wa-fornitore',
    categoria: 'WhatsApp',
    nome: 'Fornitore ufficiale dell’accesso (BSP) e numero dedicato',
    unita: 'mese',
    periodo: 'mese',
    prezzo: 49,
    quantita: () => 1,
    nota: 'Canone indicativo. Alcuni BSP, come Twilio, non hanno canone ma sommano circa 0,005 € a ogni messaggio.',
  },

  // Strumenti e distribuzione
  {
    id: 'firma-codice',
    categoria: 'Strumenti e distribuzione',
    nome: 'Firma del codice dell’installer Windows',
    unita: 'anno',
    periodo: 'anno',
    prezzo: 120,
    quantita: () => 1,
    nota: 'Senza firma Windows SmartScreen avvisa i clienti. Costo tra servizio a canone e certificato OV.',
  },
  {
    id: 'github',
    categoria: 'Strumenti e distribuzione',
    nome: 'GitHub Team: repository privato e CI',
    unita: 'persona al mese',
    periodo: 'mese',
    prezzo: 4,
    quantita: () => 3,
  },
  {
    id: 'monitoraggio',
    categoria: 'Strumenti e distribuzione',
    nome: 'Monitoraggio esterno (raggiungibilità e avvisi)',
    unita: 'mese',
    periodo: 'mese',
    prezzo: 7,
    quantita: () => 1,
    nota: 'Loki, Prometheus e Grafana girano già sul server (ADR 0037): da soli non avvisano se il server è spento.',
  },
];

/** Percentuale aggiunta al subtotale per i costi non previsti. */
export const IMPREVISTI = 0.1;

export interface Riga {
  voce: VoceCosto;
  prezzo: number;
  quantita: number;
  mensile: number;
}

export interface Sezione {
  categoria: Categoria;
  righe: Riga[];
  mensile: number;
}

export interface Preventivo {
  sezioni: Sezione[];
  subtotale: number;
  imprevisti: number;
  mensile: number;
  annuo: number;
  perAzienda: number;
}

/** Valore non negativo: un campo vuoto o negativo vale zero. */
export function nonNegativo(v: number | null | undefined): number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0;
}

/** Calcola il preventivo mensile; `prezzi` sostituisce i prezzi di partenza per identificativo di voce. */
export function calcola(
  voci: readonly VoceCosto[],
  prezzi: Readonly<Record<string, number>>,
  ipotesi: Ipotesi,
  scenario: Scenario,
): Preventivo {
  const sezioni: Sezione[] = CATEGORIE.map((categoria) => {
    const righe = voci
      .filter((v) => v.categoria === categoria && (v.quando?.(scenario) ?? true))
      .map((voce): Riga => {
        const prezzo = nonNegativo(prezzi[voce.id] ?? voce.prezzo);
        const quantita = nonNegativo(voce.quantita(ipotesi));
        const mensile = (prezzo * quantita) / (voce.periodo === 'anno' ? 12 : 1);
        return { voce, prezzo, quantita, mensile };
      });
    return { categoria, righe, mensile: righe.reduce((somma, r) => somma + r.mensile, 0) };
  }).filter((s) => s.righe.length > 0);

  const subtotale = sezioni.reduce((somma, s) => somma + s.mensile, 0);
  const imprevisti = subtotale * IMPREVISTI;
  const mensile = subtotale + imprevisti;
  const aziende = nonNegativo(ipotesi.aziende);
  return {
    sezioni,
    subtotale,
    imprevisti,
    mensile,
    annuo: mensile * 12,
    perAzienda: aziende > 0 ? mensile / aziende : 0,
  };
}

export const SCENARI: readonly { etichetta: string; scenario: Scenario }[] = [
  {
    etichetta: 'VPS con Docker, database in Docker',
    scenario: { hosting: 'vps', database: 'docker' },
  },
  {
    etichetta: 'VPS con Docker, database gestito',
    scenario: { hosting: 'vps', database: 'gestito' },
  },
  {
    etichetta: 'Kubernetes, database in Docker',
    scenario: { hosting: 'kubernetes', database: 'docker' },
  },
  {
    etichetta: 'Kubernetes, database gestito',
    scenario: { hosting: 'kubernetes', database: 'gestito' },
  },
];
