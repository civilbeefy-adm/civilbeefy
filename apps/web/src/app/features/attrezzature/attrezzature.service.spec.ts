import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { API_URL } from '../../core/api/api-url';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { SincronizzazioneService } from '../../core/sincronizzazione/sincronizzazione.service';
import { AttrezzaturaLocale, LOCAL_DB, OutboxEntry } from '../../db/db-locale';
import { RITARDO_INVIO_ANNULLABILE } from '../../shared/avvisi';
import { AttrezzatureService } from './attrezzature.service';

describe('AttrezzatureService: rimozione annullabile (voce 4.2)', () => {
  const riga = { id: 'a1', tenantId: 't1', name: 'Escavatore' } as unknown as AttrezzaturaLocale;
  const voce = { id: 'v1' } as OutboxEntry;
  let righe: Map<string, AttrezzaturaLocale>;
  let ritirabile: boolean;
  let sync: { enqueue: ReturnType<typeof vi.fn>; ritira: ReturnType<typeof vi.fn> };
  let service: AttrezzatureService;

  beforeEach(() => {
    righe = new Map([[riga.id, riga]]);
    ritirabile = true;
    sync = {
      enqueue: vi.fn(async () => voce),
      ritira: vi.fn(async () => ritirabile),
    };
    const equipment = {
      get: async (id: string) => righe.get(id),
      delete: async (id: string) => void righe.delete(id),
      put: async (r: AttrezzaturaLocale) => void righe.set(r.id, r),
    };
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        { provide: API_URL, useValue: '/api' },
        { provide: LOCAL_DB, useValue: { equipment } },
        { provide: SincronizzazioneService, useValue: sync },
        { provide: ProfiloService, useValue: {} },
      ],
    });
    service = TestBed.inject(AttrezzatureService);
  });

  it('toglie la copia locale e accoda la cancellazione con il ritardo per annullare', async () => {
    expect(await service.remove(riga as never)).toEqual({ voce, riga });

    expect(righe.has('a1')).toBe(false);
    expect(sync.enqueue).toHaveBeenCalledWith(
      'equipment',
      'delete',
      { id: 'a1' },
      { ritardoMs: RITARDO_INVIO_ANNULLABILE },
    );
  });

  it("l'annullamento ritira la voce e rimette la copia locale", async () => {
    const rimozione = await service.remove(riga as never);

    expect(await service.annullaRimozione(rimozione)).toBe(true);
    expect(sync.ritira).toHaveBeenCalledWith('v1');
    expect(righe.get('a1')).toBe(riga);
  });

  it('se la cancellazione è già partita non rimette nulla', async () => {
    const rimozione = await service.remove(riga as never);
    ritirabile = false;

    expect(await service.annullaRimozione(rimozione)).toBe(false);
    expect(righe.has('a1')).toBe(false);
  });
});
