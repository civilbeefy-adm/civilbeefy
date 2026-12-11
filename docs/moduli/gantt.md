# Modulo Gantt (cronoprogramma del cantiere)

> Stato: implementato (voci ✅ in roadmap). Voci **1.10** (base), **1.10b** (struttura), **1.10c** (pianificazione) e **1.10d** (controllo) di [roadmap.md](../roadmap.md).

**Scopo.** Chi pianifica un cantiere (direzione, ufficio tecnico, capocantiere) vede il diagramma di Gantt delle sue
attività e le aggiunge, modifica, sposta ed elimina, anche offline.

## Entità e campi
Tabella `site_tasks` (RLS, colonne di sincronizzazione), una riga per attività di un cantiere (`sites`):
`site_id`, `parent_id` (raggruppamento che la contiene), `name`, `start_date`, `end_date` (inclusa, mai prima
dell'inizio), `progress` (0–100), `milestone`, `color` (`primary`/`secondary`/`tertiary`/`error`, ruoli del tema),
`assignee` (responsabile, testo libero), `sort_order` (posizione tra le sorelle, 0–1.000.000, poi data d'inizio e nome), `links` (JSONB: precedenti `{id, type FS|SS|FF|SF, lag}`), `notes`. Il cantiere
di un'attività non cambia. La colonna `depends_on` della base (1.10) non è più usata (V12 ne copia i dati in `links`) e si
toglie con una migrazione successiva, quando nessuna versione dell'API la legge.

Tabella `site_calendars` (V13, RLS, sincronizzazione): una riga per cantiere con `id = site_id`, `work_days` (giorni ISO
1–7, default lun–ven), `national_holidays` (festivi nazionali italiani) e `closures` (JSONB: `{from, to, label}`, ferie o
maltempo, estremi inclusi). `GET`/`PUT /api/site-calendars/{siteId}`: se non esiste si restituisce il predefinito.

Tabella `site_baselines` (V14, RLS, sincronizzazione): fotografie del piano di un cantiere (voce 1.10d). `name` e `tasks`
(JSONB: `{id, name, startDate, endDate}` per attività, senza chiavi esterne: l'attività può sparire dopo). Fino a 20
baseline per cantiere e 2000 attività ciascuna. `GET /api/site-baselines?siteId=`, `PUT`/`DELETE …/{id}` (idempotenti)
con i permessi `gantt-confronto:view` / `:edit`; stesso ambito dei cantieri delle attività.

Regole del server (`PianoAttivita`, `422` se violate):
- **Gerarchia**: il padre è un'attività dello stesso cantiere, non una milestone, non sé stessa né una discendente; al
  massimo 5 livelli. Un'attività con figli è un **raggruppamento**: date (primo inizio, ultima fine) e avanzamento (media
  pesata sui giorni) si calcolano dai figli, a ogni modifica, anche per tutti gli antenati; le date inviate per un
  raggruppamento sono ignorate. Non può essere una milestone.
- **Milestone**: un solo giorno (`400` altrimenti), non contiene attività.
- **Collegamenti**: le precedenti sono attività dello stesso cantiere, mai sé stessa, senza ripetizioni e senza cicli,
  neanche passando da più attività. Una precedente di un altro cantiere è rifiutata (`422`); un id sconosciuto (cancellato
  altrove) si ignora.
- **Cancellazione**: eliminando un raggruppamento si eliminano le sue sottoattività; eliminando un'attività si tolgono i
  collegamenti che la citavano.

## Ruoli e permessi
Nessun permesso nuovo: le voci `gantt-diagramma:view` (consulta) e `gantt-diagramma:edit` (crea, modifica, elimina)
esistono già in `VociMenu`. Le attività seguono l'**ambito dei cantieri** (`AmbitoCantieri`): chi vede solo i cantieri
«assegnati» vede e modifica solo il Gantt di quelli; un cantiere fuori ambito risponde `404`.

## Schermate
`/gantt?cantiere=<id>`: scelta del cantiere, scala del tempo (settimane, mesi, trimestri), «Oggi», «Espandi/Comprimi tutto»,
linea di oggi, tabella (attività, inizio, fine, avanzamento, «+» per aggiungere una sottoattività) e diagramma con le
frecce dei collegamenti. Una barra si trascina per spostarla e si ridimensiona per cambiare inizio o fine (i
raggruppamenti no: si muovono con i figli); un **collegamento** si crea trascinando da una barra a un'altra (tipo dal
punto di partenza e di arrivo) e si rimuove cliccando la freccia; un clic su una barra apre il dialogo (nome,
milestone, date con selettore Material, avanzamento, «dentro a», responsabile, colore, collegamenti con tipo e
ritardo, note, elimina con conferma). Libreria: `@worktile/gantt` (MIT), lingua e tema (`--mat-sys-*`) dalla
configurazione di `gantt.locale.ts`.

**Pianificazione (1.10c)**, tutta lato client (`gantt.calendario.ts`, `gantt.pianificazione.ts`, funzioni pure con test):
- **Calendario** (pulsante «Calendario»): giorni lavorativi, festivi nazionali (Pasqua e Lunedì dell'Angelo calcolati) e
  chiusure. Il ritardo dei collegamenti e la durata si contano in **giorni lavorativi**.
- **Ricalcolo** («Ricalcola» o «Ricalcolo automatico» dopo ogni modifica): una successiva che inizia prima di quanto
  consentano le precedenti (tipo e ritardo) viene spostata al primo giorno lavorativo utile, mantenendo la durata
  lavorativa. Le attività non si anticipano mai e i raggruppamenti seguono i figli.
- **Percorso critico** (interruttore): barre senza margine rispetto alla fine del progetto, in colore `error`.
- **Ordine delle righe**: si trascina una riga della tabella prima, dopo o dentro un'altra (cambia anche il padre);
  non è ammesso dentro una milestone, a sé stessa, ai propri discendenti o oltre i 5 livelli.

**Controllo (1.10d)**, rotte `/gantt/confronto` e `/gantt/wbs` sulla stessa pagina (`GanttPage`, modo dalla rotta):
- **Confronto** (permesso `gantt-confronto`): «Salva baseline» fotografa le date attuali con un nome; la baseline scelta
  (di default l'ultima) compare come barra grigia sotto ogni attività e nella colonna «Scost. fine» (giorni di
  calendario, in ritardo / in anticipo / in linea / nuova), con un riepilogo che conta anche le attività rimosse.
- **WBS** (permesso `gantt-wbs`): elenco ad albero con codice gerarchico (1, 1.1, 1.2…), date, giorni lavorativi,
  avanzamento e responsabile; un clic apre l'attività.
- **Esporta**: immagine PNG, PDF (una pagina con l'immagine, generato nel browser senza librerie) e stampa (in un
  iframe, così il menu dell'app non finisce sul foglio); la WBS si stampa come tabella. Nulla passa dal server.

## Offline
Tabelle Dexie `site_tasks`, `site_calendars` e `site_baselines` (cancellate all'uscita). Letture dal server o dalla copia locale; scritture dalla outbox
(`PUT`/`DELETE /api/site-tasks/{id}` e `/api/site-baselines/{id}`, `PUT /api/site-calendars/{siteId}`), idempotenti. L'ultima scrittura vince.

## Fuori scope (per ora)
Confronto tra più baseline insieme, esportazione a più pagine (il PDF è una pagina sola, proporzionata al diagramma),
pull incrementale da `sync/changes`, collegamento con costi e rapportini. Il ricalcolo gira nel client (non nel server):
due utenti offline possono produrre date incoerenti con i collegamenti, che il pulsante «Ricalcola» riallinea.

## Note e dipendenze
Dipende da Cantieri (1.9). Nessun dato riservato oltre a quelli del cantiere.

## Fatto quando
Migrazioni V11–V14 con RLS, backend con test (isolamento, ambito, permessi, dipendenze, `DELETE` ripetuto), frontend con
Dexie, documentazione.
