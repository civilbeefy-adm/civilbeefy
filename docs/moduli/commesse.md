# Modulo Commesse (cantieri)

> Bozza da confermare prima di scrivere il codice. Voce **1.5** di [roadmap.md](../roadmap.md).

**Scopo.** I lavori dell'impresa: un cantiere per cliente, con stato e date.

## Entità e campi
- `code` (univoco), `name`, `client_id`, `site_address`, `status` (da avviare, in corso, sospesa, chiusa), `start_date`, `end_date`, `budget` (facoltativo), `notes`

## Ruoli e permessi
`jobs:read`, `jobs:write`. La mappatura ruolo → permessi sta in `accesso/Ruolo` e `accesso/Permesso`.

## Schermate
Elenco con filtro per stato, scheda con cliente e riepilogo, modulo.

## Offline
Come clienti; il cliente si legge dalla copia locale.

## Fuori scopo (per ora)
Computo metrico, SAL, sicurezza del cantiere.

## Note e dipendenze
Dipende da `clienti`.

## Fatto quando
Migrazione `V5` con RLS, backend con test di integrazione (incluso «un tenant non vede i dati di un altro»), frontend, tabella Dexie, permessi nel realm, nelle etichette e in `docs/gestione-utenti-e-aziende.md`, tabella dei moduli nel README e `docs/architettura.md`.
