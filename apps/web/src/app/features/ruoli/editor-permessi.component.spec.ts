import { Component, signal } from '@angular/core';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { TestBed } from '@angular/core/testing';
import { MatSelectHarness } from '@angular/material/select/testing';
import { EditorPermessi } from './editor-permessi.component';
import { CATALOGO } from './fixture-catalogo';

@Component({
  imports: [EditorPermessi],
  template: `<app-editor-permessi
    [permessi]="catalogo"
    [(value)]="scelti"
    [soloLettura]="soloLettura()"
  />`,
})
class Host {
  readonly catalogo = CATALOGO;
  readonly scelti = signal<ReadonlySet<string>>(new Set());
  readonly soloLettura = signal(false);
}

describe('EditorPermessi', () => {
  function render() {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const casella = (codice: string) =>
      root.querySelector<HTMLElement>(`[data-testid="perm-${codice}"]`)!;
    const input = (codice: string) => casella(codice).querySelector<HTMLInputElement>('input')!;
    return { fixture, host: fixture.componentInstance, root, casella, input };
  }

  it('mostra i permessi raggruppati per modulo e nasconde quelli esclusi dal piano', () => {
    const { root, casella } = render();
    const moduli = [...root.querySelectorAll('h3')].map((h) => h.textContent?.trim());
    expect(moduli).toEqual(['utenti', 'allegati', 'direzione']);
    expect(casella('assistant:use')).toBeNull();
  });

  async function livello(fixture: ReturnType<typeof render>['fixture'], codice: string) {
    return TestbedHarnessEnvironment.loader(fixture).getHarness(
      MatSelectHarness.with({ selector: `[data-testid="livello-${codice}"]` }),
    );
  }

  it('spuntare la voce la dà in consultazione; «Modifica» aggiunge anche «modificare»', async () => {
    const { fixture, host, input } = render();
    input('attachments:read').click();
    fixture.detectChanges();
    expect([...host.scelti()]).toEqual(['attachments:read']);
    const scelta = await livello(fixture, 'attachments:read');
    expect(await scelta.getValueText()).toBe('Consultazione');
    await scelta.open();
    await scelta.clickOptions({ text: 'Modifica' });
    expect([...host.scelti()].sort()).toEqual(['attachments:read', 'attachments:write']);
    expect(input('attachments:read').disabled).toBe(false);
  });

  it('tornare a «Consultazione» toglie solo «modificare»; togliere la casella toglie tutto', async () => {
    const { fixture, host, input } = render();
    host.scelti.set(new Set(['attachments:read', 'attachments:write']));
    fixture.detectChanges();
    const scelta = await livello(fixture, 'attachments:read');
    expect(await scelta.getValueText()).toBe('Modifica');
    await scelta.open();
    await scelta.clickOptions({ text: 'Consultazione' });
    expect([...host.scelti()]).toEqual(['attachments:read']);
    input('attachments:read').click();
    fixture.detectChanges();
    expect([...host.scelti()]).toEqual([]);
  });

  it('senza la casella spuntata la scelta è disattivata', async () => {
    const { fixture } = render();
    expect(await (await livello(fixture, 'attachments:read')).isDisabled()).toBe(true);
  });

  it('un permesso che chi agisce non ha è disattivato', () => {
    const { input } = render();
    expect(input('users:manage').disabled).toBe(true);
  });

  it('in sola lettura (ruolo di sistema) tutte le caselle sono disattivate e non cambia nulla', async () => {
    const { fixture, host, input } = render();
    host.scelti.set(new Set(['attachments:read', 'attachments:write', 'assistant:use']));
    host.soloLettura.set(true);
    fixture.detectChanges();
    expect(input('attachments:read').disabled).toBe(true);
    expect(await (await livello(fixture, 'attachments:read')).isDisabled()).toBe(true);
    input('attachments:read').click();
    fixture.detectChanges();
    expect(host.scelti().size).toBe(3);
  });
});
