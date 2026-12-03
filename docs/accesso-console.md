# Accesso alla console di piattaforma

Guida rapida per entrare in `https://<dominio>/console` la prima volta e nei giorni successivi.
Il quadro completo (protezioni, uso, registro operazioni) è in
[console-piattaforma.md](console-piattaforma.md).

La console è riservata a chi gestisce il servizio. Si entra con un utente del realm Keycloak
**`piattaforma`** che ha il ruolo **`platform-admin`**. Dopo un'installazione pulita non esiste
nessun utente: il primo si crea a mano in Keycloak, una volta sola.

## Cosa serve

- L'indirizzo dell'applicazione (variabile `APP_DOMAIN`), ad esempio `civilbeefy.duckdns.org`.
- L'utente `admin` di Keycloak e la sua password (`KEYCLOAK_ADMIN` e `KEYCLOAK_ADMIN_PASSWORD`
  nel `.env` della macchina).
- Un telefono con un'app OTP (Google Authenticator, Microsoft Authenticator o simili).

## 1. Crea il tuo utente (solo la prima volta)

1. Leggi la password dell'admin di Keycloak, in SSH sulla macchina:

   ```bash
   grep KEYCLOAK_ADMIN_PASSWORD /opt/civilbeefy/.env
   ```

2. Apri `https://<dominio>/sso/admin` ed entra con l'utente `admin` e quella password.
3. In alto a sinistra scegli il realm **piattaforma**. Non `civil-beefy` e non `master`.
4. **Users → Add user**: nome utente, email, nome e cognome → **Create**.
5. **Role mapping → Assign role → Filter by realm roles** → `platform-admin` → **Assign**.
6. **Credentials → Set password**: una password provvisoria, con **Temporary** attivo.

## 2. Primo accesso alla console

1. Apri `https://<dominio>/console`.
2. Entra con l'utente creato e la password provvisoria.
3. Keycloak chiede di scegliere una **nuova password** di almeno 14 caratteri.
4. Keycloak mostra un **QR code**: inquadralo con l'app OTP e inserisci il codice a 6 cifre.

Da questo momento ogni accesso richiede password e codice OTP.

## Accessi successivi

Apri `https://<dominio>/console`, inserisci utente, password e codice OTP.
La sessione scade dopo 15 minuti di inattività e comunque dopo 8 ore. Dopo 5 tentativi falliti
l'utente viene bloccato per un po'.

## Altri amministratori

Ripeti i passi 3–6 della sezione «Crea il tuo utente» per ognuno: ogni persona ha il proprio
utente e il proprio OTP.

## Se qualcosa non funziona

| Sintomo | Causa e soluzione |
|---------|-------------------|
| La console risponde 401 o 403 dopo il login | All'utente manca il ruolo `platform-admin` nel realm `piattaforma` (passo 5), oppure è stato creato in un altro realm. |
| «Invalid parameter: redirect_uri» | `APP_DOMAIN` nel `.env` della macchina è diverso dall'indirizzo che stai aprendo. |
| Ho perso il telefono con l'OTP | Da `/sso/admin`, realm `piattaforma` → **Users** → l'utente → **Credentials**: elimina l'OTP; al prossimo accesso Keycloak ne chiede uno nuovo. |
| Ho dimenticato la password | Stessa pagina: **Credentials → Reset password**, con **Temporary** attivo. |
| Non entro nemmeno in `/sso/admin` | Se è impostata `ADMIN_ALLOWED_IPS` nel `.env`, console e login degli amministratori rispondono solo da quegli indirizzi. |
| `/sso/admin` non risponde | Controlla Keycloak sulla macchina: `cd /opt/civilbeefy && docker compose ps` e `docker compose logs --tail=80 keycloak`. |

L'utente `admin` del realm `master` **non va eliminato**: lo usa il servizio `keycloak-setup`.
