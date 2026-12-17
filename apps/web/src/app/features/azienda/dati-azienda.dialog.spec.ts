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
  logos: { vertical: 'https://archivio.example/v.png', horizontal: null },
};

describe("Popup dei dati dell'azienda", () => {
  const salvati: unknown[] = [];
  const chiuso: unknown[] = [];
  const caricati: unknown[] = [];

  beforeEach(() => {
    salvati.length = 0;
    chiuso.length = 0;
    caricati.length = 0;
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
            uploadLogo: (tipo: string, file: File) => {
              caricati.push([tipo, file.name]);
              return Promise.resolve({
                ...dati,
                logos: {
                  vertical: 'https://archivio.example/v.png',
                  horizontal: 'https://archivio.example/h.png',
                },
              });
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

  it('mostra i loghi e carica il logo orizzontale', async () => {
    const fixture = TestBed.createComponent(DatiAziendaDialog);
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="logo-vertical"] img')).not.toBeNull();
    expect(el.querySelector('[data-testid="logo-horizontal"] img')).toBeNull();

    const file = new File(['x'], 'orizzontale.png', { type: 'image/png' });
    const input = { files: [file], value: 'C:\\orizzontale.png' } as unknown as HTMLInputElement;
    await fixture.componentInstance.caricaLogo('horizontal', input);
    fixture.detectChanges();
    expect(caricati).toEqual([['horizontal', 'orizzontale.png']]);
    expect(el.querySelector('[data-testid="logo-horizontal"] img')).not.toBeNull();
  });

  it('rifiuta un logo SVG senza chiamare il server', async () => {
    const fixture = TestBed.createComponent(DatiAziendaDialog);
    await fixture.whenStable();
    const file = new File(['<svg/>'], 'logo.svg', { type: 'image/svg+xml' });
    const input = { files: [file], value: '' } as unknown as HTMLInputElement;
    await fixture.componentInstance.caricaLogo('vertical', input);
    expect(caricati).toHaveLength(0);
    expect(fixture.componentInstance.errore()).toContain('PNG, JPEG o WebP');
  });
});
