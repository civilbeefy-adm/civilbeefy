import { MENU, VoceMenu } from './menu.config';
import { contieneRotta, filtraMenu, righeGruppo } from './menu.filter';
import { rotteSegnaposto } from './menu.rotte';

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
    expect(nomi(menu)).not.toContain('Home');
    expect(nomi(menu)).not.toContain('Cantieri');
    expect(nomi(menu)).not.toContain('Contabilità');
    expect(nomi(menu)).not.toContain('Utenti');
    expect(nomi(menu)).not.toContain('Maestranze');
  });

  it('operaio e caposquadra (site:work) vedono le loro voci e non quelle del capocantiere', () => {
    const menu = filtraMenu(MENU, vis(['site:work', 'site:view', 'assistant:use']));
    expect(figli(menu, 'Maestranze')).toEqual(['Le mie ore', 'Ferie e malattia']);
    expect(figli(menu, 'Materiali')).toEqual(['Carica DDT', 'Materiale usato']);
    expect(figli(menu, 'Attrezzature')).toEqual(['Ore attrezzature', 'Registro gasolio']);
    expect(figli(menu, 'Archivio')).toEqual([]);
  });

  it('il caposquadra (site:team) vede «La mia squadra»', () => {
    const menu = filtraMenu(MENU, vis(['site:work', 'site:team']));
    expect(figli(menu, 'Maestranze')).toEqual(['Le mie ore', 'Ferie e malattia', 'La mia squadra']);
  });

  it('i dati di cantiere (site:view) aprono Cantieri, Gantt e le voci di consultazione', () => {
    const menu = filtraMenu(MENU, vis(['site:view']));
    expect(nomi(menu)).toEqual(['Cantieri', 'Attrezzature', 'Rapportini', 'Fornitori', 'Gantt e WBS', 'Comunicazione']);
    expect(figli(menu, 'Fornitori')).toEqual(['Richieste di offerta']);
  });

  it('«Permessi per ruolo» richiede roles:manage, non users:manage', () => {
    expect(figli(filtraMenu(MENU, vis(['users:manage'])), 'Utenti')).toEqual(['Utenti']);
    expect(figli(filtraMenu(MENU, vis(['users:manage', 'roles:manage'])), 'Utenti')).toEqual(['Utenti', 'Permessi per ruolo']);
  });

  it('il capocantiere (site:coordinate) vede le voci di coordinamento', () => {
    const menu = filtraMenu(MENU, vis(['site:coordinate', 'attachments:read']));
    expect(figli(menu, 'Maestranze')).toEqual([
      'Personale della ditta',
      'Subappalto e cottimo',
      'Elenco personale',
      'Richieste',
    ]);
    expect(figli(menu, 'Archivio')).toEqual(['Foto di cantiere', 'Contrattualistica', 'Stazione appaltante']);
  });

  it('la direzione (management:view) vede numeri, costi, contabilità e fatture', () => {
    const menu = filtraMenu(MENU, vis(['management:view']));
    expect(figli(menu, 'Home')).toEqual(['Operativa di oggi', 'Numeri', 'Costi operativi']);
    expect(figli(menu, 'Contabilità')).toHaveLength(3);
    expect(figli(menu, 'Fornitori')).toEqual(['Fatture manutenzioni']);
  });

  it('il permesso di un gruppo vale per tutti i figli', () => {
    const gruppo: VoceMenu = { etichetta: 'G', permesso: 'p', figli: [{ etichetta: 'F', rotta: '/f' }] };
    expect(filtraMenu([gruppo], vis([]))).toEqual([]);
    expect(nomi(filtraMenu([gruppo], vis(['p'])))).toEqual(['G']);
  });

  it("nasconde l'assistente se il piano non include la funzionalità, anche con il permesso", () => {
    const senzaPiano = filtraMenu(MENU, vis(['assistant:use']));
    expect(figli(senzaPiano, 'Comunicazione')).toEqual(['Notifiche']);
    const conPiano = filtraMenu(MENU, vis(['assistant:use'], ['aiAssistant']));
    expect(figli(conPiano, 'Comunicazione')).toEqual(['Notifiche', 'Assistente']);
  });

  it("un gruppo i cui figli sono tutti esclusi dal piano sparisce", () => {
    const g: VoceMenu = { etichetta: 'G', figli: [{ etichetta: 'F', rotta: '/f', funzionalita: 'x' }] };
    expect(filtraMenu([g], vis([]))).toEqual([]);
  });

  it("l'amministratore (tutti i permessi) vede ogni gruppo", () => {
    const tutti = ['management:view', 'site:coordinate', 'site:work', 'site:view', 'site:team', 'roles:manage', 'users:manage', 'attachments:read',
      'notifications:send', 'assistant:use'];
    expect(nomi(filtraMenu(MENU, vis(tutti, ['aiAssistant'])))).toEqual(nomi(MENU));
  });

  it('mantiene il sottogruppo «Scheda cantiere» con le sue tre voci', () => {
    const cantieri = filtraMenu(MENU, vis(['site:view'])).find((v) => v.etichetta === 'Cantieri')!;
    expect(righeGruppo(cantieri).map((r) => (r.tipo === 'titolo' ? r.etichetta : r.voce.etichetta))).toEqual([
      'Elenco cantieri',
      'Scheda cantiere',
      'Dati e semaforo',
      'Nomine',
      'Contatti esterni',
    ]);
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
    expect(rotte.find((r) => r.path === 'cantieri')?.canActivate).toHaveLength(1);
  });
});
