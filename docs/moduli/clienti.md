# Modulo Clienti

> Bozza da confermare prima di scrivere il codice. Voce **1.2** di [roadmap.md](../roadmap.md).

**Scopo.** Chi committe i lavori: anagrafica dei clienti dell'impresa (privati, condomìni, imprese, enti).

## Entità e campi
- `name` (ragione sociale o nome), `vat_number` (P.IVA, univoca tra i non cancellati), `tax_code`, `email`, `phone`, `address`, `notes`

## Ruoli e permessi
`clients:read`, `clients:write` (admin e operator scrivono, viewer legge). La mappatura ruolo → permessi sta in `accesso/Ruolo` e `accesso/Permesso`.

## Schermate
Elenco paginato con ricerca e ordinamento (ADR 0014), scheda, modulo di creazione e modifica, cancellazione.

## Offline
Tabella locale, scritture in outbox, conflitti di versione (ADR 0029).

## Fuori scopo (per ora)
Contatti multipli per cliente, fatturazione.

## Note e dipendenze
È la fetta verticale che valida il ricettario di CLAUDE.md: migrazione con `add_sync_columns` ed `enable_tenant_rls`, backend, frontend, offline, test di isolamento tra tenant e `DELETE` ripetuto.

## Fatto quando
Migrazione `V2` con RLS, backend con test di integrazione (incluso «un tenant non vede i dati di un altro»), frontend, tabella Dexie, permessi nel realm, nelle etichette e in `docs/gestione-utenti-e-aziende.md`, tabella dei moduli nel README e `docs/architettura.md`.
