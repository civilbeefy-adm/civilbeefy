# Modulo Assegnazioni

> Bozza da confermare prima di scrivere il codice. Voce **1.6** di [roadmap.md](../roadmap.md).

**Scopo.** Quali risorse lavorano su quale commessa e in quali giorni.

## Entità e campi
- `job_id`, `resource_id`, `date_from`, `date_to`, `notes`

## Ruoli e permessi
`assignments:read`, `assignments:write`. La mappatura ruolo → permessi sta in `accesso/Ruolo` e `accesso/Permesso`.

## Schermate
Calendario o elenco per commessa e per risorsa, modulo; avviso se una risorsa è assegnata due volte nello stesso giorno.

## Offline
Come clienti.

## Fuori scopo (per ora)
Pianificazione automatica, ferie e assenze.

## Note e dipendenze
Dipende da `risorse` e `commesse`.

## Fatto quando
Migrazione `V6` con RLS, backend con test di integrazione (incluso «un tenant non vede i dati di un altro»), frontend, tabella Dexie, permessi nel realm, nelle etichette e in `docs/gestione-utenti-e-aziende.md`, tabella dei moduli nel README e `docs/architettura.md`.
