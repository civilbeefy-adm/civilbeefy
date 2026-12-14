import { inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter, map } from 'rxjs';
import { CONSOLE_BASE } from './console-base';

export interface VoceConsole {
  readonly percorso: string;
  readonly etichetta: string;
  readonly icona: string;
  readonly testid: string;
  /** Prefissi (dopo il base) per cui la voce risulta attiva. */
  readonly prefissi: readonly string[];
}

const VOCI: readonly Omit<VoceConsole, 'percorso'>[] = [
  { etichetta: 'Aziende', icona: 'business', testid: 'nav-aziende', prefissi: ['', 'aziende'] },
  {
    etichetta: 'Pagamenti',
    icona: 'receipt_long',
    testid: 'nav-pagamenti',
    prefissi: ['pagamenti'],
  },
  { etichetta: 'Dashboard', icona: 'monitoring', testid: 'nav-dashboard', prefissi: ['dashboard'] },
  { etichetta: 'Costi', icona: 'payments', testid: 'nav-costi', prefissi: ['costi'] },
  {
    etichetta: 'Preventivo',
    icona: 'request_quote',
    testid: 'nav-preventivo',
    prefissi: ['preventivo'],
  },
  { etichetta: 'Errori', icona: 'bug_report', testid: 'nav-errori', prefissi: ['errori'] },
];

/** Voci di navigazione della console e quella attiva, per qualsiasi cornice (stesso elenco ovunque). */
export function navigazioneConsole() {
  const base = inject(CONSOLE_BASE);
  const router = inject(Router);
  const url = toSignal(
    router.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      map(() => router.url),
    ),
    { initialValue: router.url },
  );
  const voci: readonly VoceConsole[] = VOCI.map((v) => ({
    ...v,
    percorso: v.prefissi[0] === '' ? base : `${base}/${v.prefissi[0]}`,
  }));
  const attiva = (v: VoceConsole): boolean => {
    const resto = url().split(/[?#]/)[0].slice(base.length).replace(/^\//, '').split('/')[0];
    return v.prefissi.includes(resto);
  };
  return { base, voci, attiva };
}

/** Iniziali per l'avatar dell'amministratore. */
export function iniziali(nome: string | null | undefined): string {
  const parti = (nome ?? '').trim().split(/\s+/).filter(Boolean);
  return (
    (parti[0]?.[0] ?? '?') + (parti.length > 1 ? parti[parti.length - 1][0] : '')
  ).toUpperCase();
}
