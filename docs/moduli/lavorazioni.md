# Modulo Lavorazioni

> Bozza da confermare prima di scrivere il codice. Voce **1.7** di [roadmap.md](../roadmap.md).

**Scopo.** Le voci di lavoro di una commessa (scavo, getto, intonaco…): servono a imputare ore e materiali.

## Entità e campi
- `job_id`, `code`, `description`, `unit` (a corpo, mq, mc, ore…), `planned_quantity` (facoltativa)

## Ruoli e permessi
`work_items:read`, `work_items:write`. La mappatura ruolo → permessi sta in `accesso/Ruolo` e `accesso/Permesso`.

## Schermate
Elenco per commessa, modulo.

## Offline
Come clienti.

## Fuori scopo (per ora)
Prezzi e contabilità lavori.

## Note e dipendenze
Dipende da `commesse`.

## Fatto quando
Migrazione `V7` con RLS, backend con test di integrazione (incluso «un tenant non vede i dati di un altro»), frontend, tabella Dexie, permessi nel realm, nelle etichette e in `docs/gestione-utenti-e-aziende.md`, tabella dei moduli nel README e `docs/architettura.md`.
