import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { EditorPermessi } from './editor-permessi.component';
import { CATALOGO } from './fixture-catalogo';

@Component({
  imports: [EditorPermessi],
  template: `<app-editor-permessi [permessi]="catalogo" [(value)]="scelti" [soloLettura]="soloLettura()" />`,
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
    expect(moduli).toEqual(['allegati', 'direzione', 'utenti']);
    expect(casella('assistant:use')).toBeNull();
  });

  it('spuntare «modificare» spunta anche «vedere» e lo rende non togliibile da solo', () => {
    const { fixture, host, input } = render();
    input('attachments:write').click();
    fixture.detectChanges();
    expect([...host.scelti()].sort()).toEqual(['attachments:read', 'attachments:write']);
    expect(input('attachments:read').checked).toBe(true);
    expect(input('attachments:read').disabled).toBe(true);
  });

  it('un permesso che chi agisce non ha è disattivato', () => {
    const { input } = render();
    expect(input('users:manage').disabled).toBe(true);
  });

  it('in sola lettura (ruolo di sistema) tutte le caselle sono disattivate e non cambia nulla', () => {
    const { fixture, host, input } = render();
    host.scelti.set(new Set(['attachments:read', 'attachments:write', 'assistant:use']));
    host.soloLettura.set(true);
    fixture.detectChanges();
    expect(input('attachments:write').disabled).toBe(true);
    expect(input('attachments:read').disabled).toBe(true);
    input('attachments:write').click();
    fixture.detectChanges();
    expect(host.scelti().size).toBe(3);
  });
});
