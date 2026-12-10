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
  let assistente = false;

  function crea() {
    invite.mockReset();
    suggestMapping.mockReset();
    assistente = false;
    TestBed.configureTestingModule({
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: { roles: RUOLI, users: ESISTENTI } },
        { provide: MatDialogRef, useValue: { close: vi.fn(), disableClose: false } },
        { provide: UtentiService, useValue: { invite, suggestMapping } },
        { provide: AbilitazioniService, useValue: { entitlements: signal({ maxUsers: 10 }), hasFeature: () => assistente } },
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
  /** Il piano ha l'assistente: il suggerimento parte da solo al caricamento del file. */
  function conAssistente() {
    const fixture = crea();
    assistente = true;
    return fixture;
  }

  const carica = (d: ImportaUtentiDialog, csv: string) =>
    (d as unknown as { carica(f: File): Promise<void> }).carica(new File([csv], 'x.csv', { type: 'text/csv' }));
  const attendi = async (d: ImportaUtentiDialog) => {
    while (d.suggerendo()) {
      await Promise.resolve();
    }
  };

  it('con l’assistente nel piano l’associazione parte da sola e all’assistente vanno solo forme, mai dati veri', async () => {
    const fixture = conAssistente();
    const dialog = fixture.componentInstance;
    const base = { email: 2, firstName: 1, lastName: 0, fullName: null, surnameFirst: true, username: null, role: 3 };
    suggestMapping.mockResolvedValueOnce({ ...base, roles: {} });
    suggestMapping.mockResolvedValueOnce({ ...base, roles: { 'Capo squadra': 'capo' } });
    const csv = 'C1;C2;C3;C4\nRossi;Mario;m@x.it;Capo squadra\nVerdi;Luca;l@x.it;Capo squadra\nNeri;Anna;a@x.it;Boh';
    await carica(dialog, csv);
    await attendi(dialog);
    fixture.detectChanges();

    expect(suggestMapping).toHaveBeenCalledTimes(2);
    expect(suggestMapping.mock.calls[0][0]).toEqual({
      headers: ['C1', 'C2', 'C3', 'C4'],
      sample: [
        ['Xxxxx', 'Xxxxx', 'x@x.xx', 'Xxxx xxxxxxx'],
        ['Xxxxx', 'Xxxx', 'x@x.xx', 'Xxxx xxxxxxx'],
        ['Xxxx', 'Xxxx', 'x@x.xx', 'Xxx'],
      ],
      roleValues: [],
    });
    // I valori del ruolo partono solo nella seconda richiesta, e solo perché si ripetono.
    expect(suggestMapping.mock.calls[1][0].roleValues).toEqual(['Capo squadra', 'Boh']);
    expect(JSON.stringify(suggestMapping.mock.calls)).not.toMatch(/Rossi|Mario|m@x\.it/);
    expect(dialog.mappatura()).toMatchObject({ email: 2, nome: 1, cognome: 0, ruolo: 3 });
    expect(dialog.associazione().perValore).toEqual({ 'Capo squadra': 'capo' });
    expect(dialog.suggerimentoApplicato()).toBe(true);
    expect(dialog.puoProseguire()).toBe(true);
  });

  it('una colonna del ruolo con valori tutti diversi (come una colonna di nomi) non parte verso l’assistente', async () => {
    const fixture = conAssistente();
    const dialog = fixture.componentInstance;
    suggestMapping.mockResolvedValue({ email: 1, firstName: null, lastName: null, fullName: 0, surnameFirst: true, username: null, role: 0, roles: {} });
    await carica(dialog, 'Nome;Email\nMario Rossi;m@x.it\nLuca Verdi;l@x.it');
    await attendi(dialog);
    expect(suggestMapping.mock.calls.every(([r]) => r.roleValues.length === 0)).toBe(true);
    expect(JSON.stringify(suggestMapping.mock.calls)).not.toMatch(/Rossi|Verdi/);
  });

  it('senza assistente nel piano non parte nessuna richiesta e restano le colonne proposte dai titoli', async () => {
    const fixture = crea();
    await carica(fixture.componentInstance, 'Cognome;Nome;Email\nRossi;Mario;m@x.it');
    expect(suggestMapping).not.toHaveBeenCalled();
    expect(fixture.componentInstance.mappatura()).toMatchObject({ cognome: 0, nome: 1, email: 2 });
  });

  it('se l’assistente non risponde l’associazione resta quella dai titoli e si dice di proseguire a mano', async () => {
    const fixture = conAssistente();
    const dialog = fixture.componentInstance;
    suggestMapping.mockRejectedValue(new Error('Servizio non disponibile'));
    await carica(dialog, 'Cognome;Nome;Email\nRossi;Mario;m@x.it');
    await attendi(dialog);
    fixture.detectChanges();
    expect(dialog.mappatura()).toMatchObject({ cognome: 0, nome: 1, email: 2 });
    expect(dialog.esitoAssistente()).toContain('Associa le colonne a mano');
    expect(dialog.suggerimentoApplicato()).toBe(false);
  });
});
