import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ConsoleApiService, SchedaTenant } from './console-api.service';
import { DettaglioTenantPage } from './dettaglio-tenant.page';
import { NuovaAziendaPage } from './nuova-azienda.page';

const scheda: SchedaTenant = {
  id: 't1',
  name: 'Rossi S.r.l.',
  slug: 'rossi',
  kind: 'customer',
  status: 'active',
  createdAt: '2026-12-01T10:00:00Z',
  license: {
    plan: 'standard',
    maxUsers: 5,
    features: [],
    aiQuotaMonthly: 0,
    validFrom: '2026-12-01T10:00:00Z',
    validUntil: null,
  },
  profile: {
    vatNumber: '12345678903',
    taxCode: null,
    email: 'info@rossi.example',
    sdiCode: 'ABC1234',
    pec: null,
    street: 'Via Roma 1',
    postalCode: '00100',
    city: 'Roma',
    province: 'RM',
    country: 'IT',
    notes: null,
  },
  contacts: [
    {
      id: 'c1',
      firstName: 'Mario',
      lastName: 'Rossi',
      email: 'mario@rossi.example',
      phone: null,
      jobRole: 'Titolare',
      primary: true,
    },
  ],
};

let utenti: unknown[] = [];
let titolari: { userId: string; roles: string[] }[] = [];

const api = {
  catalog: () => Promise.resolve({ features: ['aiAssistant'], roles: ['admin'], permissions: [] }),
  tenant: () => Promise.resolve(scheda),
  users: () => Promise.resolve(utenti),
  assegnazioniRuoli: () => Promise.resolve(titolari),
  roles: () => Promise.resolve([]),
  riconciliaModelli: (_id: string, apply: boolean) =>
    Promise.resolve({
      tenantId: 't1',
      applicato: apply,
      ruoliAggiunti: [],
      ruoliAggiornati: ['manager'],
      ruoliSegnalati: ['capocantiere'],
      permessiRimossi: 0,
      errore: null,
    }),
  backfillRuoli: (_id: string, apply: boolean) =>
    Promise.resolve({
      tenantId: 't1',
      applicato: apply,
      ruoliNuovi: 1,
      ruoliAggiornati: 0,
      ruoliInvariati: 0,
      assegnazioniNuove: 2,
      assegnazioniInvariate: 0,
      assegnazioniSoloDatabase: 0,
      conflitti: ['manager: il codice è già di un ruolo standard'],
      permessiSconosciuti: [],
      ruoliMancanti: [],
    }),
  audit: () => Promise.resolve([]),
  contracts: () => Promise.resolve([]),
};

describe('Pagine della console', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: ConsoleApiService, useValue: api },
      ],
    });
  });

  it('la scheda azienda mostra intestazione, riga di sintesi e le schede', async () => {
    const fixture = TestBed.createComponent(DettaglioTenantPage);
    fixture.componentRef.setInput('id', 't1');
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="tenant-name"]')?.textContent).toContain('Rossi S.r.l.');
    expect(el.querySelector('.meta')?.textContent).toContain('P.IVA 12345678903');
    const labels = [...el.querySelectorAll('[role="tab"]')].map((t) => t.textContent?.trim());
    expect(labels).toEqual(['Azienda', 'Anagrafica', 'Contratti', 'Utenti (0)', 'Ruoli', 'Registro']);
  });

  it("l'anteprima del backfill dei ruoli mostra il rapporto senza applicare", async () => {
    const fixture = TestBed.createComponent(DettaglioTenantPage);
    fixture.componentRef.setInput('id', 't1');
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    // Le schede non attive non sono nel DOM: si apre quella dei ruoli.
    const scheda = [...el.querySelectorAll('[role="tab"]')].find((t) => t.textContent?.trim() === 'Ruoli');
    (scheda as HTMLElement).click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="backfill-report"]')).toBeNull();
    (el.querySelector('[data-testid="backfill-preview"]') as HTMLButtonElement).click();
    await fixture.whenStable();
    fixture.detectChanges();
    const rapporto = el.querySelector('[data-testid="backfill-report"]')?.textContent ?? '';
    expect(rapporto).toContain('Anteprima (nessuna scrittura)');
    expect(rapporto).toContain('Ruoli nuovi: 1');
    expect(rapporto).toContain('manager');
  });

  it("l'anteprima della riconciliazione dei modelli mostra il rapporto di soli codici", async () => {
    const fixture = TestBed.createComponent(DettaglioTenantPage);
    fixture.componentRef.setInput('id', 't1');
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const scheda = [...el.querySelectorAll('[role="tab"]')].find((t) => t.textContent?.trim() === 'Ruoli');
    (scheda as HTMLElement).click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="reconcile-report"]')).toBeNull();
    (el.querySelector('[data-testid="reconcile-preview"]') as HTMLButtonElement).click();
    await fixture.whenStable();
    fixture.detectChanges();
    const rapporto = el.querySelector('[data-testid="reconcile-report"]')?.textContent ?? '';
    expect(rapporto).toContain('Anteprima (nessuna scrittura)');
    expect(rapporto).toContain('Ruoli aggiornati: manager');
    expect(rapporto).toContain('segnalati: capocantiere');
  });

  it('il rimedio di emergenza compare solo per chi non è già titolare del ruolo di sistema', async () => {
    const utente = (id: string) => ({
      id,
      username: id,
      email: `${id}@rossi.example`,
      firstName: 'N',
      lastName: 'C',
      enabled: true,
      roles: ['viewer'],
      createdAt: '2026-01-01T00:00:00Z',
    });
    utenti = [utente('u1'), utente('u2')];
    titolari = [{ userId: 'u1', roles: ['admin'] }];
    const fixture = TestBed.createComponent(DettaglioTenantPage);
    fixture.componentRef.setInput('id', 't1');
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const scheda = [...el.querySelectorAll('[role="tab"]')].find((t) =>
      t.textContent?.trim().startsWith('Utenti'),
    );
    (scheda as HTMLElement).click();
    await fixture.whenStable();
    fixture.detectChanges();
    const righe = [...el.querySelectorAll('tr.mat-mdc-row')];
    expect(righe.length).toBe(2);
    expect(righe[0].querySelector('[data-testid="emergency-owner"]')).toBeNull();
    expect(righe[1].querySelector('[data-testid="emergency-owner"]')).not.toBeNull();
    utenti = [];
    titolari = [];
  });

  it('la nuova azienda è una pagina con le sezioni e non si invia se vuota', async () => {
    const fixture = TestBed.createComponent(NuovaAziendaPage);
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const titles = [...el.querySelectorAll('mat-card-title')].map((t) => t.textContent?.trim());
    expect(titles).toEqual([
      'Azienda',
      'Dati fiscali',
      'Indirizzo',
      'Referente principale',
      'Licenza',
    ]);
    expect(
      (el.querySelector('[data-testid="create-tenant"]') as HTMLButtonElement).disabled,
    ).toBe(true);
  });
});
