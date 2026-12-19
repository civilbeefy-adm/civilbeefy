import { Component, signal, viewChild } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { CellaElenco, ColonnaElenco, ElencoComponent, FiltroElenco } from './elenco.component';

interface Mezzo {
  id: string;
  nome: string;
  costo: number;
  guasto: boolean;
}

const MEZZI: Mezzo[] = [
  { id: 'a', nome: 'Gru', costo: 90, guasto: false },
  { id: 'b', nome: 'Autocarro', costo: 40, guasto: true },
  { id: 'c', nome: 'Escavatore', costo: 60, guasto: false },
];

@Component({
  imports: [ElencoComponent, CellaElenco],
  template: `
    <app-elenco
      [righe]="righe"
      [colonne]="colonne"
      [filtri]="filtri"
      [cerca]="cerca"
      [nomi]="['mezzo', 'mezzi']"
      [etichettaRiga]="nome"
      [attiva]="attiva()"
      selezionabile
      (apri)="aperte.push($event)"
    >
      <button azioniGruppo>Esporta</button>
      <ng-template appCella="nome" [appCellaRighe]="righe" let-m>{{ m.nome }}</ng-template>
      <ng-template appCella="costo" [appCellaRighe]="righe" let-m>{{ m.costo }}</ng-template>
    </app-elenco>
  `,
})
class Host {
  readonly elenco = viewChild.required<ElencoComponent<Mezzo>>(ElencoComponent);
  readonly righe = MEZZI;
  readonly colonne: ColonnaElenco<Mezzo>[] = [
    { chiave: 'nome', etichetta: 'Mezzo', ordina: (m) => m.nome },
    { chiave: 'costo', etichetta: 'Costo', numerica: true, ordina: (m) => m.costo },
  ];
  readonly filtri: FiltroElenco<Mezzo>[] = [
    { chiave: '', etichetta: 'Tutti', prova: () => true },
    { chiave: 'guasti', etichetta: 'Guasti', prova: (m) => m.guasto },
  ];
  readonly cerca = (m: Mezzo, q: string) => m.nome.toLowerCase().includes(q.toLowerCase());
  readonly nome = (m: Mezzo) => m.nome;
  readonly attiva = signal<string | null>(null);
  readonly aperte: { riga: Mezzo; focus: boolean }[] = [];
}

