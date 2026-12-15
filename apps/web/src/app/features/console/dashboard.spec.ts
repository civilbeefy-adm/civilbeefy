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
  expectedRevenue: { current: 400, previous: 0 },
  collectedRevenue: { current: 300, previous: 200 },
  margin: { current: 150, previous: 100 },
  monthlyRecurringRevenue: 450,
  generalCosts: 100,
  attributedCosts: 50,
  costsByCategory: { server: 100, ai: 50 },
  costsByMonth: [{ month: '2026-03', costs: 150, expected: 400, collected: 300 }],
  expiringLicenses: [{ tenantId: 't1', name: 'Rossi S.r.l.', validUntil: '2026-04-10T00:00:00Z' }],
  expiringContracts: [
    { tenantId: 't1', name: 'Rossi S.r.l.', title: 'Contratto quadro', endsOn: '2026-05-31' },
  ],
  overduePayments: [
    { tenantId: 't1', name: 'Rossi S.r.l.', oldestDueOn: '2026-02-05', amountGross: 122 },
  ],
  clients: [
    {
      tenantId: 't1',
      name: 'Rossi S.r.l.',
      status: 'active',
      maxUsers: 5,
      usedUsers: -1,
      licenseValidUntil: null,
      attributedCosts: 50,
      monthlyFee: 50,
      collected: 300,
      overdue: 122,
      margin: 250,
      contractEndsOn: '2026-05-31',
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
    expect(el.querySelector('[data-testid="kpi-collected"]')?.textContent).toContain('+50.0%');
    expect(el.querySelector('[data-testid="kpi-mrr"]')?.textContent).toContain('450');
    expect(el.querySelector('[data-testid="overdue"]')?.textContent).toContain('05/02/2026');
    expect(el.querySelector('[data-testid="expiring-contracts"]')?.textContent).toContain(
      'Contratto quadro',
    );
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
