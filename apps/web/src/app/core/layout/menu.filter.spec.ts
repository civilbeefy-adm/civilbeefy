import { MENU, VoceMenu, permessiInOrdineDiMenu } from './menu.config';
import {
  contieneRotta,
  filtraMenu,
  normalizzaRicerca,
  righeGruppo,
  vociMobili,
  vociNavigabili,
} from './menu.filter';
import { rotteSegnaposto } from './menu.rotte';

const CANTIERE = [
  'cantieri-elenco:view',
  'cantieri-dati:view',
  'cantieri-nomine:view',
  'cantieri-contatti:view',
  'attrezzature-ore:view',
  'attrezzature-gasolio:view',
  'rapportini-giorno:view',
  'fornitori-offerte:view',
  'gantt-diagramma:view',
  'gantt-confronto:view',
  'gantt-wbs:view',
];
const DIREZIONE = [
  'home-oggi:view',
  'home-numeri:view',
  'home-costi:view',
  'contabilita-costi:view',
  'contabilita-attiva:view',
  'contabilita-passiva:view',
  'fornitori-fatture:view',
];
const nomi = (voci: VoceMenu[]): string[] => voci.map((v) => v.etichetta);
const vis = (permessi: string[], funzionalita: string[] = []) => ({
  permessi: new Set(permessi),
  funzionalita: new Set(funzionalita),
});
const figli = (voci: VoceMenu[], gruppo: string): string[] =>
  nomi(voci.find((v) => v.etichetta === gruppo)?.figli ?? []);

describe('filtraMenu', () => {
  it('senza permessi lascia solo le voci aperte a tutti e nasconde i gruppi rimasti vuoti', () => {
    const menu = filtraMenu(MENU, vis([]));
    expect(nomi(menu)).not.toContain('Dashboard');
    expect(nomi(menu)).not.toContain('Cantieri');
    expect(nomi(menu)).not.toContain('Contabilità');
    expect(nomi(menu)).not.toContain('Utenti');
    expect(nomi(menu)).not.toContain('Maestranze');
  });

  it('operaio e caposquadra vedono le loro voci e non quelle del capocantiere', () => {
    const menu = filtraMenu(
      MENU,
      vis([
        'maestranze-ore:view',
        'maestranze-ferie:view',
        'materiali-carica-ddt:view',
        'materiali-usato:view',
        'attrezzature-ore:view',
        'attrezzature-gasolio:view',
        'assistant:use',
      ]),
    );
    expect(figli(menu, 'Maestranze')).toEqual(['Gestione squadre', 'Ferie e malattia']);
    expect(figli(menu, 'Materiali')).toEqual(['Carica DDT', 'Materiale usato']);
    expect(figli(menu, 'Attrezzature')).toEqual(['Ore attrezzature', 'Registro gasolio']);
    expect(figli(menu, 'Archivio')).toEqual([]);
  });

  it('il caposquadra entra in «Gestione squadre» una volta sola', () => {
    const menu = filtraMenu(
      MENU,
      vis(['maestranze-ore:view', 'maestranze-ferie:view', 'maestranze-squadra:view']),
    );
    expect(figli(menu, 'Maestranze')).toEqual(['Gestione squadre', 'Ferie e malattia']);
  });

  it('le voci di consultazione del cantiere aprono Cantieri, Gantt e le altre voci di consultazione', () => {
    const menu = filtraMenu(MENU, vis(CANTIERE));
    expect(nomi(menu)).toEqual([
      'Cantieri',
      'Attrezzature',
      'Rapportini',
      'Fornitori',
      'Gantt e WBS',
      'Comunicazione',
    ]);
    expect(figli(menu, 'Fornitori')).toEqual(['Richieste di offerta']);
  });

  it('«Permessi per ruolo» richiede roles:manage, non users:manage', () => {
    expect(figli(filtraMenu(MENU, vis(['users:manage'])), 'Utenti')).toEqual(['Utenti']);
    expect(figli(filtraMenu(MENU, vis(['users:manage', 'roles:manage'])), 'Utenti')).toEqual([
      'Utenti',
      'Permessi per ruolo',
    ]);
  });

  it('il capocantiere vede le voci di coordinamento', () => {
    const menu = filtraMenu(
      MENU,
      vis([
        'maestranze-personale:view',
        'maestranze-subappalto:view',
        'maestranze-elenco:view',
        'maestranze-richieste:view',
        'attachments:read',
        'archivio-contratti:view',
        'archivio-stazione-appaltante:view',
      ]),
    );
    expect(figli(menu, 'Maestranze')).toEqual([
      'Gestione squadre',
      'Subappalto e cottimo',
      'Elenco personale',
      'Costo della settimana',
      'Richieste',
    ]);
    expect(figli(menu, 'Archivio')).toEqual([
      'Foto di cantiere',
      'Contrattualistica',
      'Stazione appaltante',
    ]);
  });

  it('la direzione vede numeri, costi, contabilità e fatture', () => {
    const menu = filtraMenu(MENU, vis(DIREZIONE));
    expect(nomi(menu)).toContain('Dashboard');
    expect(figli(menu, 'Contabilità')).toHaveLength(3);
    expect(figli(menu, 'Fornitori')).toEqual(['Fatture manutenzioni']);
  });

  it('il permesso di un gruppo vale per tutti i figli', () => {
    const gruppo: VoceMenu = {
      etichetta: 'G',
      permesso: 'p',
      figli: [{ etichetta: 'F', rotta: '/f' }],
    };
    expect(filtraMenu([gruppo], vis([]))).toEqual([]);
    expect(nomi(filtraMenu([gruppo], vis(['p'])))).toEqual(['G']);
  });

  it("nasconde l'assistente se il piano non include la funzionalità, anche con il permesso", () => {
    const senzaPiano = filtraMenu(MENU, vis(['assistant:use']));
    expect(figli(senzaPiano, 'Comunicazione')).toEqual(['Notifiche']);
    const conPiano = filtraMenu(MENU, vis(['assistant:use'], ['aiAssistant']));
    expect(figli(conPiano, 'Comunicazione')).toEqual(['Notifiche', 'Assistente']);
  });

  it('un gruppo i cui figli sono tutti esclusi dal piano sparisce', () => {
    const g: VoceMenu = {
      etichetta: 'G',
      figli: [{ etichetta: 'F', rotta: '/f', funzionalita: 'x' }],
    };
    expect(filtraMenu([g], vis([]))).toEqual([]);
  });

  it("l'amministratore (tutti i permessi) vede ogni gruppo", () => {
    const tutti = [
      ...permessiInOrdineDiMenu(),
      'roles:manage',
      'users:manage',
      'attachments:read',
      'notifications:send',
      'assistant:use',
    ];
    expect(nomi(filtraMenu(MENU, vis(tutti, ['aiAssistant'])))).toEqual(nomi(MENU));
  });

  it('il gruppo Cantieri ha la sola voce «Elenco cantieri»: la scheda si apre da lì', () => {
    const cantieri = filtraMenu(MENU, vis(CANTIERE)).find((v) => v.etichetta === 'Cantieri')!;
    expect(
      righeGruppo(cantieri).map((r) => (r.tipo === 'titolo' ? r.etichetta : r.voce.etichetta)),
    ).toEqual(['Elenco cantieri']);
  });
});

