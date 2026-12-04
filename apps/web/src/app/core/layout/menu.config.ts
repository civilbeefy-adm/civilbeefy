/**
 * Definizione unica del menu di navigazione: da qui si generano il menu (nelle tre varianti)
 * e le rotte segnaposto. Voce, ordine e visibilità vengono dalla specifica del prodotto.
 *
 * La visibilità si decide solo con permessi e funzionalità di piano, mai con il nome del ruolo.
 * Il frontend nasconde la UI: la protezione vera resta nel backend.
 */
export interface VoceMenu {
  etichetta: string;
  /** Icona Material (obbligatoria per i gruppi di primo livello). */
  icona?: string;
  /** Rotta della voce. Un gruppo non ne ha. */
  rotta?: string;
  /** Permesso richiesto (vale anche per i figli). */
  permesso?: string;
  /** Funzionalità di piano richiesta (vale anche per i figli). */
  funzionalita?: string;
  /** La voce resta attiva anche sulle sotto-rotte (es. `/notifiche/:id`). */
  prefisso?: boolean;
  /** Modulo non ancora esistente: la rotta mostra la pagina «In arrivo». */
  segnaposto?: boolean;
  figli?: VoceMenu[];
}

/** Permessi di livello usati dal menu (mappa sui ruoli: vedi docs/gestione-utenti-e-aziende.md). */
const DIREZIONE = 'management:view'; // Proprietà, Manager, Amministrativo
const COORDINAMENTO = 'site:coordinate'; // Capocantiere+
const LAVORO = 'site:work'; // Operaio, Caposquadra
const SQUADRA = 'site:team'; // Caposquadra
const CANTIERE = 'site:view'; // consultazione dei dati di cantiere
const RUOLI = 'roles:manage'; // Proprietà (per impostazione; si può concedere a un ruolo, ADR 0035)

const voce = (etichetta: string, rotta: string, permesso?: string): VoceMenu => ({
  etichetta,
  rotta,
  permesso,
  segnaposto: true,
});

export const MENU: VoceMenu[] = [
  {
    etichetta: 'Home',
    icona: 'home',
    figli: [
      { etichetta: 'Operativa di oggi', rotta: '/', permesso: DIREZIONE },
      voce('Numeri', '/home/numeri', DIREZIONE),
      voce('Costi operativi', '/home/costi', DIREZIONE),
    ],
  },
  {
    etichetta: 'Cantieri',
    icona: 'construction',
    permesso: CANTIERE,
    figli: [
      voce('Elenco cantieri', '/cantieri'),
      {
        etichetta: 'Scheda cantiere',
        figli: [
          voce('Dati e semaforo', '/cantieri/scheda/dati'),
          voce('Nomine', '/cantieri/scheda/nomine'),
          voce('Contatti esterni', '/cantieri/scheda/contatti'),
        ],
      },
    ],
  },
  {
    etichetta: 'Utenti',
    icona: 'manage_accounts',
    figli: [
      { etichetta: 'Utenti', rotta: '/utenti', permesso: 'users:manage' },
      { etichetta: 'Permessi per ruolo', rotta: '/utenti/permessi', permesso: RUOLI },
    ],
  },
  {
    etichetta: 'Maestranze',
    icona: 'engineering',
    figli: [
      voce('Le mie ore', '/maestranze/ore', LAVORO),
      voce('Ferie e malattia', '/maestranze/ferie', LAVORO),
      voce('La mia squadra', '/maestranze/squadra', SQUADRA),
      voce('Personale della ditta', '/maestranze/personale', COORDINAMENTO),
      voce('Subappalto e cottimo', '/maestranze/subappalto', COORDINAMENTO),
      voce('Elenco personale', '/maestranze/elenco', COORDINAMENTO),
      voce('Richieste', '/maestranze/richieste', COORDINAMENTO),
    ],
  },
  {
    etichetta: 'Attrezzature',
    icona: 'build',
    figli: [
      voce('Ore attrezzature', '/attrezzature/ore', CANTIERE),
      voce('Inventario di cantiere', '/attrezzature/inventario', COORDINAMENTO),
      voce('Noleggi e acquisti', '/attrezzature/noleggi', COORDINAMENTO),
      voce('Parco di proprietà', '/attrezzature/parco', COORDINAMENTO),
      voce('Registro gasolio', '/attrezzature/gasolio', CANTIERE),
      voce('Segnalazioni', '/attrezzature/segnalazioni', COORDINAMENTO),
    ],
  },
  {
    etichetta: 'Rapportini',
    icona: 'assignment',
    figli: [
      voce('Rapportino del giorno', '/rapportini/giorno', CANTIERE),
      voce('Lista da fare', '/rapportini/lista', COORDINAMENTO),
      voce('Archivio rapportini', '/rapportini/archivio', COORDINAMENTO),
    ],
  },
  {
    etichetta: 'Materiali',
    icona: 'inventory_2',
    figli: [
      voce('Elenco materiali', '/materiali/elenco', COORDINAMENTO),
      voce('DDT', '/materiali/ddt', COORDINAMENTO),
      voce('Carica DDT', '/materiali/carica-ddt', LAVORO),
      voce('Materiale usato', '/materiali/usato', LAVORO),
    ],
  },
  {
    etichetta: 'Fornitori',
    icona: 'local_shipping',
    figli: [
      voce('Indagine di mercato', '/fornitori/indagine', COORDINAMENTO),
      voce('Richieste di offerta', '/fornitori/offerte', CANTIERE),
      voce('Fatture manutenzioni', '/fornitori/fatture', DIREZIONE),
    ],
  },
  {
    etichetta: 'Contabilità',
    icona: 'account_balance',
    permesso: DIREZIONE,
    figli: [
      voce('Costi industriali', '/contabilita/costi'),
      voce('Contabilità attiva', '/contabilita/attiva'),
      voce('Contabilità passiva', '/contabilita/passiva'),
    ],
  },
  {
    etichetta: 'Gantt e WBS',
    icona: 'timeline',
    permesso: CANTIERE,
    figli: [voce('Gantt', '/gantt'), voce('Confronto', '/gantt/confronto'), voce('WBS', '/gantt/wbs')],
  },
  {
    etichetta: 'Archivio',
    icona: 'folder',
    figli: [
      voce('Foto di cantiere', '/archivio/foto', 'attachments:read'),
      voce('Contrattualistica', '/archivio/contratti', COORDINAMENTO),
      voce('Stazione appaltante', '/archivio/stazione-appaltante', COORDINAMENTO),
    ],
  },
  {
    // Già presenti prima del menu a gruppi: restano con gli stessi permessi.
    etichetta: 'Comunicazione',
    icona: 'campaign',
    figli: [
      { etichetta: 'Notifiche', rotta: '/notifiche', prefisso: true },
      { etichetta: 'Comunicazioni', rotta: '/comunicazioni', permesso: 'notifications:send', prefisso: true },
      { etichetta: 'Assistente', rotta: '/assistente', permesso: 'assistant:use', funzionalita: 'aiAssistant' },
    ],
  },
];
