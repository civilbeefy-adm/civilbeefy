import { registerLocaleData } from '@angular/common';
import localeIt from '@angular/common/locales/it';
import {
  ApplicationConfig,
  LOCALE_ID,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideRouter, withComponentInputBinding, withViewTransitions } from '@angular/router';
import { MAT_FORM_FIELD_DEFAULT_OPTIONS } from '@angular/material/form-field';
import { MatIconRegistry } from '@angular/material/icon';
import { routes } from './app.routes';
import { authInterceptor } from './core/autenticazione/autenticazione.interceptor';
import { AutenticazioneService } from './core/autenticazione/autenticazione.service';
import { ConfigurazioneAppService } from './core/configurazione/configurazione-app';
import { BrandingService } from './core/branding/branding.service';
import { DatiLocaliService } from './core/privacy/dati-locali.service';

// Date e numeri in italiano.
registerLocaleData(localeIt);

export const appConfig: ApplicationConfig = {
  providers: [
    { provide: LOCALE_ID, useValue: 'it' },
    provideBrowserGlobalErrorListeners(),
    // Campi con solo il contorno in tutta l'app: più leggeri dei campi pieni grigi.
    { provide: MAT_FORM_FIELD_DEFAULT_OPTIONS, useValue: { appearance: 'outline' } },
    // Prima del routing: configurazione dell'installazione, poi sessione OIDC.
    provideAppInitializer(async () => {
      // inject() va chiamato prima del primo await: dopo si è fuori dal contesto di injection.
      const config = inject(ConfigurazioneAppService);
      const auth = inject(AutenticazioneService);
      const branding = inject(BrandingService);
      const localData = inject(DatiLocaliService);
      // Icone Material Symbols (incluse nell'app, non scaricate da Google).
      inject(MatIconRegistry).setDefaultFontSetClass('material-symbols-outlined');
      // Nell'app desktop non ancora collegata a un server la configurazione manca:
      // authGuard porta alla pagina /server.
      const loaded = await config.load();
      branding.apply(loaded?.branding);
      if (loaded) {
        await auth.init();
        // I dati offline sul dispositivo appartengono a un solo utente: se è cambiato, si cancellano
        // prima che qualsiasi pagina li mostri.
        const owner = auth.ownerKey();
        if (owner) {
          await localData.claim(owner);
        }
      }
    }),
    provideRouter(
      routes,
      withComponentInputBinding(),
      // Transizioni tra le pagine (voce 4.10): dove il browser non le supporta il router naviga
      // come prima. Con «riduci movimento» la transizione si salta: la pagina cambia di colpo.
      withViewTransitions({
        onViewTransitionCreated: ({ transition }) => {
          if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            transition.skipTransition();
          }
        },
      }),
    ),
    provideHttpClient(withInterceptors([authInterceptor])),
  ],
};
