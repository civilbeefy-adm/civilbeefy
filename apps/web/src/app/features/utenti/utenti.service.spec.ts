import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { API_URL } from '../../core/api/api-url';
import { UtentiService } from './utenti.service';

describe('UtentiService', () => {
  let http: HttpTestingController;
  let service: UtentiService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_URL, useValue: '/api' },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    service = TestBed.inject(UtentiService);
  });

  afterEach(() => http.verify());

  it("non manda mai l'azienda: le richieste vanno a /api/users", async () => {
    const pending = service.invite({
      email: 'm@example.com',
      firstName: 'Mario',
      lastName: 'Rossi',
      roles: ['operator'],
    });
    const req = http.expectOne('/api/users');
    expect(req.request.method).toBe('POST');
    expect(Object.keys(req.request.body as object)).not.toContain('tenantId');
    req.flush({ user: { id: 'u1' }, invitoInviato: true, errore: null });
    expect((await pending).user.id).toBe('u1');
  });

  it('disattiva con PUT e reinvia con POST sull’utente', async () => {
    const off = service.update('u1', { enabled: false });
    const put = http.expectOne('/api/users/u1');
    expect(put.request.method).toBe('PUT');
    expect(put.request.body).toEqual({ enabled: false });
    put.flush({ id: 'u1', enabled: false });
    await off;

    const again = service.reinvite('u1');
    const post = http.expectOne('/api/users/u1/invite');
    expect(post.request.method).toBe('POST');
    post.flush(null);
    await again;
  });

  it("riporta il dettaglio dell'errore dell'API (es. limite di utenti)", async () => {
    const pending = service.invite({
      email: 'x@e.it',
      firstName: 'x',
      lastName: 'x',
      roles: ['viewer'],
    });
    http
      .expectOne('/api/users')
      .flush(
        { detail: 'Raggiunto il numero massimo di utenti del piano (10)' },
        { status: 409, statusText: 'Conflict' },
      );
    await expect(pending).rejects.toThrow('Raggiunto il numero massimo');
  });

  it('legge i ruoli dell’azienda dal database (codice, etichetta, origine)', async () => {
    const pending = service.roles();
    const req = http.expectOne('/api/users/roles');
    expect(req.request.method).toBe('GET');
    req.flush([{ code: 'admin', label: 'Amministratore', kind: 'system' }]);
    expect((await pending)[0].label).toBe('Amministratore');
  });

  it('mostra il messaggio dell’API quando un invito è rifiutato (nessuna escalation)', async () => {
    const pending = service.invite({
      email: 'x@e.it',
      firstName: 'x',
      lastName: 'x',
      roles: ['admin'],
    });
    http
      .expectOne('/api/users')
      .flush(
        { detail: 'Non puoi concedere permessi che non hai: users:manage' },
        { status: 403, statusText: 'Forbidden' },
      );
    await expect(pending).rejects.toThrow('Non puoi concedere permessi che non hai');
  });
});
