import { Routes } from '@angular/router';
import { consoleAuthGuard } from './console.guard';
import { ConsoleShellComponent, ConsoleUnavailablePage } from './console-shell.component';

/** Console di piattaforma: indipendente dal login e dalla cornice dell'app delle aziende. */
export const CONSOLE_ROUTES: Routes = [
  { path: 'non-disponibile', component: ConsoleUnavailablePage },
  {
    path: '',
    canActivate: [consoleAuthGuard],
    canActivateChild: [consoleAuthGuard],
    component: ConsoleShellComponent,
    children: [
      { path: '', loadComponent: () => import('./elenco-tenant.page').then((m) => m.ElencoTenantPage) },
      {
        path: 'aziende/nuova',
        loadComponent: () => import('./nuova-azienda.page').then((m) => m.NuovaAziendaPage),
      },
      {
        path: 'aziende/:id',
        loadComponent: () => import('./dettaglio-tenant.page').then((m) => m.DettaglioTenantPage),
      },
      { path: 'dashboard', loadComponent: () => import('./dashboard.page').then((m) => m.DashboardPage) },
      { path: 'costi', loadComponent: () => import('./costi.page').then((m) => m.CostiPage) },
      { path: 'errori', loadComponent: () => import('./errori.page').then((m) => m.ErroriPage) },
      {
        path: 'errori/:fingerprint',
        loadComponent: () => import('./errore-dettaglio.page').then((m) => m.ErroreDettaglioPage),
      },
      // Ritorno dal login: lo completa la guardia, che poi apre la pagina richiesta.
      { path: 'auth/callback', redirectTo: '' },
    ],
  },
];