describe('contieneRotta', () => {
  it('riconosce la pagina corrente, ignorando query e frammento', () => {
    const utenti = MENU.find((v) => v.etichetta === 'Utenti')!;
    expect(contieneRotta(utenti, '/utenti?x=1')).toBe(true);
    expect(contieneRotta(utenti, '/cantieri')).toBe(false);
    const notifiche = MENU.at(-1)!.figli![0];
    expect(contieneRotta(notifiche, '/notifiche/abc')).toBe(true);
  });
});

describe('rotte segnaposto', () => {
  it('hanno un indirizzo unico e le guardie dei permessi', () => {
    const rotte = rotteSegnaposto();
    const percorsi = rotte.map((r) => r.path);
    expect(new Set(percorsi).size).toBe(percorsi.length);
    expect(percorsi).toContain('contabilita/costi');
    expect(percorsi).not.toContain('utenti');
    expect(rotte.find((r) => r.path === 'contabilita/costi')?.canActivate).toHaveLength(1);
    expect(percorsi).not.toContain('cantieri');
  });
});

describe('voci segnaposto', () => {
  const voci: VoceMenu[] = [
    { etichetta: 'Pronto', rotta: '/pronto' },
    {
      etichetta: 'Gruppo',
      icona: 'folder',
      figli: [
        { etichetta: 'Presto', rotta: '/presto', segnaposto: true },
        { etichetta: 'Esiste', rotta: '/esiste' },
      ],
    },
    {
      etichetta: 'Solo in arrivo',
      icona: 'schedule',
      figli: [{ etichetta: 'Dopo', rotta: '/dopo', segnaposto: true }],
    },
  ];

  it('le mostra per impostazione predefinita', () => {
    expect(nomi(filtraMenu(voci, vis([])))).toEqual(['Pronto', 'Gruppo', 'Solo in arrivo']);
  });

  it('con nascondiSegnaposto toglie le voci e i gruppi che restano vuoti', () => {
    const visibile = filtraMenu(voci, { ...vis([]), nascondiSegnaposto: true });
    expect(nomi(visibile)).toEqual(['Pronto', 'Gruppo']);
    expect(nomi(visibile[1].figli ?? [])).toEqual(['Esiste']);
  });
});

describe('ricerca nel menu', () => {
  it('elenca le voci con rotta e il percorso dei gruppi', () => {
    const voci: VoceMenu[] = [
      { etichetta: 'Home', rotta: '/' },
      {
        etichetta: 'Cantieri',
        icona: 'x',
        figli: [{ etichetta: 'Elenco', rotta: '/cantieri' }, { etichetta: 'Senza rotta' }],
      },
    ];
    expect(vociNavigabili(voci).map((r) => [r.voce.etichetta, r.percorso.join('>')])).toEqual([
      ['Home', ''],
      ['Elenco', 'Cantieri'],
    ]);
  });

  it('normalizza accenti e maiuscole', () => {
    expect(normalizzaRicerca('  Contabilità ')).toBe('contabilita');
  });
});

describe('barra in basso del telefono', () => {
  const etichette = (permessi: string[]) =>
    vociMobili(filtraMenu(MENU, vis(permessi))).map((v) => v.mobile!.etichetta);

  it('con tutti i permessi mostra Oggi, Rapportino, Ore e Mezzi in questo ordine', () => {
    expect(
      etichette([
        'home-oggi:view',
        'rapportini-giorno:view',
        'maestranze-squadra:view',
        'attrezzature-ore:view',
      ]),
    ).toEqual(['Oggi', 'Rapportino', 'Ore', 'Mezzi']);
  });

  it('filtra le voci per permesso come il menu', () => {
    // Caposquadra: ore della squadra e ore dei mezzi, niente dashboard né rapportino del giorno.
    expect(etichette(['maestranze-squadra:view', 'attrezzature-ore:view'])).toEqual([
      'Ore',
      'Mezzi',
    ]);
    expect(etichette([])).toEqual([]);
  });
});
