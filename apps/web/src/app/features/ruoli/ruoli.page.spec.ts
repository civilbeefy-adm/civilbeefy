import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { TestBed } from '@angular/core/testing';
import { MatSelectHarness } from '@angular/material/select/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { MatDialog } from '@angular/material/dialog';
import { of } from 'rxjs';
import { CATALOGO, ruolo } from './fixture-catalogo';
import { Ruolo, RuoliService } from './ruoli.service';
import { RuoliPage, codiceDa } from './ruoli.page';

describe('codiceDa', () => {
  it('propone un codice valido dal nome', () => {
    expect(codiceDa('Capo cantiere')).toBe('capo-cantiere');
    expect(codiceDa('  Contabilità & Paghe! ')).toBe('contabilita-paghe');
    expect(codiceDa('x'.repeat(60))).toHaveLength(40);
  });
});

describe('RuoliPage', () => {
  const ruoli: Ruolo[] = [
    ruolo({
      code: 'admin',
      kind: 'system',
      label: 'Amministratore',
      permissions: CATALOGO.map((p) => p.code),
      userCount: 1,
    }),
    ruolo({
      code: 'operator',
      kind: 'standard',
      label: 'Operatore',
      permissions: ['attachments:read'],
      userCount: 2,
    }),
    ruolo({
      code: 'visore',
      kind: 'custom',
      label: 'Visore',
      permissions: ['management:view'],
      version: 3,
    }),
    ruolo({ code: 'assegnato', kind: 'custom', label: 'Assegnato', userCount: 2 }),
    ruolo({
      code: 'manager',
      kind: 'standard',
      label: 'Manager',
      customized: true,
      templateCode: 'manager',
      templateVersion: 1,
      permissions: ['management:view'],
      templateUpdate: {
        version: 2,
        label: 'Manager',
        dataScope: 'all',
        added: ['site:view'],
        removed: ['users:manage'],
      },
    }),
  ];

  function setup(service: Partial<Record<keyof RuoliService, unknown>> = {}, confirm = true) {
    const fake = {
      list: vi.fn().mockResolvedValue(ruoli),
      permissions: vi.fn().mockResolvedValue(CATALOGO),
      create: vi.fn().mockResolvedValue(ruolo({ code: 'nuovo', kind: 'custom' })),
      update: vi.fn().mockResolvedValue(ruoli[2]),
      delete: vi.fn().mockResolvedValue(undefined),
      ...service,
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: RuoliService, useValue: fake },
        { provide: MatDialog, useValue: { open: () => ({ afterClosed: () => of(confirm) }) } },
      ],
    });
    const fixture = TestBed.createComponent(RuoliPage);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const q = (testid: string) => root.querySelector<HTMLElement>(`[data-testid="${testid}"]`);
    // Le promesse dei finti servizi non sono tracciate dal framework: si cede il turno prima di ridisegnare.
    const attendi = async () => {
      await fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve, 0));
      fixture.detectChanges();
      await fixture.whenStable();
    };
    return { fixture, fake, root, q, attendi };
  }

  it('elenca ruoli di sistema, standard e personalizzati con origine e numero di utenti', async () => {
    const { root, attendi } = setup();
    await attendi();
    const testo = root.textContent ?? '';
    expect(testo).toContain('Di sistema');
    expect(testo).toContain('Standard');
    expect(testo).toContain('Personalizzato');
    expect(testo).toContain('2 utenti');
    expect(testo).toContain('1 utente');
  });

  it('il ruolo di sistema è in sola lettura: niente Salva né Elimina, caselle disattivate', async () => {
    const { q, root, attendi } = setup();
    await attendi();
    expect(q('readonly-note')).not.toBeNull();
    expect(q('save-role')).toBeNull();
    expect(q('delete-role')).toBeNull();
    expect(
      root.querySelector<HTMLInputElement>('[data-testid="perm-attachments:read"] input')!.disabled,
    ).toBe(true);
    expect(q('role-label')!.hasAttribute('disabled')).toBe(true);
  });

  it('un ruolo standard si salva ma non si elimina', async () => {
    const { q, attendi } = setup();
    await attendi();
    q('role-operator')!.click();
    await attendi();
    expect(q('save-role')).not.toBeNull();
    expect(q('delete-role')).toBeNull();
    expect(q('delete-note')!.textContent).toContain('standard');
  });

  it('un ruolo assegnato non si elimina e dice perché', async () => {
    const { q, attendi } = setup();
    await attendi();
    q('role-assegnato')!.click();
    await attendi();
    expect(q('delete-role')).toBeNull();
    expect(q('delete-note')!.textContent).toContain('assegnato');
  });

  it('salva un ruolo personalizzato con i permessi scelti (anche quelli implicati) e la versione letta', async () => {
    const { q, root, fixture, fake, attendi } = setup();
    await attendi();
    q('role-visore')!.click();
    await attendi();
    // La casella dà la voce (consultazione); la scelta «Modifica» aggiunge anche «modificare».
    root.querySelector<HTMLInputElement>('[data-testid="perm-attachments:read"] input')!.click();
    await attendi();
    const livello = await TestbedHarnessEnvironment.loader(fixture).getHarness(
      MatSelectHarness.with({ selector: '[data-testid="livello-attachments:read"]' }),
    );
    await livello.open();
    await livello.clickOptions({ text: 'Modifica' });
    await attendi();
    q('save-role')!.click();
    await attendi();
    expect(fake.update).toHaveBeenCalledWith('visore', {
      label: 'Visore',
      permissions: ['attachments:read', 'attachments:write', 'management:view'],
      version: 3,
    });
  });

  it('crea un ruolo nuovo proponendo il codice dal nome', async () => {
    const { q, fixture, fake, attendi } = setup();
    await attendi();
    q('new-role')!.click();
    await attendi();
    const nome = q('role-label') as HTMLInputElement;
    nome.value = 'Capo Squadra';
    nome.dispatchEvent(new Event('input'));
    await attendi();
    expect((q('role-code') as HTMLInputElement).value).toBe('capo-squadra');
    q('save-role')!.click();
    await attendi();
    expect(fake.create).toHaveBeenCalledWith({
      code: 'capo-squadra',
      label: 'Capo Squadra',
      permissions: [],
    });
    expect(fixture.componentInstance.nuovoRuolo()).toBe(false);
  });

  it('elimina un ruolo personalizzato non assegnato dopo la conferma', async () => {
    const { q, fake, attendi } = setup();
    await attendi();
    q('role-visore')!.click();
    await attendi();
    q('delete-role')!.click();
    await attendi();
    expect(fake.delete).toHaveBeenCalledWith('visore');
  });

  it('non elimina se l’utente non conferma', async () => {
    const { q, fake, attendi } = setup({}, false);
    await attendi();
    q('role-visore')!.click();
    await attendi();
    q('delete-role')!.click();
    await attendi();
    expect(fake.delete).not.toHaveBeenCalled();
  });

  it('mostra il messaggio dell’API per un conflitto o un rifiuto', async () => {
    const { q, root, attendi } = setup({
      update: vi
        .fn()
        .mockRejectedValue(new Error('Non puoi concedere permessi che non hai: users:manage')),
    });
    await attendi();
    q('role-visore')!.click();
    await attendi();
    q('save-role')!.click();
    await attendi();
    expect(root.querySelector('[role="alert"]')?.textContent).toContain(
      'Non puoi concedere permessi che non hai',
    );
  });

  it('mostra la differenza con la nuova versione del modello solo per il ruolo che la ha', async () => {
    const { q, root, attendi } = setup();
    await attendi();
    q('role-operator')!.click();
    await attendi();
    expect(q('template-update')).toBeNull();
    q('role-manager')!.click();
    await attendi();
    expect(q('template-update')).not.toBeNull();
    expect(q('template-added')!.textContent).toContain('site:view');
    expect(q('template-removed')!.textContent).toContain('users:manage');
    expect(root.textContent).toContain('nuova versione del modello');
  });

  it('applica il modello dopo la conferma, con la versione letta', async () => {
    const decide = vi.fn().mockResolvedValue(ruoli[4]);
    const { q, fake, attendi } = setup({ decideTemplateUpdate: decide });
    await attendi();
    q('role-manager')!.click();
    await attendi();
    q('template-apply')!.click();
    await attendi();
    expect(decide).toHaveBeenCalledWith('manager', 'apply', 2);
    expect(fake.list).toHaveBeenCalledTimes(2);
  });

  it('non applica il modello se l’utente non conferma', async () => {
    const decide = vi.fn();
    const { q, attendi } = setup({ decideTemplateUpdate: decide }, false);
    await attendi();
    q('role-manager')!.click();
    await attendi();
    q('template-apply')!.click();
    await attendi();
    expect(decide).not.toHaveBeenCalled();
  });

  it('ignora la versione senza chiedere conferma', async () => {
    const decide = vi.fn().mockResolvedValue(ruoli[4]);
    const { q, attendi } = setup({ decideTemplateUpdate: decide }, false);
    await attendi();
    q('role-manager')!.click();
    await attendi();
    q('template-ignore')!.click();
    await attendi();
    expect(decide).toHaveBeenCalledWith('manager', 'ignore', 2);
  });

  it('avvisa che i permessi valgono dal prossimo accesso e che per ora contano i ruoli base', async () => {
    const { q, attendi } = setup();
    await attendi();
    const nota = q('timing-note')!.textContent!;
    expect(nota).toContain('prossimo accesso');
    expect(nota).toContain('ruoli base');
  });
});

describe('messaggi degli errori dell’API', () => {
  it('usa il dettaglio dell’API per 403 e 409', async () => {
    const { descriviErroreRuoli } = await import('./ruoli.service');
    const e403 = new HttpErrorResponse({
      status: 403,
      error: { detail: 'Non puoi concedere permessi che non hai: x' },
    });
    const e409 = new HttpErrorResponse({
      status: 409,
      error: { detail: 'Il ruolo è assegnato a degli utenti' },
    });
    expect(descriviErroreRuoli(e403)).toContain('Non puoi concedere');
    expect(descriviErroreRuoli(e409)).toContain('assegnato');
    expect(descriviErroreRuoli(new HttpErrorResponse({ status: 403 }))).toContain('permesso');
    expect(descriviErroreRuoli(new HttpErrorResponse({ status: 409 }))).toContain('ricarica');
  });
});
