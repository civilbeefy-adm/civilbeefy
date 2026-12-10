# ADR 0045 — L'email è il nome di accesso: nessun conflitto di username tra aziende

- **Stato**: accettata (voce 2.12 della roadmap)
- **Data**: 2026-12-10

## Contesto
Tutte le aziende stanno nello stesso realm Keycloak `civil-beefy` e lo username di Keycloak è unico per realm:
non esiste un'impostazione per renderlo unico per azienda. Con lo username generato da nome e cognome
(`mario.rossi`) due aziende con una persona omonima non potevano avere entrambe l'utente. L'appartenenza
all'azienda è già l'attributo `tenant_id`, ma Keycloak controlla l'unicità solo su username (ed email).

## Decisione
1. **Lo username di Keycloak è l'email** (`registrationEmailAsUsername: true`, minuscola). L'email è unica nel
   realm (`duplicateEmailsAllowed: false`), quindi due aziende possono avere due «Mario Rossi» con email diverse.
2. **Il login è con l'email.** Nome e cognome restano `firstName` e `lastName`: sono ciò che l'app mostra
   (nel token `name`) e possono ripetersi tra aziende. Non esiste più un campo «nome utente» da inserire.
3. **API**: `username` esce dagli input di invito (`POST /api/users`) e di creazione dalla console
   (`POST /api/platform/tenants/{id}/users`); un client installato che lo manda ancora non si rompe (campo
   ignorato). Nelle risposte `username` c'è ancora e vale l'email per i nuovi utenti. Il primo amministratore
   di una nuova azienda non ha più `<slug>.admin`: usa l'email del contatto principale.
4. **`keycloak-setup.sh`** applica l'impostazione anche ai realm già esistenti (il realm si importa solo la prima
   volta). Gli utenti già creati non si migrano: la loro email funziona già come login
   (`loginWithEmailAllowed`) e il vecchio username continua a valere.

## Conseguenze
- La stessa email non può stare in due aziende (consulenti e commercialisti): serve un indirizzo diverso per
  azienda, per esempio un alias `nome+azienda@…`. Se serviranno identità con più appartenenze, sarà un'altra
  decisione (un'identità, più aziende, scelta dopo il login).
- L'email già usata da un'altra azienda dà «Email già in uso», senza dire dove (nessuna fuga di dati tra aziende).
- Cambiare email cambia il nome di accesso.
- Un dipendente senza email non può accedere: l'email è obbligatoria all'invito.
- Resta nel contratto del suggerimento di importazione (`SuggerimentoMappatura.username`) un campo che il
  frontend ignora: si toglie quando si cambia quel contratto.

## Alternative scartate
- **Username con suffisso azienda** (`mario.rossi@acme`): serve chiedere l'azienda al login e aggiungere il
  suffisso in ogni punto di accesso (web, desktop, Android).
- **Un realm per azienda**: risolve alla radice ma moltiplica client, SMTP e configurazione; contro il modello a realm unico.
