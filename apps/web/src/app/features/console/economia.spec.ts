import { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialog, MatDialogRef } from '@angular/material/dialog';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { ConsoleApiService, EconomiaAzienda, RigaScadenza, Scadenza } from './console-api.service';
import { CONSOLE_BASE } from './console-base';
import { CondizioneDialog, IncassoDialog } from './economia-dialogs';
import { EconomiaTenantComponent } from './economia-tenant.component';
import { meseSpostato, PagamentiPage } from './pagamenti.page';

const scadenza: Scadenza = {
  id: 'd1',
  periodMonth: '2026-11-01',
  dueOn: '2026-11-05',
  usersBilled: 3,
  amountNet: 100,
  vatRate: 22,
  amountGross: 122,
  received: 22,
  balance: 100,
  state: 'overdue',
  daysOverdue: 12,
  notes: null,
  generated: true,
  receipts: [
    {
      id: 'r1',
      receivedOn: '2026-11-10',
      amount: 22,
      reversesId: null,
      method: 'transfer',
      invoiceRef: 'FT-1',
      notes: null,
      createdAt: '2026-11-10T10:00:00Z',
      createdByName: 'Ada',
    },
  ],
};

const economia: EconomiaAzienda = {
  usersPurchased: 3,
  current: {
    id: 'p1',
    validFrom: '2026-01-01',
    salePrice: null,
    unitFee: 40,
    vatRate: 22,
    discountPercent: 10,
    freeMonths: 0,
    dueDay: 5,
    notes: null,
    createdAt: null,
    createdByName: 'Ada',
  },
  pricing: [],
  dues: [scadenza],
  summary: { received: 22, toCollect: 0, overdue: 100 },
  billing: { autoSuspendDays: 30, autoSuspendedAt: '2026-12-06T05:15:00Z', reactivatedAt: null },
};

describe('Economia di un’azienda', () => {
  const api = {
    economics: vi.fn(() => Promise.resolve(economia)),
    addReceipt: vi.fn(() => Promise.resolve(economia)),
    saveBilling: vi.fn(() =>
      Promise.resolve({ ...economia, billing: { ...economia.billing, autoSuspendDays: null } }),
    ),
  };
  const dialog = { open: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      providers: [
        { provide: ConsoleApiService, useValue: api },
        { provide: MatDialog, useValue: dialog },
      ],
    });
  });

  async function create(status: 'active' | 'suspended' = 'active') {
    const fixture = TestBed.createComponent(EconomiaTenantComponent);
    fixture.componentRef.setInput('tenantId', 't1');
    fixture.componentRef.setInput('status', status);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  it('mostra riepilogo, quota mensile scontata e stato in ritardo con i giorni', async () => {
    const fixture = await create();
    const html = fixture.nativeElement as HTMLElement;
    expect(api.economics).toHaveBeenCalledWith('t1');
    // 40 € × 3 utenti − 10% = 108 €
    expect(html.querySelector('[data-testid="monthly"]')?.textContent).toContain('108,00');
    expect(html.querySelector('[data-testid="sum-overdue"]')?.textContent).toContain('100,00');
    expect(html.querySelector('[data-testid="due-state"]')?.textContent).toContain(
      'In ritardo · 12 giorni',
    );
    expect(html.querySelector('[data-testid="auto-suspended"]')).toBeNull();
  });

  it('avvisa della sospensione automatica solo se l’azienda è sospesa', async () => {
    const fixture = await create('suspended');
    const html = fixture.nativeElement as HTMLElement;
    expect(html.querySelector('[data-testid="auto-suspended"]')?.textContent).toContain(
      'Sospesa per mancato pagamento',
    );
  });

  it('registra un incasso con i dati del dialogo e mostra la scheda restituita', async () => {
    const fixture = await create();
    const input = {
      receivedOn: '2026-12-01',
      amount: 100,
      method: 'transfer',
      invoiceRef: null,
      notes: null,
    };
    dialog.open.mockReturnValue({ afterClosed: () => of(input) });
    await fixture.componentInstance.addReceipt(scadenza);
    expect(api.addReceipt).toHaveBeenCalledWith('t1', 'd1', input);
  });

  it('disattiva la sospensione automatica con una soglia vuota', async () => {
    const fixture = await create();
    const c = fixture.componentInstance;
    expect(c.sogliaCambiata()).toBe(false);
    c.sogliaAttiva = false;
    expect(c.sogliaCambiata()).toBe(true);
    await c.saveThreshold();
    expect(api.saveBilling).toHaveBeenCalledWith('t1', null);
    expect(c.sogliaAttiva).toBe(false);
  });

  it('riconosce un incasso già stornato', () => {
    const c = TestBed.createComponent(EconomiaTenantComponent).componentInstance;
    const storno = { ...scadenza.receipts[0], id: 'r2', amount: -22, reversesId: 'r1' };
    const d = { ...scadenza, receipts: [scadenza.receipts[0], storno] };
    expect(c.stornato(d, scadenza.receipts[0])).toBe(true);
    expect(c.stornato(scadenza, scadenza.receipts[0])).toBe(false);
  });
});

