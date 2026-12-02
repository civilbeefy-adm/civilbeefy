import { TestBed } from '@angular/core/testing';
import { AssistenteComponent } from './assistente.component';

describe('AssistantComponent', () => {
  it('aggiunge il messaggio dell\'utente e una risposta segnaposto', () => {
    const component = TestBed.createComponent(AssistenteComponent).componentInstance;

    component.draft = '  Quanti utenti ho?  ';
    component.send();

    expect(component.messages()).toEqual([
      { role: 'user', content: 'Quanti utenti ho?' },
      { role: 'assistant', content: "L'assistente non è ancora disponibile." },
    ]);
    expect(component.draft).toBe('');
  });

  it('ignora i messaggi vuoti', () => {
    const component = TestBed.createComponent(AssistenteComponent).componentInstance;
    component.draft = '   ';
    component.send();
    expect(component.messages()).toEqual([]);
  });
});
