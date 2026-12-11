import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AutenticazioneService } from '../../core/autenticazione/autenticazione.service';
import { LogoutService } from '../../core/autenticazione/logout.service';
import { ConfigurazioneAppService } from '../../core/configurazione/configurazione-app';
import { DatiLocaliService } from '../../core/privacy/dati-locali.service';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { ProfiloPage } from './profilo.page';

describe('ProfiloPage', () => {
  const passkeyUrl = 'https://login.example/realms/civil-beefy/account/account-security/signing-in';

  function render(): HTMLElement {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: ProfiloService,
          useValue: {
            me: signal({
              username: 'operatore.demo',
              name: 'Oscar Operatore',
              email: null,
              tenant: null,
              roles: [],
              permissions: [],
            }),
            load: () => Promise.resolve(null),
          },
        },
        {
          provide: AutenticazioneService,
          useValue: {
            accountUrl: () => 'https://login.example/realms/civil-beefy/account',
            passkeyUrl: () => passkeyUrl,
          },
        },
        { provide: ConfigurazioneAppService, useValue: { desktop: false, serverUrl: null } },
        { provide: LogoutService, useValue: { logout: () => Promise.resolve() } },
        { provide: DatiLocaliService, useValue: { clear: () => Promise.resolve() } },
      ],
    });
    const fixture = TestBed.createComponent(ProfiloPage);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('offre il link «Aggiungi una passkey» alla pagina Accesso e sicurezza, accanto a quello dell’account', () => {
    const page = render();

    const link = page.querySelector<HTMLAnchorElement>('[data-testid="add-passkey"]');
    expect(link?.textContent?.trim()).toBe('Aggiungi una passkey');
    expect(link?.getAttribute('href')).toBe(passkeyUrl);
    expect(link?.getAttribute('rel')).toBe('noopener');
  });
});
