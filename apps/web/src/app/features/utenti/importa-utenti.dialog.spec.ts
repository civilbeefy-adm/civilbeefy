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
  const suggestMapping = vi.fn();

  function crea() {
    invite.mockReset();
    suggestMapping.mockReset();
    TestBed.configureTestingModule({
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: { roles: RUOLI, users: ESISTENTI } },
        { provide: MatDialogRef, useValue: { close: vi.fn(), disableClose: false } },
        { provide: UtentiService, useValue: { invite, suggestMapping } },
        { provide: AbilitazioniService, useValue: { entitlements: signal({ maxUsers: 10 }), hasFeature: () => true } },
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
  it('«Suggerisci con l’assistente» riempie le colonne e, trovata la colonna del ruolo, manda i suoi valori', async () => {
    const fixture = crea();
    const dialog = fixture.componentInstance;
    const csv = 'C1;C2;C3;C4\nRossi;Mario;m@x.it;Capo squadra\nVerdi;Luca;l@x.it;Boh';
    await (dialog as unknown as { carica(f: File): Promise<void> }).carica(new File([csv], 'x.csv', { type: 'text/csv' }));
    expect(dialog.mappatura().email).toBeNull();

    const base = { email: 2, firstName: 1, lastName: 0, fullName: null, surnameFirst: true, username: null, role: 3 };
    suggestMapping.mockResolvedValueOnce({ ...base, roles: {} });
    suggestMapping.mockResolvedValueOnce({ ...base, roles: { 'Capo squadra': 'capo' } });
    await dialog.suggerisci();
    fixture.detectChanges();

    expect(suggestMapping).toHaveBeenCalledTimes(2);
    expect(suggestMapping.mock.calls[0][0]).toEqual({
      headers: ['C1', 'C2', 'C3', 'C4'],
      sample: [
        ['Rossi', 'Mario', 'm@x.it', 'Capo squadra'],
        ['Verdi', 'Luca', 'l@x.it', 'Boh'],
      ],
      roleValues: [],
    });
    expect(suggestMapping.mock.calls[1][0].roleValues).toEqual(['Capo squadra', 'Boh']);
    expect(dialog.mappatura()).toMatchObject({ email: 2, nome: 1, cognome: 0, ruolo: 3 });
    expect(dialog.associazione().perValore).toEqual({ 'Capo squadra': 'capo' });
    expect(dialog.suggerimentoApplicato()).toBe(true);
    expect(dialog.puoProseguire()).toBe(true);
  });

  it('se l’assistente non risponde l’associazione resta quella dai titoli e si dice di proseguire a mano', async () => {
    const fixture = crea();
    const dialog = fixture.componentInstance;
    await (dialog as unknown as { carica(f: File): Promise<void> }).carica(
      new File(['Cognome;Nome;Email\nRossi;Mario;m@x.it'], 'x.csv', { type: 'text/csv' }),
    );
    suggestMapping.mockRejectedValueOnce(new Error('Servizio non disponibile'));
    await dialog.suggerisci();
    fixture.detectChanges();
    expect(dialog.mappatura()).toMatchObject({ cognome: 0, nome: 1, email: 2 });
    expect(dialog.esitoAssistente()).toContain('Associa le colonne a mano');
    expect(dialog.suggerimentoApplicato()).toBe(false);
  });
});
