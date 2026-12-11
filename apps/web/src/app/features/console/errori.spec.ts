import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ConsoleApiService, DettaglioGruppoErrore, GruppoErrore } from './console-api.service';
import { ErroreDettaglioPage } from './errore-dettaglio.page';
import { ErroriPage } from './errori.page';

const gruppo: GruppoErrore = {
  fingerprint: 'fp1',
  level: 'ERROR',
  logger: 'it.civilbeefy.api.X',
  messageTemplate: 'Eccezione non gestita nella richiesta',
  exceptionClass: 'java.lang.IllegalStateException',
  count: 3,
  tenantCount: 2,
  firstAt: '2026-12-01T10:00:00Z',
  lastAt: '2026-12-02T10:00:00Z',
};

const dettaglio: DettaglioGruppoErrore = {
  group: gruppo,
  stackTrace: 'java.lang.IllegalStateException\n\tat a.B.c(B.java:1)',
  occurrences: {
    content: [
      {
        id: 'o1',
        occurredAt: '2026-12-02T10:00:00Z',
        level: 'ERROR',
        tenantId: 't1',
        tenantName: 'Rossi S.r.l.',
        requestId: 'req-1',
      },
    ],
    page: 0,
    size: 20,
    totalElements: 1,
    totalPages: 1,
  },
};

describe('Errori della console', () => {
  const filtri: unknown[] = [];
  const api = {
    errorGroups: (f: unknown) => {
      filtri.push(f);
      return Promise.resolve({
        content: [gruppo],
        page: 0,
        size: 20,
        totalElements: 1,
        totalPages: 1,
      });
    },
    errorGroup: () => Promise.resolve(dettaglio),
    tenants: () =>
      Promise.resolve({ content: [], page: 0, size: 100, totalElements: 0, totalPages: 0 }),
  };

  beforeEach(() => {
    filtri.length = 0;
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: ConsoleApiService, useValue: api }],
    });
  });

  it('elenca i gruppi con conteggi e aziende coinvolte', async () => {
    const fixture = TestBed.createComponent(ErroriPage);
    await fixture.whenStable();
    fixture.detectChanges();
    const table =
      (fixture.nativeElement as HTMLElement).querySelector('[data-testid="errors-table"]')
        ?.textContent ?? '';
    expect(table).toContain('Eccezione non gestita nella richiesta');
    expect(table).toContain('Errore');
    expect(table).toContain('3');
    expect(table).toContain('2');
  });

  it("i filtri tornano alla prima pagina e finiscono nella richiesta all'API", async () => {
    const fixture = TestBed.createComponent(ErroriPage);
    await fixture.whenStable();
    const page = fixture.componentInstance;
    page.page.set(2);
    page.setFilter('level', 'ERROR');
    page.setFilter('requestId', ' req-1 ');
    expect(page.page()).toBe(0);
    expect(page.filter()).toMatchObject({ page: 0, level: 'ERROR', requestId: 'req-1' });
    await page.load();
    expect(filtri.at(-1)).toMatchObject({ page: 0, level: 'ERROR', requestId: 'req-1' });
  });

  it('il dettaglio mostra occorrenze e stack trace', async () => {
    const fixture = TestBed.createComponent(ErroreDettaglioPage);
    fixture.componentRef.setInput('fingerprint', 'fp1');
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="error-summary"]')?.textContent).toContain(
      '3 occorrenze',
    );
    expect(el.querySelector('[data-testid="stack-trace"]')?.textContent).toContain(
      'IllegalStateException',
    );
    expect(el.querySelector('[data-testid="occurrences-table"]')?.textContent).toContain('req-1');
  });
});
