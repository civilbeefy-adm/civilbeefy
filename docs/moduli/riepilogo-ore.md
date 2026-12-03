# Modulo Riepilogo ore

> Bozza da confermare prima di scrivere il codice. Voce **1.9** di [roadmap.md](../roadmap.md).

**Scopo.** Report delle ore per commessa, lavorazione e risorsa in un periodo, calcolato dai rapportini approvati.

## Entità e campi
- Nessuna tabella: vista di sola lettura (query aggregate) e PDF (ADR 0015)

## Ruoli e permessi
`hours:read`. La mappatura ruolo → permessi sta in `accesso/Ruolo` e `accesso/Permesso`.

## Schermate
Filtri per periodo, commessa e risorsa; tabella e totali; esportazione PDF.

## Offline
Solo online.

## Fuori scopo (per ora)
Buste paga, esportazione verso paghe.

## Note e dipendenze
Dipende da `rapportini`.

## Fatto quando
Nessuna migrazione, backend con test di integrazione (incluso «un tenant non vede i dati di un altro»), frontend, tabella Dexie, permessi nel realm, nelle etichette e in `docs/gestione-utenti-e-aziende.md`, tabella dei moduli nel README e `docs/architettura.md`.
