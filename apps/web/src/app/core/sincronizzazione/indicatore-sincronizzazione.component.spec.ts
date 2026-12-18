import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AvvisiService } from '../../shared/avvisi';
import { IndicatoreSincronizzazioneComponent } from './indicatore-sincronizzazione.component';
import { SincronizzazioneService } from './sincronizzazione.service';

describe('Indicatore della sincronizzazione (voce 4.7a)', () => {
  const sync = {
    pending: signal(0),
    conflicts: signal(0),
    esitoInvio: signal<string | null>(null),
    online: signal(true),
    flush: vi.fn(() => Promise.resolve(0)),
    pullChanges: vi.fn(() => Promise.resolve(0)),
  };
  const avvisi = { avvisa: vi.fn() };

  beforeEach(() => {
    sync.pending.set(0);
    sync.conflicts.set(0);
    sync.esitoInvio.set(null);
    sync.online.set(true);
    sync.flush.mockClear();
    avvisi.avvisa.mockClear();
    TestBed.configureTestingModule({
      providers: [
        { provide: SincronizzazioneService, useValue: sync },
        { provide: AvvisiService, useValue: avvisi },
      ],
    });
  });

  function render(compatto = false) {
    const fixture = TestBed.createComponent(IndicatoreSincronizzazioneComponent);
    fixture.componentRef.setInput('compatto', compatto);
    fixture.detectChanges();
    const pulsante = fixture.nativeElement.querySelector(
      '[data-testid="sincronizzazione"]',
    ) as HTMLButtonElement;
    return { fixture, pulsante };
  }

  it('senza modifiche in coda dice «Tutto salvato»', () => {
    const { pulsante } = render();
    expect(pulsante.dataset['stato']).toBe('allineato');
    expect(pulsante.textContent).toContain('Tutto salvato');
    expect(pulsante.textContent).toContain('sincronizzazione: tutto salvato sul server');
  });

  it('con voci in coda (anche ritardate) mostra il numero senza segnalare un problema', () => {
    sync.pending.set(3);
    const { pulsante } = render();
    expect(pulsante.dataset['stato']).toBe('coda');
    expect(pulsante.textContent).toContain('3 da inviare');
    expect(pulsante.textContent).toContain('sincronizzazione: 3 modifiche da inviare');
  });

  it('i conflitti chiedono attenzione e hanno la precedenza sulla coda', () => {
    sync.pending.set(4);
    sync.conflicts.set(1);
    const { pulsante } = render();
    expect(pulsante.dataset['stato']).toBe('attenzione');
    expect(pulsante.textContent).toContain('1 da risolvere');
  });

  it('un invio non riuscito con voci in coda chiede attenzione', () => {
    sync.pending.set(2);
    sync.esitoInvio.set('Sessione scaduta');
    const { pulsante } = render();
    expect(pulsante.dataset['stato']).toBe('attenzione');
    expect(pulsante.textContent).toContain('2 non inviate');
  });

  it('offline prevale su tutto e dice quante modifiche aspettano', () => {
    sync.pending.set(2);
    sync.conflicts.set(1);
    sync.online.set(false);
    const { pulsante } = render();
    expect(pulsante.dataset['stato']).toBe('offline');
    expect(pulsante.textContent).toContain('Offline, 2 da inviare');
  });

  it('sul telefono si vede solo il numero, il nome accessibile resta completo', () => {
    sync.pending.set(5);
    const { pulsante } = render(true);
    expect(pulsante.querySelector('.testo')?.textContent).toBe('5');
    expect(pulsante.textContent).toContain('sincronizzazione: 5 modifiche da inviare');
  });

  it("«Invia adesso» riprova l'invio e dice com'è andata", async () => {
    sync.pending.set(1);
    sync.flush.mockImplementationOnce(() => {
      sync.pending.set(0);
      return Promise.resolve(1);
    });
    const { fixture } = render();
    await fixture.componentInstance.inviaAdesso();
    expect(sync.flush).toHaveBeenCalled();
    expect(avvisi.avvisa).toHaveBeenCalledWith('Tutto salvato sul server');
  });
});
