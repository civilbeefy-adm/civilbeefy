# ADR 0026 — Passkey facoltativa per i dipendenti delle aziende

- Stato: accettata
- Data: 2026-11-30

## Contesto

Le password restano il punto debole dell'accesso (riuso, phishing). Le passkey (WebAuthn: chiave
privata sul dispositivo, chiave pubblica nel provider) sono più sicure e più comode, ma obbligarle
escluderebbe chi usa dispositivi condivisi o vecchi, o le WebView che non le supportano. Il provider
di identità è Keycloak 26.8.2 ([ADR 0003](0003-identita-keycloak.md)), che dalla 26.4 supporta le
passkey con *conditional UI*.

## Decisione

- **Opzione, non obbligo.** La password resta sempre valida; nessuna azione richiesta
  (`defaultAction` dei *required actions* WebAuthn invariato) e nessun cambio al flusso browser.
- **Solo il realm `civil-beefy`** (dipendenti): nella policy *WebAuthn Passwordless* si attivano le
  passkey (`webAuthnPolicyPasswordlessPasskeysEnabled`), con verifica utente **obbligatoria**
  (`required`: il dispositivo chiede PIN, biometria o equivalente) e credenziale *resident*
  (`required`, serve per l'accesso senza digitare l'utente). RP ID **vuoto**: è il dominio pubblico
  di Keycloak.
- La pagina di accesso mostra, accanto alla password, la conditional UI (il campo utente propone le
  passkey) e il pulsante «Accedi con Passkey». Il tema `civil-beefy` eredita da `keycloak.v2` e non
  richiede modifiche.
- **Registrazione volontaria** dalla console account di Keycloak (*Sicurezza dell'utente → Impostazioni
  di accesso → Senza password → Passkey*). Nell'app, il profilo ha il link «Aggiungi una passkey» che
  apre quella pagina (`AutenticazioneService.passkeyUrl()`): nessun parametro specifico di Keycloak
  nel codice dell'app.
- **Realm `piattaforma` invariato**: password + OTP obbligatoria (ADR 0010). La passkey vi sarebbe solo
  un'alternativa: se ne parlerà con una decisione a parte.
- Configurazione nel realm versionato **e** in `infra/keycloak/setup/keycloak-setup.sh` (le
  installazioni esistenti non reimportano il realm; lo script è idempotente). `RealmPermessiTest`
  verifica che il realm dei dipendenti le attivi senza imporle e che quello della piattaforma no.
- L'API non cambia: il token ha gli stessi claim neutri (`sub`, `tenant_id`, `roles`, `aud`).
- Privacy: nessun cookie né archivio nuovo; la chiave pubblica sta in Keycloak, la privata resta sul
  dispositivo dell'utente (o nel suo gestore di passkey).

## Verifiche eseguite (Keycloak 26.8.2 locale, Chromium con autenticatore virtuale)

- Registrazione (azione `webauthn-register-passwordless`), poi accesso con passkey senza password
  tramite conditional UI: il client riceve il codice OIDC; `rpId` = host della pagina. L'accesso con
  password continua a funzionare.
- Il tema `civil-beefy` mostra correttamente accesso e registrazione (testi in italiano, stili del
  tema); gli script `webauthnAuthenticate.js` e `passkeysConditionalAuth.js` sono serviti dal tema padre.
- Import del realm da zero e doppia esecuzione di `keycloak-setup.sh`: stessi valori, nessun errore.

## Conseguenze e limiti

- **L'RP ID è il dominio di Keycloak**: cambiare dominio rende inutilizzabili le passkey già
  registrate (resta la password). In produzione Keycloak sta sullo stesso dominio dell'app (`/sso`).
  Non impostare `webAuthnPolicyPasswordlessRpId` salvo necessità.
- **WebView di Tauri non verificabile in questo ambiente.** Il login dell'app è un redirect della
  WebView verso Keycloak, quindi l'RP ID è quello del server, non `tauri.localhost`. Windows
  (WebView2, Windows Hello) è atteso funzionante; Android (WebView di sistema) potrebbe non esporre
  le passkey: in tal caso la pagina mostra l'errore «non supportate» solo al clic e la password
  resta disponibile. Da provare a mano su un dispositivo reale (vedi `infra/keycloak/README.md`).
- Perdita del dispositivo: l'utente accede con la password; un amministratore può rimuovere le
  passkey di un utente da Keycloak (*Users → Credentials*).
- Disattivare la funzione per un'installazione: spegnere la policy nel realm **e** togliere il
  blocco dallo script, che altrimenti la riattiva a ogni avvio dei servizi.

## Alternative scartate

- **Passkey obbligatoria**: esclude dispositivi condivisi e WebView non compatibili; contraria alla scelta dell'utente.
- **Azione `kc_action` dal profilo (registrazione dentro l'app)**: parametro specifico di Keycloak nel codice dell'app, contro la regola dei claim neutri; il link alla console account basta.
- **Passkey anche per `piattaforma`**: cambia il modello di sicurezza degli amministratori (OTP obbligatoria): decisione separata.
