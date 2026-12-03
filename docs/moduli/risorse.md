# Modulo Risorse (personale e mezzi)

> Bozza da confermare prima di scrivere il codice. Voce **1.4** di [roadmap.md](../roadmap.md).

**Scopo.** Le persone e i mezzi che lavorano in cantiere: operai, capisquadra, escavatori, furgoni.

## Entità e campi
- `kind` (persona o mezzo), `name`, `role` o `type`, `hourly_cost` (costo orario, riservato), `active`, per le persone il collegamento facoltativo all'utente (`user_sub`)

## Ruoli e permessi
`resources:read`, `resources:write`, e permesso separato per vedere il costo orario (`resources:cost`). La mappatura ruolo → permessi sta in `accesso/Ruolo` e `accesso/Permesso`.

## Schermate
Elenco con filtro persona/mezzo, scheda, modulo.

## Offline
Come clienti; il costo orario sta in locale solo se l'utente ha il permesso.

## Fuori scopo (per ora)
Presenze con timbratura, scadenze di formazione e idoneità.

## Note e dipendenze
Dati personali e riservati del personale: da rivedere con `/security-review`; il costo orario non deve comparire a chi non ha il permesso, né nelle risposte API né nella copia offline.

## Fatto quando
Migrazione `V4` con RLS, backend con test di integrazione (incluso «un tenant non vede i dati di un altro»), frontend, tabella Dexie, permessi nel realm, nelle etichette e in `docs/gestione-utenti-e-aziende.md`, tabella dei moduli nel README e `docs/architettura.md`.
