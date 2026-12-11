---
paths:
  - "infra/keycloak/**"
  - "apps/api/src/main/java/**/identita/**"
---

# Keycloak e identità

_Regole caricate solo quando lavori su questi file; le regole generali sono in CLAUDE.md._

- Le modifiche al realm si fanno nel file JSON versionato; non committare mai utenti reali, password reali o segreti di client.
- Il codice dipende solo da claim OIDC neutri (`sub`, `tenant_id`, `roles`, `aud`), mai da API specifiche di Keycloak: il prodotto viene rivenduto e il provider di identità deve restare sostituibile. Unica eccezione: la gestione utenti della console di piattaforma, isolata dietro `AmministrazioneIdentita` (implementazione `KeycloakAmministrazioneIdentita`, ADR 0010).
- Profilazione: in Keycloak si assegnano solo ruoli; la mappatura ruolo → permessi sta in `Ruolo`/`Permesso` (apps/api, modulo `accesso/`). Ogni endpoint dichiara il permesso con `@PreAuthorize("hasAuthority('…')")`. Un nuovo ruolo si aggiunge nel realm, in `Ruolo`, nelle etichette del frontend e nella documentazione.