describe('Dialoghi economici', () => {
  function dialogo<T>(type: Type<T>, data: unknown): T {
    TestBed.configureTestingModule({
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: data },
        { provide: MatDialogRef, useValue: { close: vi.fn() } },
      ],
    });
    return TestBed.createComponent(type).componentInstance;
  }

  it('la nuova condizione parte dalla vigente, senza mesi gratuiti', () => {
    const d = dialogo(CondizioneDialog, { current: economia.current, usersPurchased: 3 });
    expect(d.mensile()).toContain('108,00');
    const v = d.value();
    expect(v.unitFee).toBe(40);
    expect(v.freeMonths).toBe(0);
    expect(v.dueDay).toBe(5);
    d.dueDay = 31;
    expect(d.valido()).toBe(false);
  });

  it("l'incasso propone il residuo e segnala un eccesso", () => {
    const d = dialogo(IncassoDialog, { due: scadenza });
    expect(d.amount()).toBe(100);
    expect(d.eccesso()).toBe(false);
    d.amount.set(100.01);
    expect(d.eccesso()).toBe(true);
  });
});

describe('Pagamenti', () => {
  const riga: RigaScadenza = {
    tenantId: 't1',
    tenantName: 'Edile Rossi',
    tenantStatus: 'active',
    due: scadenza,
  };
  const api = {
    allDues: vi.fn(() =>
      Promise.resolve([
        riga,
        {
          tenantId: 't2',
          tenantName: 'Vecchia Srl',
          tenantStatus: null,
          due: { ...scadenza, id: 'd2' },
        },
      ]),
    ),
    generateDues: vi.fn(() => Promise.resolve({ created: 2 })),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: ConsoleApiService, useValue: api },
        { provide: CONSOLE_BASE, useValue: '/console' },
      ],
    });
  });

  it('elenca le scadenze aperte con i totali e le aziende eliminate senza link', async () => {
    const fixture = TestBed.createComponent(PagamentiPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const html = fixture.nativeElement as HTMLElement;
    expect(api.allDues).toHaveBeenCalledWith({ month: undefined, state: undefined });
    expect(html.querySelectorAll('[data-testid="tenant-link"]').length).toBe(1);
    expect(html.textContent).toContain('Eliminata: resta lo storico');
    expect(html.querySelector('[data-testid="total-overdue"]')?.textContent).toContain('200,00');
  });

  it('passa al mese scelto e allo stato filtrato', async () => {
    const fixture = TestBed.createComponent(PagamentiPage);
    const page = fixture.componentInstance;
    page.meseScelto.set('2026-01');
    page.setVista('month');
    page.sposta(-1);
    page.setStato('overdue');
    await fixture.whenStable();
    expect(api.allDues).toHaveBeenLastCalledWith({ month: '2025-12', state: 'overdue' });
  });

  it('sposta il mese anche a cavallo d’anno', () => {
    expect(meseSpostato('2026-12', 1)).toBe('2027-01');
    expect(meseSpostato('2026-01', -1)).toBe('2025-12');
  });
});
