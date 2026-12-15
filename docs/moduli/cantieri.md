# Modulo Cantieri e nomine

> Stato: implementato, restano pull incrementale e allegati (voce 1.9 🟨 in roadmap; scheda derivata dal prototipo «Cantieri e nomine»). Voce **1.9** di [roadmap.md](../roadmap.md).

**Scopo.** Il direttore e i capocantiere vedono l'elenco dei cantieri con un semaforo costi/tempi, aprono la scheda
di un cantiere e tengono aggiornati dati, nomine (RUP, direttore lavori, CSE…) e contatti esterni.

## Entità e campi
Tabella `sites` (RLS, colonne di sincronizzazione, codice facoltativo e unico tra i cantieri attivi quando indicato): `code`, `name`, `client`,
`cig`, `cup`, `address`, `amount` (importo contrattuale), `bid_cost` (costo di gara), `delivery_date`, `end_date`,
`status` (`running`/`suspended`/`closed`), `progress` (0–100), `manager_id` (claim `sub` del responsabile),
`costs_manual`, `invoiced_manual`, `collected_manual` (importi inseriti a mano), `thresholds` (JSONB: soglie del
semaforo), `appointments` (JSONB: incarico → nome), `contacts` (JSONB: elenco di ruolo, nome, azienda, telefono, email).

**Semaforo** (calcolato nel client, `features/cantieri/semaforo.ts`): *costi* = scostamento dei costi sostenuti
rispetto alla quota del costo di gara pari all'avanzamento (attenzione oltre +5%, critico oltre +10%); *tempi* =
giorni oltre la fine prevista di un cantiere non concluso (attenzione oltre 7, critico oltre 15). Il complessivo è il
peggiore dei due; un cantiere chiuso resta «Chiuso». Le soglie si cambiano per cantiere in `thresholds`.

## Ruoli e permessi
Nessun permesso nuovo: le voci di menu `cantieri-elenco`, `cantieri-dati`, `cantieri-nomine`, `cantieri-contatti`
esistono già (`VociMenu`). `…:view` consulta, `…:edit` modifica la sezione; creare e cancellare un cantiere richiede
`cantieri-elenco:edit`. Modelli di ruolo: Proprietà, Manager e Capocantiere modificano le quattro voci; Caposquadra e
Operaio le consultano; l'Amministrativo non le ha. L'**ambito dei dati** (`AmbitoCantieri`): i ruoli con ambito «tutti» vedono tutti i cantieri,
quelli con ambito «assegnati» solo i cantieri di cui sono `manager_id` (nessun modello standard lo usa: si imposta
su un ruolo dai Ruoli dell'azienda).

## Schermate
- **Elenco** (`/cantieri`): ricerca, filtri per stato e per semaforo, **ordinamento** per semaforo (predefinito, dai più critici), nome, codice (senza codice in fondo), avanzamento e importo — dal menu «Ordina per» con freccia di direzione o cliccando l'intestazione di colonna — e **paginazione** (10/25/50/100 per pagina, predefinito 25); tutto sul client, perché l'elenco è offline e il semaforo si calcola sul client; senza barra di sintesi. «Nuovo cantiere» apre un dialogo con il solo **nome** (obbligatorio): il cantiere si crea solo alla conferma, senza codice (il **codice è facoltativo**, vuoto = non indicato; l'unicità vale solo tra i codici indicati, migrazione `V27`); le righe con dati mancanti mostrano «Da completare».
- **Scheda** (`/cantieri/:id`): tre schede, *Dati e semaforo*, *Nomine*, *Contatti esterni*, ciascuna visibile e
  modificabile secondo il suo permesso. Il semaforo si ricalcola mentre si modificano i dati. **Sopra le schede non c'è più il pannello di andamento** (avanzamento e tempi, costi, fatturazione): in scheda restano solo il richiamo «Cantiere da completare» e le tre schede; semaforo, avanzamento e importi si leggono nell'elenco e nella scheda *Dati e semaforo* (voce 1.9b). Finché mancano committente, indirizzo, importo, data di consegna o fine prevista, la scheda mostra un richiamo «Cantiere da completare» (scompare dopo «Salva dati»).

## Nomine in colonna con scelta da utenti (voce 1.9c)
Revisione della scheda *Nomine* (richiesta di Jorge, 15/12/2026), implementata con la proposta qui sotto; la risposta di Alex sul responsabile resta da confermare:
- **Nuovo incarico «Capocantiere»**, primo della lista (oggi manca: si nomina solo RUP, DL, DT, CSE, RSPP, preposto, collaudatore). Gli altri incarichi restano.
- **Una colonna sola**, una riga per incarico (oggi griglia a due colonne di soli campi di testo): etichetta, nome, telefono facoltativo se serve (da confermare).
- Ogni riga: **scelta tra gli utenti dell'azienda** (elenco con ricerca) **oppure «Inserisci nuovo»** con nome libero, per chi non ha un accesso (RUP, DL, CSE sono quasi sempre esterni). La scelta di un utente conserva il `sub`; il nome libero resta testo.
- Formato di `appointments`: da `incarico → nome` a `incarico → { name, user_id? }`. Il server legge anche il vecchio formato (stringa = nome libero), quindi **nessuna migrazione dei dati**; la scrittura passa al nuovo. Si valida: al massimo 30 incarichi, `name` fino a 200 caratteri, `user_id` esistente nel tenant.
- L'elenco degli utenti oggi richiede `users:manage` (`GET /api/users`): il capocantiere non lo può leggere. Serve un **endpoint di sola scelta** (id, nome, ruolo; nessun altro dato personale) con permesso `cantieri-nomine:edit`. Offline si usa l'ultimo elenco scaricato (Dexie), il nome libero funziona sempre.
- **Implementato**: il Capocantiere scelto tra gli utenti diventa anche `manager_id` (responsabile per l'ambito «assegnati»), lo imposta il server alla salvataggio delle nomine; un nome libero non lo cambia. Da confermare con Alex. Il campo «Responsabile» della scheda *Dati* è un menu con le stesse persone (o «Nessuno»; un responsabile non più in elenco resta selezionabile come «Utente non in elenco»): voce 1.9d, solo frontend, legge `GET /api/sites/people`.
- L'elenco delle persone (`GET /api/sites/people`, permesso `cantieri-nomine:edit` o `cantieri-dati:edit`) legge la rubrica `app_users`: ci sono le persone che hanno già fatto accesso almeno una volta. Una persona mai entrata si inserisce come nome libero. Offline l'ultima copia sta nella tabella locale `meta` (chiave `cantieri-persone`, svuotata all'uscita).

## Offline
Tabella Dexie `sites` (cancellata all'uscita). L'elenco si legge dal server e, senza rete, dalla copia locale; le
scritture passano dalla outbox (`PUT`/`DELETE /api/sites/{id}`), idempotenti. L'ultima scrittura vince.

## Fuori scope (per ora)
Pull incrementale da `GET /api/sync/changes` (una modifica fatta da un altro utente si vede al prossimo caricamento
dell'elenco), allegati dei cantieri, costi calcolati da altri moduli (oggi sono inseriti a mano; il blocco «semaforo cantieri» della Dashboard, voce 1.8d, li legge così).

## Note e dipendenze
Prima applicazione dell'ambito dei dati (voce 2.9). 🔐 introduce una tabella con RLS.

## Fatto quando
Migrazione V10 con RLS, backend con test (isolamento, ambito, sezioni, `DELETE` ripetuto), frontend con Dexie,
test del semaforo, documentazione.
