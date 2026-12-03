# Modulo Costi di manodopera

> Bozza da confermare prima di scrivere il codice. Voce **1.10** di [roadmap.md](../roadmap.md).

**Scopo.** Il costo del lavoro per commessa: ore approvate per costo orario della risorsa.

## Entità e campi
- Nessuna tabella obbligatoria al primo passo: calcolo dalle ore approvate e da `resources.hourly_cost`; eventuale tabella dei costi congelati a fine mese

## Ruoli e permessi
`labour-costs:read` (solo amministratori). La mappatura ruolo → permessi sta in `accesso/Ruolo` e `accesso/Permesso`.

## Schermate
Costo per commessa e per lavorazione, confronto con il budget della commessa.

## Offline
Solo online.

## Fuori scopo (per ora)
Contabilità generale, fatturazione.

## Note e dipendenze
Dato riservato: `/security-review`; il permesso non va dato al ruolo operator.

## Fatto quando
Migrazione `V9` con RLS, backend con test di integrazione (incluso «un tenant non vede i dati di un altro»), frontend, tabella Dexie, permessi nel realm, nelle etichette e in `docs/gestione-utenti-e-aziende.md`, tabella dei moduli nel README e `docs/architettura.md`.
