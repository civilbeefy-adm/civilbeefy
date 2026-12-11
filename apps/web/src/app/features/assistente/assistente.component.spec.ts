import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { API_URL } from '../../core/api/api-url';
import { AssistenteComponent, messaggioErrore } from './assistente.component';

describe('AssistenteComponent', () => {
  const API = 'http://test.local/api';

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_URL, useValue: API },
      ],
    });
  });

  it('invia la conversazione al backend e mostra la risposta', async () => {
    const http = TestBed.inject(HttpTestingController);
    const component = TestBed.createComponent(AssistenteComponent).componentInstance;

    component.draft = '  Quanti utenti ho?  ';
    const invio = component.send();

    const req = http.expectOne(`${API}/ai/chat`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      messages: [{ role: 'USER', content: 'Quanti utenti ho?' }],
    });
    req.flush({ content: 'Hai 3 utenti.', model: 'gemini-2.5-flash' });
    await invio;

    expect(component.messages()).toEqual([
      { role: 'user', content: 'Quanti utenti ho?' },
      { role: 'assistant', content: 'Hai 3 utenti.' },
    ]);
    expect(component.draft).toBe('');
    expect(component.inviando()).toBe(false);
  });

  it("mostra un messaggio chiaro se il piano non include l'assistente", async () => {
    const http = TestBed.inject(HttpTestingController);
    const component = TestBed.createComponent(AssistenteComponent).componentInstance;

    component.draft = 'Ciao';
    const invio = component.send();
    http.expectOne(`${API}/ai/chat`).flush(null, { status: 403, statusText: 'Forbidden' });
    await invio;

    expect(component.messages()[1].content).toBe(
      "L'assistente non è incluso nel tuo piano o nel tuo ruolo.",
    );
  });

  it('ignora i messaggi vuoti senza chiamare il backend', async () => {
    const http = TestBed.inject(HttpTestingController);
    const component = TestBed.createComponent(AssistenteComponent).componentInstance;

    component.draft = '   ';
    await component.send();

    http.expectNone(`${API}/ai/chat`);
    expect(component.messages()).toEqual([]);
  });

  it('traduce gli errori HTTP in messaggi comprensibili', () => {
    expect(messaggioErrore(new HttpErrorResponse({ status: 429 }))).toContain('esaurito');
    expect(messaggioErrore(new HttpErrorResponse({ status: 503 }))).toContain('non è configurato');
    expect(messaggioErrore(new HttpErrorResponse({ status: 0 }))).toContain('connessione');
    expect(messaggioErrore(new Error('altro'))).toContain('Riprova');
  });
});
