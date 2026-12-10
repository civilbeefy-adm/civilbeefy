import { TestBed } from '@angular/core/testing';
import { GerarchiaRuoli } from './gerarchia-ruoli.component';
import { CATALOGO, ruolo } from './fixture-catalogo';

describe('GerarchiaRuoli', () => {
  const ruoli = [
    ruolo({ code: 'proprieta', label: 'Proprietà', kind: 'standard', hierarchyLevel: 0 }),
    ruolo({ code: 'manager', label: 'Manager', kind: 'standard', hierarchyLevel: 1 }),
    ruolo({ code: 'operaio', label: 'Operaio', kind: 'standard', hierarchyLevel: 2 }),
    ruolo({ code: 'sub', label: 'Subappaltatore', kind: 'standard', hierarchyLevel: 2 }),
    ruolo({ code: 'admin', label: 'Amministratore di Sistema', kind: 'system', hierarchyLevel: null }),
  ];

  function crea(selezionato: string | null = 'manager') {
    const fixture = TestBed.createComponent(GerarchiaRuoli);
    fixture.componentRef.setInput('ruoli', ruoli);
    fixture.componentRef.setInput('permessi', CATALOGO);
    fixture.componentRef.setInput('selezionato', selezionato);
    fixture.detectChanges();
    return fixture;
  }
  const el = (f: ReturnType<typeof crea>) => f.nativeElement as HTMLElement;
  const clic = (f: ReturnType<typeof crea>, testid: string) =>
    (el(f).querySelector(`[data-testid="${testid}"]`) as HTMLButtonElement).click();

  it('disegna un livello per riga e i ruoli pari livello insieme', () => {
    const f = crea();
    expect(el(f).querySelectorAll('.livello')).toHaveLength(3);
    expect(el(f).querySelectorAll('.livello')[2].querySelectorAll('.nodo')).toHaveLength(2);
    expect(el(f).querySelector('[data-testid="hierarchy-dirty"]')).toBeNull();
  });

  it('descrive da chi dipende il ruolo scelto e chi coordina', () => {
    const f = crea();
    const testo = el(f).querySelector('[data-testid="hierarchy-detail"]')!.textContent!;
    expect(testo).toContain('Risponde a Proprietà');
    expect(testo).toContain('Coordina Operaio, Subappaltatore');
  });

  it('alza un ruolo, mostra la barra di salvataggio e salva i livelli', () => {
    const f = crea('manager');
    const salvati: string[][][] = [];
    f.componentInstance.salva.subscribe((l) => salvati.push(l));
    clic(f, 'move-up');
    f.detectChanges();
    expect(f.componentInstance.livelli()).toEqual([
      ['proprieta', 'manager'],
      ['operaio', 'sub'],
    ]);
    clic(f, 'hierarchy-save');
    expect(salvati).toEqual([
      [
        ['proprieta', 'manager'],
        ['operaio', 'sub'],
      ],
    ]);
  });

  it('annulla le modifiche', () => {
    const f = crea('operaio');
    clic(f, 'move-split');
    f.detectChanges();
    expect(f.componentInstance.livelli()).toHaveLength(4);
    clic(f, 'hierarchy-cancel');
    f.detectChanges();
    expect(f.componentInstance.livelli()).toHaveLength(3);
  });

  it('segnala la scelta di un ruolo', () => {
    const f = crea();
    const scelti: string[] = [];
    f.componentInstance.selezione.subscribe((c) => scelti.push(c));
    clic(f, 'node-operaio');
    expect(scelti).toEqual(['operaio']);
  });

  it('il ruolo di sistema sta fuori dai livelli, in una scheda a parte', () => {
    const f = crea();
    expect(el(f).querySelectorAll('.livello')).toHaveLength(3);
    expect(el(f).querySelector('[data-testid="node-admin"]')).toBeNull();
    expect(el(f).querySelector('[data-testid="node-system"]')!.textContent).toContain('fuori dalla gerarchia');
    expect(f.componentInstance.livelli().flat()).not.toContain('admin');
  });

  it('scegliendo il ruolo di sistema non offre spostamenti', () => {
    const f = crea('admin');
    expect(el(f).querySelector('[data-testid="move-up"]')).toBeNull();
    expect(el(f).querySelector('[data-testid="hierarchy-detail"]')!.textContent).toContain('non si sposta');
  });

  it('cambia vista tra organigramma, confronto permessi e corsie', async () => {
    const f = crea();
    expect(el(f).querySelector('.schema')).not.toBeNull();
    f.componentInstance.vista.set('confronto');
    f.detectChanges();
    expect(el(f).querySelector('.schema')).toBeNull();
    expect(el(f).querySelectorAll('app-matrice-ruoli tbody tr')).toHaveLength(4);
    f.componentInstance.vista.set('corsie');
    f.detectChanges();
    expect(el(f).querySelectorAll('.corsia')).toHaveLength(3);
    expect(el(f).querySelector('[data-testid="lane-operaio"]')).not.toBeNull();
  });

  it('le corsie permettono di scegliere un ruolo', () => {
    const f = crea();
    f.componentInstance.vista.set('corsie');
    f.detectChanges();
    const scelti: string[] = [];
    f.componentInstance.selezione.subscribe((c) => scelti.push(c));
    clic(f, 'lane-manager');
    expect(scelti).toEqual(['manager']);
  });
});
