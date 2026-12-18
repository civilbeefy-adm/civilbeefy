import { Routes } from '@angular/router';
import { authGuard } from './core/autenticazione/autenticazione.guard';
import { featureGuard } from './core/abilitazioni/funzionalita.guard';
import { permissionGuard } from './core/profilo/permesso.guard';
import { rotteSegnaposto } from './core/layout/menu.rotte';

export const routes: Routes = [
  {
    path: 'accesso',
    loadComponent: () => import('./features/autenticazione/login.page').then((m) => m.LoginPage),
  },
  {
    // App desktop: indirizzo del server dell'azienda.
    path: 'server',
    loadComponent: () => import('./features/server/server.page').then((m) => m.ServerPage),
  },
  {
    // Informativa su cookie e dati salvati sul dispositivo: consultabile anche senza accesso.
    path: 'privacy',
    loadComponent: () => import('./features/privacy/privacy.page').then((m) => m.PrivacyPage),
  },
  {
    // Download dell'app desktop per Windows: pubblico, per chi deve ancora installarla.
    path: 'app-desktop',
    loadComponent: () =>
      import('./features/desktop/desktop-download.page').then((m) => m.DesktopDownloadPage),
  },
  {
    // Console di piattaforma: login separato (realm degli amministratori), non per i dipendenti.
    path: 'console',
    loadChildren: () => import('./features/console/console.routes').then((m) => m.CONSOLE_ROUTES),
  },
  // Ritorno dal provider di identità: gestito da AutenticazioneService prima del routing.
  { path: 'auth/callback', redirectTo: '' },
  {
    path: '',
    canActivate: [authGuard],
    canActivateChild: [authGuard],
    loadComponent: () => import('./core/layout/shell.component').then((m) => m.ShellComponent),
    children: [
      {
        path: '',
        loadComponent: () =>
          import('./features/dashboard/dashboard.page').then((m) => m.DashboardPage),
      },
      {
        path: 'profilo',
        loadComponent: () => import('./features/profilo/profilo.page').then((m) => m.ProfiloPage),
      },
      {
        path: 'cantieri',
        canActivate: [permissionGuard('cantieri-elenco:view')],
        loadComponent: () =>
          import('./features/cantieri/cantieri.page').then((m) => m.CantieriPage),
      },
      {
        path: 'cantieri/:id',
        canActivate: [permissionGuard('cantieri-elenco:view')],
        loadComponent: () =>
          import('./features/cantieri/cantiere-scheda.page').then((m) => m.CantiereSchedaPage),
      },
      {
        path: 'utenti',
        canActivate: [permissionGuard('users:manage')],
        loadComponent: () => import('./features/utenti/utenti.page').then((m) => m.UtentiPage),
      },
      {
        path: 'utenti/permessi',
        canActivate: [permissionGuard('roles:manage')],
        loadComponent: () => import('./features/ruoli/ruoli.page').then((m) => m.RuoliPage),
      },
      {
        path: 'notifiche',
        loadComponent: () =>
          import('./features/notifiche/notifiche.page').then((m) => m.NotifichePage),
      },
      {
        path: 'notifiche/:id',
        loadComponent: () =>
          import('./features/notifiche/dettaglio-notifica.page').then(
            (m) => m.DettaglioNotificaPage,
          ),
      },
      {
        path: 'comunicazioni',
        canActivate: [permissionGuard('notifications:send')],
        loadComponent: () =>
          import('./features/comunicazioni/comunicazioni.page').then((m) => m.ComunicazioniPage),
      },
      {
        path: 'comunicazioni/:id',
        canActivate: [permissionGuard('notifications:send')],
        loadComponent: () =>
          import('./features/comunicazioni/riepilogo-comunicazione.page').then(
            (m) => m.RiepilogoComunicazionePage,
          ),
      },
      {
        path: 'assistente',
        canActivate: [permissionGuard('assistant:use'), featureGuard('aiAssistant')],
        loadComponent: () =>
          import('./features/assistente/assistente.component').then((m) => m.AssistenteComponent),
      },
      {
        path: 'gantt',
        canActivate: [permissionGuard('gantt-diagramma:view')],
        loadComponent: () => import('./features/gantt/gantt.page').then((m) => m.GanttPage),
      },
      {
        path: 'gantt/confronto',
        canActivate: [permissionGuard('gantt-confronto:view')],
        data: { modo: 'confronto' },
        loadComponent: () => import('./features/gantt/gantt.page').then((m) => m.GanttPage),
      },
      {
        path: 'gantt/wbs',
        canActivate: [permissionGuard('gantt-wbs:view')],
        data: { modo: 'wbs' },
        loadComponent: () => import('./features/gantt/gantt.page').then((m) => m.GanttPage),
      },
      {
        path: 'maestranze/elenco',
        canActivate: [permissionGuard('maestranze-elenco:view')],
        loadComponent: () =>
          import('./features/maestranze/personale.page').then((m) => m.PersonalePage),
        // Scheda della persona nel pannello laterale (voce 4.6b): la pagina legge l'id, nessun componente figlio.
        children: [{ path: ':id', children: [] }],
      },
      {
        path: 'maestranze/squadre',
        canActivate: [
          permissionGuard(
            'maestranze-elenco:view',
            'maestranze-ore:view',
            'maestranze-squadra:view',
            'maestranze-personale:view',
          ),
        ],
        loadComponent: () =>
          import('./features/maestranze/gestione-squadre.page').then((m) => m.GestioneSquadrePage),
      },
      // «Le mie ore», «La mia squadra» e «Personale della ditta» sono dentro Gestione squadre (voce 1.12r).
      {
        path: 'maestranze/costo-settimana',
        canActivate: [permissionGuard('maestranze-elenco:view')],
        loadComponent: () =>
          import('./features/maestranze/costo-settimana.page').then((m) => m.CostoSettimanaPage),
      },
      { path: 'maestranze/ore', redirectTo: 'maestranze/squadre' },
      { path: 'maestranze/squadra', redirectTo: 'maestranze/squadre' },
      { path: 'maestranze/personale', redirectTo: 'maestranze/squadre' },
      {
        path: 'maestranze/subappalto',
        canActivate: [permissionGuard('maestranze-subappalto:view')],
        loadComponent: () =>
          import('./features/maestranze/ore-cantiere.page').then((m) => m.OreCantierePage),
      },
      {
        path: 'rapportini/giorno',
        canActivate: [permissionGuard('rapportini-giorno:view')],
        loadComponent: () =>
          import('./features/rapportini/rapportino-giorno.page').then(
            (m) => m.RapportinoGiornoPage,
          ),
      },
      {
        path: 'rapportini/lista',
        canActivate: [permissionGuard('rapportini-lista:view')],
        loadComponent: () =>
          import('./features/rapportini/lista-da-fare.page').then((m) => m.ListaDaFarePage),
      },
      {
        path: 'rapportini/archivio',
        canActivate: [permissionGuard('rapportini-archivio:view')],
        loadComponent: () =>
          import('./features/rapportini/archivio-rapportini.page').then(
            (m) => m.ArchivioRapportiniPage,
          ),
      },
      {
        path: 'fornitori/indagine',
        canActivate: [permissionGuard('fornitori-indagine:view')],
        loadComponent: () =>
          import('./features/fornitori/indagine.page').then((m) => m.IndagineMercatoPage),
      },
      {
        path: 'fornitori/offerte',
        canActivate: [permissionGuard('fornitori-offerte:view')],
        loadComponent: () =>
          import('./features/fornitori/offerte.page').then((m) => m.RichiesteOffertaPage),
      },
      {
        path: 'fornitori/fatture',
        canActivate: [permissionGuard('fornitori-fatture:view')],
        loadComponent: () =>
          import('./features/fornitori/fatture.page').then((m) => m.FattureManutenzionePage),
      },
      {
        path: 'materiali/elenco',
        canActivate: [permissionGuard('materiali-elenco:view')],
        loadComponent: () =>
          import('./features/materiali/elenco-materiali.page').then((m) => m.ElencoMaterialiPage),
      },
      {
        path: 'materiali/ddt',
        canActivate: [permissionGuard('materiali-ddt:view')],
        loadComponent: () => import('./features/materiali/ddt.page').then((m) => m.DdtPage),
        // Scheda del DDT nel pannello laterale (voce 4.6c): la pagina legge l'id, nessun componente figlio.
        children: [{ path: ':id', children: [] }],
      },
      {
        path: 'materiali/carica-ddt',
        canActivate: [permissionGuard('materiali-carica-ddt:view')],
        loadComponent: () =>
          import('./features/materiali/carica-ddt.page').then((m) => m.CaricaDdtPage),
      },
      {
        path: 'materiali/carica-ddt/:id',
        canActivate: [permissionGuard('materiali-carica-ddt:view')],
        loadComponent: () =>
          import('./features/materiali/ddt-scheda.page').then((m) => m.DdtSchedaPage),
      },
      {
        path: 'materiali/usato',
        canActivate: [permissionGuard('materiali-usato:view')],
        loadComponent: () =>
          import('./features/materiali/materiale-usato.page').then((m) => m.MaterialeUsatoPage),
      },
      {
        path: 'contabilita/costi',
        canActivate: [permissionGuard('contabilita-costi:view')],
        loadComponent: () =>
          import('./features/contabilita/costi-industriali.page').then(
            (m) => m.CostiIndustrialiPage,
          ),
      },
      {
        path: 'contabilita/passiva',
        canActivate: [permissionGuard('contabilita-passiva:view')],
        loadComponent: () =>
          import('./features/contabilita/passiva.page').then((m) => m.PassivaPage),
      },
      {
        path: 'contabilita/attiva',
        canActivate: [permissionGuard('contabilita-attiva:view')],
        loadComponent: () => import('./features/contabilita/attiva.page').then((m) => m.AttivaPage),
      },
      {
        path: 'contabilita/situazione',
        canActivate: [permissionGuard('contabilita-situazione:view')],
        loadComponent: () =>
          import('./features/contabilita/situazione.page').then((m) => m.SituazionePage),
      },
      {
        path: 'attrezzature/parco',
        canActivate: [permissionGuard('attrezzature-parco:view')],
        data: { modo: 'parco' },
        loadComponent: () =>
          import('./features/attrezzature/attrezzature.page').then((m) => m.AttrezzaturePage),
        // Dettaglio nel pannello laterale (voce 4.6a): la pagina legge l'id, nessun componente figlio.
        children: [{ path: ':id', children: [] }],
      },
      {
        path: 'attrezzature/inventario',
        canActivate: [permissionGuard('attrezzature-inventario:view')],
        data: { modo: 'inventario' },
        loadComponent: () =>
          import('./features/attrezzature/attrezzature.page').then((m) => m.AttrezzaturePage),
      },
      {
        path: 'attrezzature/noleggi',
        canActivate: [permissionGuard('attrezzature-noleggi:view')],
        data: { modo: 'noleggi' },
        loadComponent: () =>
          import('./features/attrezzature/attrezzature.page').then((m) => m.AttrezzaturePage),
      },
      {
        path: 'attrezzature/ore',
        canActivate: [permissionGuard('attrezzature-ore:view')],
        loadComponent: () =>
          import('./features/attrezzature/ore-attrezzature.page').then(
            (m) => m.OreAttrezzaturePage,
          ),
      },
      {
        path: 'attrezzature/gasolio',
        canActivate: [permissionGuard('attrezzature-gasolio:view')],
        loadComponent: () =>
          import('./features/attrezzature/gasolio.page').then((m) => m.GasolioPage),
      },
      {
        path: 'attrezzature/segnalazioni',
        canActivate: [permissionGuard('attrezzature-segnalazioni:view')],
        loadComponent: () =>
          import('./features/attrezzature/segnalazioni.page').then((m) => m.SegnalazioniPage),
      },
      // Voci di menu senza modulo (pagina «In arrivo»), generate da core/layout/menu.config.ts.
      ...rotteSegnaposto(),
    ],
  },
  { path: '**', redirectTo: '' },
];
