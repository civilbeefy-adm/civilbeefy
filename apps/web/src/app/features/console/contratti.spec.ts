import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialog, MatDialogRef } from '@angular/material/dialog';
import { of } from 'rxjs';
import { Contratto, ConsoleApiService, sha256Hex } from './console-api.service';
import { ContrattoDialog } from './contratti-dialogs';
import { ContrattiTenantComponent } from './contratti-tenant.component';

const contratto: Contratto = {
  id: 'k1',
  title: 'Contratto base',
  signedOn: '2026-01-10',
  startsOn: '2026-02-01',
  endsOn: null,
  notes: null,
  createdAt: '2026-01-10T10:00:00Z',
  updatedAt: '2026-01-10T10:00:00Z',
  currentFile: null,
  fileVersions: 0,
};

describe('Contratti', () => {
  it('calcola lo SHA-256 esadecimale del file', async () => {
    expect(await sha256Hex(new Blob(['abc']))).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  describe('scheda', () => {
    const api = {
      contracts: vi.fn(() => Promise.resolve([contratto])),
      saveContract: vi.fn((_t: string, id: string) => Promise.resolve({ ...contratto, id })),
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

    function create() {
      const fixture = TestBed.createComponent(ContrattiTenantComponent);
      fixture.componentRef.setInput('tenantId', 't1');
      fixture.detectChanges();
      return fixture;
    }

    it("elenca i contratti dell'azienda e non offre lo scarico senza file", async () => {
      const fixture = create();
      await fixture.whenStable();
      fixture.detectChanges();
      const html = fixture.nativeElement as HTMLElement;
      expect(api.contracts).toHaveBeenCalledWith('t1');
      expect(html.textContent).toContain('Contratto base');
      expect(html.textContent).toContain('Nessun file');
      expect(html.textContent).toContain('Tempo indeterminato');
      const download = html.querySelector('[data-testid="download"]') as HTMLButtonElement;
      expect(download.disabled).toBe(true);
    });

    it("crea un contratto con un nuovo id scelto dal client e ricarica l'elenco", async () => {
      dialog.open.mockReturnValue({
        afterClosed: () =>
          of({ title: 'Addendum', signedOn: null, startsOn: null, endsOn: null, notes: null }),
      });
      const fixture = create();
      await fixture.whenStable();
      await fixture.componentInstance.edit(null);
      expect(api.saveContract).toHaveBeenCalledTimes(1);
      const [tenant, id, input] = api.saveContract.mock.calls[0] as unknown as [
        string,
        string,
        { title: string },
      ];
      expect(tenant).toBe('t1');
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-/);
      expect(input.title).toBe('Addendum');
      expect(api.contracts).toHaveBeenCalledTimes(2);
    });
  });
});

describe('ContrattoDialog', () => {
  function create(contratto: Contratto | null) {
    TestBed.configureTestingModule({
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: { contratto } },
        { provide: MatDialogRef, useValue: { close: vi.fn() } },
      ],
    });
    return TestBed.createComponent(ContrattoDialog).componentInstance;
  }

  it('riporta le date come yyyy-MM-dd senza scarti di fuso', () => {
    const dialog = create({ ...contratto, endsOn: '2027-01-31' });
    expect(dialog.value()).toMatchObject({
      signedOn: '2026-01-10',
      startsOn: '2026-02-01',
      endsOn: '2027-01-31',
    });
  });

  it('date vuote diventano null e la scadenza non può precedere la decorrenza', () => {
    const dialog = create(null);
    expect(dialog.value()).toMatchObject({ signedOn: null, startsOn: null, endsOn: null });
    dialog.startsOn = new Date(2026, 4, 1);
    dialog.endsOn = new Date(2026, 3, 30);
    expect(dialog.dateErrate()).toBe(true);
  });
});
