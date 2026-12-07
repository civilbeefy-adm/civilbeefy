# Modulo Gantt (cronoprogramma del cantiere)

> Stato: bozza. Voce **1.10** di [roadmap.md](../roadmap.md).

**Scopo.** Chi pianifica un cantiere (direzione, ufficio tecnico, capocantiere) vede il diagramma di Gantt delle sue
attività e le aggiunge, modifica, sposta ed elimina, anche offline.

## Entità e campi
Tabella `site_tasks` (RLS, colonne di sincronizzazione), una riga per attività di un cantiere (`sites`):
`site_id`, `name`, `start_date`, `end_date` (inclusa, mai prima dell'inizio), `progress` (0–100), `depends_on`
(JSONB: id delle attività precedenti, vincolo fine-inizio), `notes`. Il cantiere di un'attività non cambia.

Regole del server: le precedenti devono essere attività non cancellate dello stesso cantiere; non si dipende da sé
stessi né si chiude un ciclo diretto (A dipende da B e B da A): `422`.

## Ruoli e permessi
Nessun permesso nuovo: le voci `gantt-diagramma:view` (consulta) e `gantt-diagramma:edit` (crea, modifica, elimina)
esistono già in `VociMenu`. Le attività seguono l'**ambito dei cantieri** (`AmbitoCantieri`): chi vede solo i cantieri
«assegnati» vede e modifica solo il Gantt di quelli; un cantiere fuori ambito risponde `404`.

## Schermate
`/gantt?cantiere=<id>`: scelta del cantiere, scala del tempo (settimane, mesi, trimestri), diagramma con tabella
(attività, durata, avanzamento) e frecce delle dipendenze. Una barra si trascina per spostarla e si ridimensiona per
cambiare inizio o fine; un clic apre il dialogo (nome, date, avanzamento, «inizia dopo», note, elimina con conferma).
Libreria: `@worktile/gantt` (MIT), tema mappato sulle variabili `--mat-sys-*`.

## Offline
Tabella Dexie `site_tasks` (cancellata all'uscita). Letture dal server o dalla copia locale; scritture dalla outbox
(`PUT`/`DELETE /api/site-tasks/{id}`), idempotenti. L'ultima scrittura vince.

## Fuori scope (per ora)
Confronto con la baseline e WBS (voci `gantt-confronto`, `gantt-wbs`, restano «In arrivo»), gruppi e sottoattività,
creazione delle dipendenze trascinando le barre, calendario lavorativo (festivi, weekend), percorso critico, stampa,
pull incrementale da `sync/changes`, collegamento con costi e rapportini.

## Note e dipendenze
Dipende da Cantieri (1.9). Nessun dato riservato oltre a quelli del cantiere.

## Fatto quando
Migrazione V11 con RLS, backend con test (isolamento, ambito, permessi, dipendenze, `DELETE` ripetuto), frontend con
Dexie, documentazione.
