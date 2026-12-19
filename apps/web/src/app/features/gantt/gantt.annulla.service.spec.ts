import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { API_URL } from '../../core/api/api-url';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { SincronizzazioneService } from '../../core/sincronizzazione/sincronizzazione.service';
import { LOCAL_DB, OutboxEntry } from '../../db/db-locale';
import { RITARDO_INVIO_ANNULLABILE } from '../../shared/avvisi';
import { BaselineService } from './baseline.service';
import { GanttService } from './gantt.service';

describe('Gantt: «Annulla» su baseline, attività e collegamento (voce 4.2b-2a)', () => {
  const voce = { id: 'v1' } as OutboxEntry;
  let tabelle: Record<string, Map<string, Record<string, unknown>>>;
  let ritirabile: boolean;
  let sync: { enqueue: ReturnType<typeof vi.fn>; ritira: ReturnType<typeof vi.fn> };

  const tabella = (nome: string) => ({
    get: async (id: string) => tabelle[nome].get(id),
    delete: async (id: string) => void tabelle[nome].delete(id),
    put: async (r: Record<string, unknown>) => void tabelle[nome].set(r['id'] as string, r),
    update: async (id: string, m: Record<string, unknown>) =>
      void tabelle[nome].set(id, { ...tabelle[nome].get(id), ...m }),
  });

  beforeEach(() => {
    tabelle = {
      site_tasks: new Map([['a1', { id: 'a1', name: 'Scavo', links: [{ id: 'p' }] }]]),
      site_baselines: new Map([['b1', { id: 'b1', name: 'Base' }]]),
    };
    ritirabile = true;
    sync = { enqueue: vi.fn(async () => voce), ritira: vi.fn(async () => ritirabile) };
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        { provide: API_URL, useValue: '/api' },
        {
          provide: LOCAL_DB,
          useValue: {
            site_tasks: tabella('site_tasks'),
            site_baselines: tabella('site_baselines'),
          },
        },
        { provide: SincronizzazioneService, useValue: sync },
        { provide: ProfiloService, useValue: {} },
      ],
    });
  });

  it("l'attività tolta si rimette con l'annullamento, non se la cancellazione è partita", async () => {
    const service = TestBed.inject(GanttService);
    const rimozione = await service.remove({ id: 'a1' } as never);

    expect(tabelle['site_tasks'].has('a1')).toBe(false);
    expect(sync.enqueue).toHaveBeenCalledWith(
      'site-tasks',
      'delete',
      { id: 'a1' },
      { ritardoMs: RITARDO_INVIO_ANNULLABILE },
    );
    expect(await service.annullaRimozioni([rimozione])).toBe(true);
    expect(tabelle['site_tasks'].get('a1')).toEqual({
      id: 'a1',
      name: 'Scavo',
      links: [{ id: 'p' }],
    });

    const seconda = await service.remove({ id: 'a1' } as never);
    ritirabile = false;
    expect(await service.annullaRimozioni([seconda])).toBe(false);
    expect(tabelle['site_tasks'].has('a1')).toBe(false);
  });

  it('la baseline tolta si rimette con l’annullamento', async () => {
    const service = TestBed.inject(BaselineService);
    const rimozione = await service.remove({ id: 'b1' } as never);

    expect(tabelle['site_baselines'].has('b1')).toBe(false);
    expect(await service.annullaRimozione(rimozione)).toBe(true);
    expect(tabelle['site_baselines'].get('b1')).toEqual({ id: 'b1', name: 'Base' });
  });

  it('il collegamento tolto è un salvataggio ritardato: annullandolo tornano i dati di prima', async () => {
    const service = TestBed.inject(GanttService);
    const prima = { id: 'a1', siteId: 's', version: 3, name: 'Scavo', links: [{ id: 'p' }] };
    const voceSalvataggio = await service.saveAnnullabile(
      prima as never,
      {
        name: 'Scavo',
        links: [],
      } as never,
    );

    expect(tabelle['site_tasks'].get('a1')?.['links']).toEqual([]);
    expect(sync.enqueue).toHaveBeenCalledWith(
      'site-tasks',
      'update',
      { id: 'a1', siteId: 's', name: 'Scavo', links: [] },
      { baseVersion: 3, ritardoMs: RITARDO_INVIO_ANNULLABILE },
    );
    expect(await service.annullaSalvataggio(voceSalvataggio, prima as never)).toBe(true);
    expect(tabelle['site_tasks'].get('a1')?.['links']).toEqual([{ id: 'p' }]);
  });
});
