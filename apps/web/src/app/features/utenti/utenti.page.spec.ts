import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SelettoreRuoli } from './utenti.page';
import { etichetteRuoli } from './utenti.logica';
import { RuoloDisponibile } from './utenti.service';

const RUOLI: RuoloDisponibile[] = [
  { code: 'admin', label: 'Amministratore', kind: 'system' },
  { code: 'operator', label: 'Operatore', kind: 'standard' },
  { code: 'visore', label: 'Visore', kind: 'custom' },
];

describe('etichette dei ruoli degli utenti', () => {
  it('mostra le etichette del database e somma più ruoli', () => {
    expect(etichetteRuoli(['operator', 'visore'], RUOLI)).toBe('Operatore + Visore');
  });

  it('un codice che l’azienda non ha più si mostra com’è; nessun ruolo è un trattino', () => {
    expect(etichetteRuoli(['sparito'], RUOLI)).toBe('sparito');
    expect(etichetteRuoli([], RUOLI)).toBe('—');
  });
});

@Component({
  imports: [SelettoreRuoli],
  template: `<app-selettore-ruoli [roles]="ruoli" [(value)]="scelti" />`,
})
class Host {
  readonly ruoli = RUOLI;
  readonly scelti = signal<string[]>(['operator', 'visore']);
}

describe('SelettoreRuoli', () => {
  it('è a scelta multipla senza la regola «un ruolo d’account e uno di sito»', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const testo = (fixture.nativeElement as HTMLElement).textContent ?? '';
    // Due ruoli «dello stesso gruppo» restano entrambi selezionati.
    expect(fixture.componentInstance.scelti()).toEqual(['operator', 'visore']);
    expect(testo).toContain('Operatore');
    expect(testo).toContain('Visore');
    expect(testo).toContain('più ruoli');
  });
});
