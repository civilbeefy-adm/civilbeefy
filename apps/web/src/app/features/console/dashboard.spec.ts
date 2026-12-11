import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ConsoleApiService, Dashboard } from './console-api.service';
import { CostiPage } from './costi.page';
import { DashboardPage } from './dashboard.page';

const dashboard: Dashboard = {
  period: {
    type: 'month',
    from: '2026-03-01',
    to: '2026-04-01',
    previousFrom: '2025-03-01',
    previousTo: '2025-04-01',
  },
  clientsByStatus: { active: 3, suspended: 1, expired: 0, archived: 2 },
  newClients: { current: 1, previous: 0 },
  lostClients: { current: 0, previous: 1 },
  purchasedUsers: 20,
  usedUsers: 12,
  costs: { current: 150, previous: 100 },
  generalCosts: 100,
  attributedCosts: 50,
  costsByCategory: { server: 100, ai: 50 },
  costsByMonth: [{ month: '2026-03', costs: 150 }],
  expiringLicenses: [{ tenantId: 't1', name: 'Rossi S.r.l.', validUntil: '2026-04-10T00:00:00Z' }],
  clients: [
    {
      tenantId: 't1',
      name: 'Rossi S.r.l.',
      status: 'active',
      maxUsers: 5,
      usedUsers: -1,
      licenseValidUntil: null,
      attributedCosts: 50,
    },
  ],
};

const api = {
  dashboard: () => Promise.resolve(dashboard),
  tenants: () =>
    Promise.resolve({ content: [], page: 0, size: 100, totalElements: 0, totalPages: 0 }),
  costs: () => Promise.resolve({ content: [], page: 0, size: 20, totalElements: 0, totalPages: 0 }),
  saveCost: () => Promise.resolve({}),
  exportCsv: () => Promise.resolve(),
};

describe('Dashboard clienti', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: ConsoleApiService, useValue: api }],
    });
  });

  it("mostra indicatori, tabella per cliente e variazione sull'anno prima", async () => {
    const fixture = TestBed.createComponent(DashboardPage);
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="kpi-clients"]')?.textContent).toContain('3 attivi');
    expect(el.querySelector('[data-testid="kpi-users"]')?.textContent).toContain('12 / 20');
    expect(el.querySelector('[data-testid="kpi-costs"]')?.textContent).toContain('+50.0%');
    expect(el.querySelector('[data-testid="clients-table"]')?.textContent).toContain(
      'Rossi S.r.l.',
    );
    expect(el.querySelector('[data-testid="expiring"]')?.textContent).toContain('10/04/2026');
  });

  it('il modulo dei costi si salva solo con data, importo e categoria', async () => {
    const fixture = TestBed.createComponent(CostiPage);
    await fixture.whenStable();
    const page = fixture.componentInstance;
    expect(page.valid()).toBe(false);
    page.form.amountEur = 10;
    page.form.category = 'server';
    expect(page.valid()).toBe(true);
  });
});
