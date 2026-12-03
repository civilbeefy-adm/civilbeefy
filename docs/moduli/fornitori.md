# Modulo Fornitori

> Bozza da confermare prima di scrivere il codice. Voce **1.3** di [roadmap.md](../roadmap.md).

**Scopo.** Chi fornisce materiali, noleggi e subappalti.

## Entità e campi
- `name`, `vat_number`, `category` (materiali, noleggi, subappalto, altro), `email`, `phone`, `address`, `notes`

## Ruoli e permessi
`suppliers:read`, `suppliers:write`. La mappatura ruolo → permessi sta in `accesso/Ruolo` e `accesso/Permesso`.

## Schermate
Come clienti: elenco, scheda, modulo.

## Offline
Come clienti.

## Fuori scopo (per ora)
Ordini di acquisto, DURC e documenti del fornitore.

## Note e dipendenze
Copia della struttura di `clienti` senza scelte nuove; revisione in un solo passaggio.

## Fatto quando
Migrazione `V3` con RLS, backend con test di integrazione (incluso «un tenant non vede i dati di un altro»), frontend, tabella Dexie, permessi nel realm, nelle etichette e in `docs/gestione-utenti-e-aziende.md`, tabella dei moduli nel README e `docs/architettura.md`.
