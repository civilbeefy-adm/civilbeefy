import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { Cantiere, CantieriService } from '../../features/cantieri/cantieri.service';
import { LOCAL_DB } from '../../db/db-locale';
import { CantiereCorrenteService } from './cantiere-corrente.service';

function cantiere(id: string, status: Cantiere['status'] = 'running'): Cantiere {
  return { id, code: id.toUpperCase(), name: `Cantiere ${id}`, status } as Cantiere;
}

describe('CantiereCorrenteService', () => {
  const elenco = signal<Cantiere[] | null>(null);
  const meta = new Map<string, string>();
  let corrente: CantiereCorrenteService;

  beforeEach(() => {
    elenco.set(null);
    meta.clear();
    TestBed.configureTestingModule({
      providers: [
        {
          provide: CantieriService,
          useValue: { elenco, load: () => Promise.resolve(elenco() ?? []) },
        },
        {
          provide: LOCAL_DB,
          useValue: {
            meta: {
              get: (key: string) =>
                Promise.resolve(meta.has(key) ? { key, value: meta.get(key)! } : undefined),
              put: (r: { key: string; value: string }) =>
                Promise.resolve(void meta.set(r.key, r.value)),
            },
          },
        },
      ],
    });
    corrente = TestBed.inject(CantiereCorrenteService);
  });

  it('senza cantieri non ne sceglie nessuno', () => {
    elenco.set([]);
    expect(corrente.id()).toBeNull();
    expect(corrente.pronto()).toBe(true);
  });

  it('con un solo cantiere lo sceglie da sé', () => {
    elenco.set([cantiere('a')]);
    expect(corrente.id()).toBe('a');
  });

  it('con più cantieri parte dal primo aperto e permette di cambiarlo', () => {
    elenco.set([cantiere('chiuso', 'closed'), cantiere('a'), cantiere('b')]);
    expect(corrente.id()).toBe('a');
    expect(corrente.cantieri().map((c) => c.id)).toEqual(['a', 'b', 'chiuso']);
    corrente.scegli('b');
    expect(corrente.cantiere()?.name).toBe('Cantiere b');
  });

  it('se il cantiere scelto non è più visibile torna al primo', () => {
    elenco.set([cantiere('a'), cantiere('b')]);
    corrente.scegli('b');
    elenco.set([cantiere('a')]);
    expect(corrente.id()).toBe('a');
  });

  it('riprende la scelta salvata e la ricorda', async () => {
    meta.set('cantiere-corrente', 'b');
    elenco.set([cantiere('a'), cantiere('b')]);
    await corrente.carica();
    expect(corrente.id()).toBe('b');
    corrente.scegli('a');
    TestBed.tick();
    await Promise.resolve();
    expect(meta.get('cantiere-corrente')).toBe('a');
  });
});
