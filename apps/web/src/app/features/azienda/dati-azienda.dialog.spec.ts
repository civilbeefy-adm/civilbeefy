import { TestBed } from '@angular/core/testing';
import { MatDialogRef } from '@angular/material/dialog';
import { DatiAziendaDialog } from './dati-azienda.dialog';
import { DatiAzienda, ProfiloAziendaService } from './profilo-azienda.service';

const dati: DatiAzienda = {
  name: 'Rossi S.r.l.',
  profile: {
    vatNumber: '12345678903',
    taxCode: null,
    email: 'info@rossi.example',
    sdiCode: 'ABC1234',
    pec: null,
    street: 'Via Roma 1',
    postalCode: '20100',
    city: 'Milano',
    province: 'MI',
    country: 'IT',
    notes: null,
  },
};

describe("Popup dei dati dell'azienda", () => {
  const salvati: unknown[] = [];
  const chiuso: unknown[] = [];

  beforeEach(() => {
    salvati.length = 0;
    chiuso.length = 0;
    TestBed.configureTestingModule({
      providers: [
        {
          provide: ProfiloAziendaService,
          useValue: {
            load: () => Promise.resolve(dati),
            save: (p: unknown) => {
              salvati.push(p);
              return Promise.resolve(dati);
            },
          },
        },
        { provide: MatDialogRef, useValue: { close: (v: unknown) => chiuso.push(v) } },
      ],
    });
  });

  it('mostra ragione sociale e dati correnti', async () => {
    const fixture = TestBed.createComponent(DatiAziendaDialog);
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="dati-azienda-nome"]')?.textContent).toContain(
      'Rossi S.r.l.',
    );
    expect(fixture.componentInstance.p.city).toBe('Milano');
    expect(fixture.componentInstance.valido()).toBe(true);
  });

  it('salva i dati modificati (vuoti → null) e chiude', async () => {
    const fixture = TestBed.createComponent(DatiAziendaDialog);
    await fixture.whenStable();
    fixture.componentInstance.p.city = 'Torino';
    await fixture.componentInstance.salva();
    expect(salvati).toHaveLength(1);
    expect(salvati[0]).toMatchObject({
      city: 'Torino',
      taxCode: null,
      pec: null,
      sdiCode: 'ABC1234',
    });
    expect(chiuso).toEqual([true]);
  });

  it('non salva se manca sia SDI sia PEC', async () => {
    const fixture = TestBed.createComponent(DatiAziendaDialog);
    await fixture.whenStable();
    fixture.componentInstance.sdiCode = '';
    expect(fixture.componentInstance.valido()).toBe(false);
    await fixture.componentInstance.salva();
    expect(salvati).toHaveLength(0);
  });
});
