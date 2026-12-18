import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { API_URL } from '../../core/api/api-url';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { SincronizzazioneService } from '../../core/sincronizzazione/sincronizzazione.service';
import { LOCAL_DB, OutboxEntry } from '../../db/db-locale';
import { RITARDO_INVIO_ANNULLABILE } from '../../shared/avvisi';
import { AttrezzatureService } from './attrezzature.service';

describe('AttrezzatureService: eliminazione di una segnalazione annullabile (voce 4.2b)', () => {
  const riga = { id: 'x1', tenantId: 't1' } as Record<string, unknown>;
  const voce = { id: 'v1' } as OutboxEntry;
  let righe: Map<string, Record<string, unknown>>;
  let ritirabile: boolean;
  let sync: { enqueue: ReturnType<typeof vi.fn>; ritira: ReturnType<typeof vi.fn> };
  let service: AttrezzatureService;

  beforeEach(() => {
    righe = new Map([['x1', riga]]);
    ritirabile = true;
    sync = { enqueue: vi.fn(async () => voce), ritira: vi.fn(async () => ritirabile) };
    const tabella = {
      get: async (id: string) => righe.get(id),
      delete: async (id: string) => void righe.delete(id),
      put: async (r: Record<string, unknown>) => void righe.set(r['id'] as string, r),
    };
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        { provide: API_URL, useValue: '/api' },
        { provide: LOCAL_DB, useValue: { equipment_reports: tabella } },
        { provide: SincronizzazioneService, useValue: sync },
        { provide: ProfiloService, useValue: {} },
      ],
    });
    service = TestBed.inject(AttrezzatureService);
  });

  it('toglie la copia locale e accoda la cancellazione con il ritardo per annullare', async () => {
    const rimozione = await service.eliminaSegnalazione({ id: 'x1' } as never);

    expect(rimozione).toEqual({ voce, riga });
    expect(righe.has('x1')).toBe(false);
    expect(sync.enqueue).toHaveBeenCalledWith(
      'equipment-reports',
      'delete',
      { id: 'x1' },
      { ritardoMs: RITARDO_INVIO_ANNULLABILE },
    );
  });

  it("l'annullamento ritira la voce e rimette la copia locale", async () => {
    const rimozione = await service.eliminaSegnalazione({ id: 'x1' } as never);

    expect(await service.annullaEliminazione(rimozione as never)).toBe(true);
    expect(sync.ritira).toHaveBeenCalledWith('v1');
    expect(righe.get('x1')).toBe(riga);
  });

  it('se la cancellazione è già partita non rimette nulla', async () => {
    const rimozione = await service.eliminaSegnalazione({ id: 'x1' } as never);
    ritirabile = false;

    expect(await service.annullaEliminazione(rimozione as never)).toBe(false);
    expect(righe.has('x1')).toBe(false);
  });
});
