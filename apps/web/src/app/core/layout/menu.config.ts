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
  /**
   * Permessi in alternativa a `permesso`: ne basta uno perché la voce compaia. Ciascuno ha la sua etichetta
   * nell'editor dei ruoli (es. le ore dentro «Gestione squadre», voce 1.12r).
   */
  ancheCon?: readonly { chiave: string; etichetta: string }[];
  /** Funzionalità di piano richiesta (vale anche per i figli). */
  funzionalita?: string;
  /** La voce resta attiva anche sulle sotto-rotte (es. `/notifiche/:id`). */
  prefisso?: boolean;
  /** Modulo non ancora esistente: la rotta mostra la pagina «In arrivo». */
  segnaposto?: boolean;
  /**
   * Voce anche nella barra in basso del telefono (voce 4.7b): etichetta breve, icona e posizione
   * (da sinistra). Compare solo se la voce passa il filtro dei permessi, come nel menu.
   */
  mobile?: { posizione: number; etichetta: string; icona: string };
  figli?: VoceMenu[];
}

const RUOLI = 'roles:manage'; // solo il ruolo di sistema per impostazione; si può concedere a un ruolo (ADR 0035)

/**
 * Ogni voce con una pagina ha due permessi, `<chiave>:view` (la voce compare e si consulta) e `<chiave>:edit`
 * (si può anche modificare), definiti nel backend (`VociMenu`). Il menu usa «vedere»; «modificare» serve alle pagine.
 */
const voce = (etichetta: string, rotta: string, chiave: string): VoceMenu => ({
  etichetta,
  rotta,
  permesso: `${chiave}:view`,
  segnaposto: true,
});