describe('ElencoComponent (voce 4.6a)', () => {
  let fixture: ComponentFixture<Host>;
  let host: Host;
  const righe = () =>
    Array.from(fixture.nativeElement.querySelectorAll('tr.mat-mdc-row')) as HTMLElement[];
  const premi = (el: HTMLElement, key: string) => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    fixture.detectChanges();
  };

  beforeEach(() => {
    fixture = TestBed.createComponent(Host);
    host = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('conta le righe di ogni filtro e filtra con chip e ricerca', () => {
    const elenco = host.elenco();
    expect(elenco.conta()).toEqual({ '': 3, guasti: 1 });
    elenco.filtro.set('guasti');
    expect(elenco.visibili().map((m) => m.id)).toEqual(['b']);
    elenco.filtro.set('');
    elenco.ricerca.set('esc');
    fixture.detectChanges();
    expect(righe().map((r) => r.dataset['id'])).toEqual(['c']);
    expect(elenco.testoConteggio()).toBe('1 mezzo su 3');
  });

  it('ordina per la colonna scelta, testo o numero, nei due versi', () => {
    const elenco = host.elenco();
    elenco.ordine.set({ active: 'nome', direction: 'asc' });
    expect(elenco.visibili().map((m) => m.nome)).toEqual(['Autocarro', 'Escavatore', 'Gru']);
    elenco.ordine.set({ active: 'costo', direction: 'desc' });
    expect(elenco.visibili().map((m) => m.costo)).toEqual([90, 60, 40]);
  });

  it('una sola riga è raggiungibile con Tab; le frecce spostano il focus, Invio apre con il focus', () => {
    expect(righe().map((r) => r.getAttribute('tabindex'))).toEqual(['0', '-1', '-1']);
    premi(righe()[0], 'ArrowDown');
    expect(document.activeElement?.getAttribute('data-id')).toBe('b');
    expect(righe().map((r) => r.getAttribute('tabindex'))).toEqual(['-1', '0', '-1']);
    // Senza dettaglio aperto le frecce non aprono nulla.
    expect(host.aperte).toEqual([]);
    premi(righe()[1], 'Enter');
    expect(host.aperte).toEqual([{ riga: MEZZI[1], focus: true }]);
  });

  it('con il dettaglio aperto il pannello segue la riga', () => {
    host.attiva.set('a');
    fixture.detectChanges();
    expect(righe()[0].classList).toContain('attiva');
    premi(righe()[0], 'ArrowDown');
    premi(righe()[1], 'End');
    expect(host.aperte.map((x) => [x.riga.id, x.focus])).toEqual([
      ['b', false],
      ['c', false],
    ]);
  });

  it('Spazio seleziona e mostra le azioni di gruppo; «Deseleziona» le toglie', () => {
    const elenco = host.elenco();
    expect(fixture.nativeElement.querySelector('.gruppo')).toBeNull();
    premi(righe()[0], ' ');
    premi(righe()[2], ' ');
    expect(elenco.selezionate().map((m) => m.id)).toEqual(['a', 'c']);
    const gruppo = fixture.nativeElement.querySelector('.gruppo') as HTMLElement;
    expect(gruppo.textContent).toContain('2 selezionate');
    expect(gruppo.textContent).toContain('Esporta');
    elenco.deseleziona();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.gruppo')).toBeNull();
  });

  it('«/» porta nella ricerca, ma non mentre si scrive in un campo', () => {
    const campo = fixture.nativeElement.querySelector('input[type="search"]') as HTMLInputElement;
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true }));
    expect(document.activeElement).toBe(campo);
    const altro = document.createElement('input');
    document.body.appendChild(altro);
    altro.focus();
    const evento = new KeyboardEvent('keydown', { key: '/', bubbles: true, cancelable: true });
    altro.dispatchEvent(evento);
    expect(document.activeElement).toBe(altro);
    expect(evento.defaultPrevented).toBe(false);
    altro.remove();
  });

  it("parte dal filtro dell'indirizzo se è uno dei chip, altrimenti da «tutti» (voce 4.8)", () => {
    const conFiltro = (filtro: string) => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          {
            provide: ActivatedRoute,
            useValue: { snapshot: { queryParamMap: convertToParamMap({ filtro }) } },
          },
        ],
      });
      const f = TestBed.createComponent(Host);
      f.detectChanges();
      return f.componentInstance.elenco();
    };
    const guasti = conFiltro('guasti');
    expect(guasti.filtro()).toBe('guasti');
    expect(guasti.visibili().map((m) => m.id)).toEqual(['b']);
    expect(conFiltro('inesistente').filtro()).toBe('');
  });

  it('mostra una pagina alla volta, torna alla prima con un filtro e ricorda la dimensione', () => {
    const elenco = host.elenco();
    elenco.dimensionePagina.set(2);
    fixture.detectChanges();
    expect(elenco.paginaRighe().map((m) => m.id)).toEqual(['a', 'b']);
    expect(elenco.visibili().length).toBe(3);
    expect(righe().length).toBe(2);
    expect(elenco.testoConteggio()).toBe('3 mezzi');

    elenco.cambiaPagina({ pageIndex: 1, pageSize: 2, length: 3 });
    fixture.detectChanges();
    expect(elenco.paginaRighe().map((m) => m.id)).toEqual(['c']);
    expect(righe().map((r) => r.dataset['id'])).toEqual(['c']);

    elenco.filtro.set('guasti');
    expect(elenco.indicePagina()).toBe(0);
    expect(elenco.paginaRighe().map((m) => m.id)).toEqual(['b']);

    elenco.filtro.set('');
    elenco.cambiaPagina({ pageIndex: 0, pageSize: 50, length: 3 });
    expect(elenco.dimensionePagina()).toBe(50);
    expect(localStorage.getItem('civil-beefy.elenco.pagina')).toBe('50');
    localStorage.removeItem('civil-beefy.elenco.pagina');
  });
});
