import { Injectable, computed, inject, signal } from '@angular/core';
import { User, UserManager, WebStorageStateStore } from 'oidc-client-ts';
import { ConfigurazioneAppService } from '../configurazione/configurazione-app';
import { ownerFromAccessToken } from '../privacy/dati-locali.service';

/** Percorso (relativo al base href) su cui il provider OIDC rimanda dopo il login. */
export const AUTH_CALLBACK_PATH = 'auth/callback';

/**
 * Autenticazione OIDC (Authorization Code + PKCE) verso Keycloak o un altro provider compatibile.
 *
 * - Il token resta in sessionStorage (chiusa la scheda serve un nuovo login, con SSO immediato).
 * - Il rinnovo è automatico con il refresh token.
 * - L'app usa solo claim standard più `tenant_id` e `roles`: nessuna dipendenza da API di Keycloak.
 */
@Injectable({ providedIn: 'root' })
export class AutenticazioneService {
  private readonly appConfig = inject(ConfigurazioneAppService);
  private manager: UserManager | null = null;
  private readonly user = signal<User | null>(null);

  readonly isAuthenticated = computed(() => {
    const user = this.user();
    return !!user && !user.expired;
  });

  /** Inizializza il client OIDC e completa il login se l'URL è quello di ritorno dal provider. */
  async init(): Promise<void> {
    const { authority, clientId } = this.appConfig.config.auth;
    const base = new URL(document.baseURI);
    this.manager = new UserManager({
      authority,
      client_id: clientId,
      redirect_uri: new URL(AUTH_CALLBACK_PATH, base).href,
      post_logout_redirect_uri: base.href,
      response_type: 'code',
      scope: 'openid profile email',
      automaticSilentRenew: true,
      userStore: new WebStorageStateStore({ store: window.sessionStorage }),
    });
    this.manager.events.addUserLoaded((user) => this.user.set(user));
    this.manager.events.addUserUnloaded(() => this.user.set(null));
    this.manager.events.addAccessTokenExpired(() => this.user.set(null));

    if (window.location.pathname === new URL(AUTH_CALLBACK_PATH, base).pathname) {
      let target = base.pathname;
      try {
        const user = await this.manager.signinRedirectCallback();
        this.user.set(user);
        target = typeof user.state === 'string' ? user.state : base.pathname;
      } catch (error) {
        console.error('Login non completato', error);
      }
      // Toglie code e state dall'URL prima che parta il router.
      window.history.replaceState({}, '', target);
      return;
    }

    const user = await this.manager.getUser();
    this.user.set(user && !user.expired ? user : null);
  }

  /** Avvia il login sul provider; dopo il ritorno l'utente arriva su `returnUrl`. */
  async login(returnUrl = '/'): Promise<void> {
    await this.requireManager().signinRedirect({ state: returnUrl });
  }

  async logout(): Promise<void> {
    await this.requireManager().signoutRedirect();
  }

  /**
   * Rinnova il token con il refresh token. Serve alla sincronizzazione: dopo un periodo offline il
   * rinnovo automatico può essere fallito (rete assente) e non si riarma da solo al ritorno della
   * rete, quindi le richieste partirebbero senza token o con uno scaduto (401) per sempre.
   * Restituisce `true` se alla fine c'è una sessione valida.
   */
  async rinnova(): Promise<boolean> {
    try {
      const user = await this.manager?.signinSilent();
      if (user) {
        this.user.set(user);
      }
    } catch {
      // Rete assente o refresh token scaduto: si resta con quello che c'è.
    }
    return this.isAuthenticated();
  }

  /** Proprietario dei dati locali (`tenant_id:sub`), letto dal token senza chiamare il server. */
  ownerKey(): string | null {
    const token = this.accessToken();
    return token ? ownerFromAccessToken(token) : null;
  }

  accessToken(): string | null {
    const user = this.user();
    return user && !user.expired ? user.access_token : null;
  }

  /** Pagina del provider dove l'utente gestisce password, MFA e dati personali. */
  accountUrl(): string {
    return `${this.appConfig.config.auth.authority.replace(/\/$/, '')}/account`;
  }

  /**
   * Pagina «Accesso e sicurezza» dell'account, dove l'utente aggiunge una passkey (facoltativa, voce 5.14):
   * le chiavi pubbliche restano nel provider, le private sul dispositivo dell'utente.
   * Percorso della console account di Keycloak (route senza `#`), verificato sulla 26.8.2: se cambia
   * con un aggiornamento di Keycloak, va corretto solo qui.
   */
  passkeyUrl(): string {
    return `${this.accountUrl()}/account-security/signing-in`;
  }

  private requireManager(): UserManager {
    if (!this.manager) {
      throw new Error('AuthService non inizializzato');
    }
    return this.manager;
  }
}