export const MENU: VoceMenu[] = [
  {
    etichetta: 'Dashboard',
    icona: 'dashboard',
    rotta: '/',
    permesso: 'home-oggi:view',
    mobile: { posizione: 1, etichetta: 'Oggi', icona: 'today' },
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
    etichetta: 'Cantieri',
    icona: 'construction',
    figli: [
      {
        etichetta: 'Elenco cantieri',
        rotta: '/cantieri',
        permesso: 'cantieri-elenco:view',
        prefisso: true,
      },
    ],
  },
  {
    etichetta: 'Maestranze',
    icona: 'engineering',
    figli: [
      {
        etichetta: 'Gestione squadre',
        rotta: '/maestranze/squadre',
        permesso: 'maestranze-elenco:view',
        mobile: { posizione: 3, etichetta: 'Ore', icona: 'schedule' },
        ancheCon: [
          { chiave: 'maestranze-ore', etichetta: 'Gestione squadre, le mie ore' },
          { chiave: 'maestranze-squadra', etichetta: 'Gestione squadre, ore della squadra' },
          { chiave: 'maestranze-personale', etichetta: 'Gestione squadre, ore della ditta' },
        ],
      },
      voce('Ferie e malattia', '/maestranze/ferie', 'maestranze-ferie'),
      {
        etichetta: 'Subappalto e cottimo',
        rotta: '/maestranze/subappalto',
        permesso: 'maestranze-subappalto:view',
      },
      {
        etichetta: 'Elenco personale',
        rotta: '/maestranze/elenco',
        permesso: 'maestranze-elenco:view',
      },
      {
        etichetta: 'Costo della settimana',
        rotta: '/maestranze/costo-settimana',
        permesso: 'maestranze-elenco:view',
      },
      voce('Richieste', '/maestranze/richieste', 'maestranze-richieste'),
    ],
  },
  {
    etichetta: 'Attrezzature',
    icona: 'build',
    figli: [
      {
        etichetta: 'Ore attrezzature',
        rotta: '/attrezzature/ore',
        permesso: 'attrezzature-ore:view',
        mobile: { posizione: 4, etichetta: 'Mezzi', icona: 'build' },
      },
      {
        etichetta: 'Inventario di cantiere',
        rotta: '/attrezzature/inventario',
        permesso: 'attrezzature-inventario:view',
      },
      {
        etichetta: 'Noleggi e acquisti',
        rotta: '/attrezzature/noleggi',
        permesso: 'attrezzature-noleggi:view',
      },
      {
        etichetta: 'Parco di proprietà',
        rotta: '/attrezzature/parco',
        // Resta evidenziata con il dettaglio aperto (/attrezzature/parco/:id, voce 4.6a).
        prefisso: true,
        permesso: 'attrezzature-parco:view',
      },
      voce('Registro gasolio', '/attrezzature/gasolio', 'attrezzature-gasolio'),
      {
        etichetta: 'Segnalazioni',
        rotta: '/attrezzature/segnalazioni',
        permesso: 'attrezzature-segnalazioni:view',
      },
    ],
  },
  {
    etichetta: 'Rapportini',
    icona: 'assignment',
    figli: [
      {
        etichetta: 'Rapportino del giorno',
        rotta: '/rapportini/giorno',
        permesso: 'rapportini-giorno:view',
        mobile: { posizione: 2, etichetta: 'Rapportino', icona: 'assignment' },
      },
      voce('Lista da fare', '/rapportini/lista', 'rapportini-lista'),
      {
        etichetta: 'Archivio rapportini',
        rotta: '/rapportini/archivio',
        permesso: 'rapportini-archivio:view',
      },
    ],
  },
  {
    etichetta: 'Materiali',
    icona: 'inventory_2',
    figli: [
      {
        etichetta: 'Elenco materiali',
        rotta: '/materiali/elenco',
        permesso: 'materiali-elenco:view',
      },
      { etichetta: 'DDT', rotta: '/materiali/ddt', permesso: 'materiali-ddt:view' },
      {
        etichetta: 'Carica DDT',
        rotta: '/materiali/carica-ddt',
        permesso: 'materiali-carica-ddt:view',
      },
      { etichetta: 'Materiale usato', rotta: '/materiali/usato', permesso: 'materiali-usato:view' },
    ],
  },
  {
    etichetta: 'Fornitori',
    icona: 'local_shipping',
    figli: [
      {
        etichetta: 'Indagine di mercato',
        rotta: '/fornitori/indagine',
        permesso: 'fornitori-indagine:view',
      },
      {
        etichetta: 'Richieste di offerta',
        rotta: '/fornitori/offerte',
        permesso: 'fornitori-offerte:view',
      },
      voce('Fatture manutenzioni', '/fornitori/fatture', 'fornitori-fatture'),
    ],
  },
  {
    etichetta: 'Contabilità',
    icona: 'account_balance',
    figli: [
      voce('Costi industriali', '/contabilita/costi', 'contabilita-costi'),
      voce('Contabilità attiva', '/contabilita/attiva', 'contabilita-attiva'),
      voce('Contabilità passiva', '/contabilita/passiva', 'contabilita-passiva'),
      voce('Situazione cantiere', '/contabilita/situazione', 'contabilita-situazione'),
    ],
  },
  {
    etichetta: 'Gantt e WBS',
    icona: 'timeline',
    figli: [
      { etichetta: 'Gantt', rotta: '/gantt', permesso: 'gantt-diagramma:view' },
      { etichetta: 'Confronto', rotta: '/gantt/confronto', permesso: 'gantt-confronto:view' },
      { etichetta: 'WBS', rotta: '/gantt/wbs', permesso: 'gantt-wbs:view' },
    ],
  },
  {
    etichetta: 'Archivio',
    icona: 'folder',
    figli: [
      {
        etichetta: 'Foto di cantiere',
        rotta: '/archivio/foto',
        permesso: 'attachments:read',
        segnaposto: true,
      },
      voce('Contrattualistica', '/archivio/contratti', 'archivio-contratti'),
      voce('Stazione appaltante', '/archivio/stazione-appaltante', 'archivio-stazione-appaltante'),
    ],
  },
  {
    // Già presenti prima del menu a gruppi: restano con gli stessi permessi.
    etichetta: 'Comunicazione',
    icona: 'campaign',
    figli: [
      { etichetta: 'Notifiche', rotta: '/notifiche', prefisso: true },
      {
        etichetta: 'Comunicazioni',
        rotta: '/comunicazioni',
        permesso: 'notifications:send',
        prefisso: true,
      },
      {
        etichetta: 'Assistente',
        rotta: '/assistente',
        permesso: 'assistant:use',
        funzionalita: 'aiAssistant',
      },
    ],
  },
];

/** Permessi delle voci con pagina, nell'ordine del menu: serve a ordinare l'editor dei ruoli come il menu. */
export function permessiInOrdineDiMenu(voci: readonly VoceMenu[] = MENU): string[] {
  return voci.flatMap((v) => [
    ...(v.permesso && !v.figli ? [v.permesso] : []),
    ...(v.ancheCon ?? []).map((a) => `${a.chiave}:view`),
    ...permessiInOrdineDiMenu(v.figli ?? []),
  ]);
}

/** Etichette dei permessi `:view` e `:edit` delle voci con pagina, per il profilo e la console. */
export function etichettePermessiDelMenu(voci: readonly VoceMenu[] = MENU): Record<string, string> {
  const etichette: Record<string, string> = {};
  const visita = (v: VoceMenu): void => {
    v.figli?.forEach(visita);
    if (v.rotta && v.permesso?.endsWith(':view')) {
      etichette[v.permesso] = `${v.etichetta}: consultare`;
      etichette[v.permesso.replace(/:view$/, ':edit')] = `${v.etichetta}: modificare`;
    }
    for (const a of v.ancheCon ?? []) {
      etichette[`${a.chiave}:view`] = `${a.etichetta}: consultare`;
      etichette[`${a.chiave}:edit`] = `${a.etichetta}: modificare`;
    }
  };
  voci.forEach(visita);
  return etichette;
}
