import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { AbilitazioniService } from '../../core/abilitazioni/abilitazioni.service';
import { ImportaUtentiDialog } from './importa-utenti.dialog';
import { RuoloDisponibile, UtenteAzienda, UtentiService } from './utenti.service';

const RUOLI: RuoloDisponibile[] = [
  { code: 'operator', label: 'Operatore', kind: 'standard' },
  { code: 'capo', label: 'Capocantiere', kind: 'custom' },
];
const ESISTENTI: UtenteAzienda[] = [
  { id: '1', username: 'gia.presente', email: 'gia@x.it', firstName: 'G', lastName: 'P', enabled: true, roles: ['operator'], createdAt: null },
];

describe('ImportaUtentiDialog', () => {
  const invite = vi.fn();

  function crea() {
    invite.mockReset();
    TestBed.configureTestingModule({
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: { roles: RUOLI, users: ESISTENTI } },
        { provide: MatDialogRef, useValue: { close: vi.fn(), disableClose: false } },
        { provide: UtentiService, useValue: { invite } },
        { provide: AbilitazioniService, useValue: { entitlements: signal({ maxUsers: 10 }) } },
      ],
    });
    const fixture = TestBed.createComponent(ImportaUtentiDialog);
    fixture.detectChanges();
    return fixture;
  }

  it('dal CSV agli utenti creati, saltando le righe con problemi e riportando gli errori del server', async () => {
    const fixture = crea();
    const dialog = fixture.componentInstance;
    const csv = 'Cognome;Nome;Email;Mansione\nRossi;Mario;m@x.it;Capocantiere\nBianchi;Anna;gia@x.it;\nVerdi;Luca;l@x.it;';
    await (dialog as unknown as { carica(f: File): Promise<void> }).carica(new File([csv], 'utenti.csv', { type: 'text/csv' }));
    fixture.detectChanges();

    expect(dialog.passo()).toBe('colonne');
    expect(dialog.mappatura()).toMatchObject({ cognome: 0, nome: 1, email: 2, ruolo: 3 });
    expect(dialog.associazione().perValore).toEqual({ Capocantiere: 'capo' });
    expect(dialog.puoProseguire()).toBe(true);

    dialog.aAnteprima();
    fixture.detectChanges();
    // Mario: ruolo dal file; Anna: email già presente; Luca: ruolo predefinito «operator».
    expect(dialog.pronte()).toBe(2);
    expect(dialog.conProblemi()).toBe(1);
    expect(fixture.nativeElement.textContent).toContain('email già presente nell’azienda');

    invite.mockResolvedValueOnce({ user: {}, invitoInviato: true, errore: null });
    invite.mockRejectedValueOnce(new Error('Raggiunto il numero massimo di utenti del piano'));
    await dialog.crea();
    fixture.detectChanges();

    expect(invite).toHaveBeenNthCalledWith(1, {
      username: 'mario.rossi',
      email: 'm@x.it',
      firstName: 'Mario',
      lastName: 'Rossi',
      roles: ['capo'],
    });
    expect(invite.mock.calls[1][0].roles).toEqual(['operator']);
    expect(dialog.creati()).toBe(1);
    expect(dialog.falliti()).toBe(1);
    expect(fixture.nativeElement.textContent).toContain('Raggiunto il numero massimo');
  });

  it('rifiuta i formati non supportati senza passare al passo dopo', async () => {
    const fixture = crea();
    await (fixture.componentInstance as unknown as { carica(f: File): Promise<void> }).carica(new File(['x'], 'utenti.xls'));
    expect(fixture.componentInstance.passo()).toBe('file');
    expect(fixture.componentInstance.erroreFile()).toContain('Formato non supportato');
  });
});
