import { Route, Routes } from '@angular/router';
import { consoleAuthGuard } from './console.guard';
import { Type } from '@angular/core';
import { CONSOLE_BASE } from './console-base';
import { ConsoleShellHeaderComponent } from './console-shell-header.component';
import { ConsoleShellSidebarComponent } from './console-shell-sidebar.component';
import { ConsoleShellComponent, ConsoleUnavailablePage } from './console-shell.component';

/**
 * Console di piattaforma: indipendente dal login e dalla cornice dell'app delle aziende.
 * `versione1` e `versione2` sono cornici provvisorie da confrontare (sotto `/console/*`, quindi
 * coperte come la console dalle reti amministrative): poi se ne tiene una.
 */
export const CONSOLE_ROUTES: Routes = [
  { path: 'non-disponibile', component: ConsoleUnavailablePage },
  // Variante 1: barra laterale. Variante 2: intestazione a due livelli con schede.
  rottaConsole('versione1', '/console/versione1', ConsoleShellSidebarComponent),
  rottaConsole('versione2', '/console/versione2', ConsoleShellHeaderComponent),
  rottaConsole('', '/console', ConsoleShellComponent),
];

/** Stesse pagine e stessa guardia: cambia solo la cornice e il prefisso dei link. */
function rottaConsole(path: string, base: string, cornice: Type<unknown>): Route {
  return {
    path,
    canActivate: [consoleAuthGuard],
    canActivateChild: [consoleAuthGuard],
    component: cornice,
    providers: [{ provide: CONSOLE_BASE, useValue: base }],
    children: [
      {
        path: '',
        loadComponent: () => import('./elenco-tenant.page').then((m) => m.ElencoTenantPage),
      },
      {
        path: 'aziende/nuova',
        loadComponent: () => import('./nuova-azienda.page').then((m) => m.NuovaAziendaPage),
      },
      {
        path: 'aziende/:id',
        loadComponent: () => import('./dettaglio-tenant.page').then((m) => m.DettaglioTenantPage),
      },
      {
        path: 'dashboard',
        loadComponent: () => import('./dashboard.page').then((m) => m.DashboardPage),
      },
      {
        path: 'pagamenti',
        loadComponent: () => import('./pagamenti.page').then((m) => m.PagamentiPage),
      },
      { path: 'costi', loadComponent: () => import('./costi.page').then((m) => m.CostiPage) },
      {
        path: 'preventivo',
        loadComponent: () => import('./preventivo-costi.page').then((m) => m.PreventivoCostiPage),
      },
      { path: 'errori', loadComponent: () => import('./errori.page').then((m) => m.ErroriPage) },
      {
        path: 'errori/:fingerprint',
        loadComponent: () => import('./errore-dettaglio.page').then((m) => m.ErroreDettaglioPage),
      },
      // Ritorno dal login: lo completa la guardia, che poi apre la pagina richiesta.
      { path: 'auth/callback', redirectTo: '' },
    ],
  };
}
