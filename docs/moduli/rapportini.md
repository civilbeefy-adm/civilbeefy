# Modulo Rapportini

> Bozza da confermare prima di scrivere il codice. Voce **1.8** di [roadmap.md](../roadmap.md).

**Scopo.** Il resoconto giornaliero del cantiere: chi ha lavorato, per quante ore, su quali lavorazioni, con quali materiali.

## Entità e campi
- Rapportino: `job_id`, `date`, `author_sub`, `weather`, `notes`, `status` (bozza, inviato, approvato)
- Righe ore: `report_id`, `resource_id`, `work_item_id`, `hours`
- Materiali: `report_id`, `description`, `quantity`, `unit`, `supplier_id` (facoltativo)

## Ruoli e permessi
`reports:read`, `reports:write`, `reports:approve`; ognuno vede i propri, chi approva vede tutti. La mappatura ruolo → permessi sta in `accesso/Ruolo` e `accesso/Permesso`.

## Schermate
Compilazione da telefono in cantiere, anche senza rete; elenco per data e commessa; approvazione.

## Offline
È il modulo che deve funzionare offline: bozze locali, invio in outbox, foto come allegati (ADR 0016).

## Fuori scopo (per ora)
Firma digitale, geolocalizzazione.

## Note e dipendenze
Dipende da `commesse`, `lavorazioni`, `risorse`. Ore del personale: dati riservati, `/security-review`.

## Fatto quando
Migrazione `V8` con RLS, backend con test di integrazione (incluso «un tenant non vede i dati di un altro»), frontend, tabella Dexie, permessi nel realm, nelle etichette e in `docs/gestione-utenti-e-aziende.md`, tabella dei moduli nel README e `docs/architettura.md`.
