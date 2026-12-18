import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { API_URL } from '../../core/api/api-url';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { SincronizzazioneService } from '../../core/sincronizzazione/sincronizzazione.service';
import { OreDaVerificareService } from './ore-da-verificare.service';

describe('pallino delle ore da verificare', () => {
  function crea(permessi: string[]) {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_URL, useValue: '/api' },
        {
          provide: ProfiloService,
          useValue: {
            load: async () => undefined,
            hasPermission: (p: string) => permessi.includes(p),
          },
        },
        { provide: SincronizzazioneService, useValue: { flush: async () => 0 } },
      ],
    });
    return {
      service: TestBed.inject(OreDaVerificareService),
      http: TestBed.inject(HttpTestingController),
    };
  }

  it('chi gestisce il subappalto legge il numero dal server', async () => {
    const { service, http } = crea(['maestranze-subappalto:view']);
    const fatto = service.aggiorna();
    http
      .expectOne('/api/work-hours/to-verify/count')
      .flush({ count: 3, firstDate: '2026-12-15', firstSiteId: 's1' });
    await fatto;
    expect(service.conteggio()).toBe(3);
    expect(service.prima()).toEqual({ giorno: '2026-12-15', cantiere: 's1' });
  });

  it('senza permesso resta a zero e non chiama il server', async () => {
    const { service, http } = crea([]);
    await service.aggiorna();
    http.expectNone('/api/work-hours/to-verify/count');
    expect(service.conteggio()).toBe(0);
  });
});
