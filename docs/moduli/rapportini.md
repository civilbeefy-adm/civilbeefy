# Modulo Rapportini

> Stato: **confermato da Alex** l'8/12/2026 (tutte le proposte delle domande aperte), da rivedere con Jorge.
> 1.13a fatta (ADR 0043). Voce **1.13** di [roadmap.md](../roadmap.md),
> divisa in tre parti: **1.13a** rapportino del giorno e archivio (minimo per le prove di fine dicembre 2026),
> **1.13b** messaggi vocali e smistamento con IA, **1.13c** lista da fare. Fonte: Beta di Alex (modulo `rap`) e il suo
> documento di specifica (`Jorge.md`, §5.6, §7 riga 2, §15.2 righe 4, 9, 27, 28, Appendice A «Rapportini»). È la
> priorità n. 2 per le prove, dopo [Maestranze e ore](maestranze.md), su cui poggia.

**Scopo.** A fine giornata il capocantiere apre il rapportino del cantiere: trova già i presenti con le ore (presi
da Maestranze), sceglie il meteo, scrive (o detta) le lavorazioni per ogni ditta o squadra e lo chiude. L'ufficio,
il responsabile e il Manager lo leggono dal PC, anche nell'archivio per settimana e per mese. Funziona senza rete.

## Entità e campi
Tabella `daily_reports` (**V17**, un rapportino per **cantiere e giorno**; RLS, colonne di sincronizzazione):
- `site_id`, `report_date` (unica su `site_id`, `report_date` tra i non cancellati); `id` calcolato sul dispositivo
  da cantiere e giorno, come per le ore (due dispositivi offline creano lo stesso rapportino, non due);
- `weather` (`sunny` sereno, `cloudy` nuvoloso, `rain` pioggia, `snow` neve, `wind` vento, `fog` nebbia),
  `temperature` (facoltativa, gradi), `weather_note` (es. «pioggia dalle 14, fermi 2 ore»);
- `notes`: annotazioni che non sono di una ditta (visite della direzione lavori, prove, ordini di servizio,
  consegne di materiale);
- `status` (`open` / `closed`), `closed_by`, `closed_at`;
- `snapshot` (JSONB, scritto **solo alla chiusura**): presenti, ore effettive, cassa integrazione e qualifiche come
  erano in quel momento, così il rapportino chiuso resta uguale anche se poi qualcuno corregge le ore o una persona
  esce dall'elenco (stessa regola dei mezzi venduti, Jorge.md §8 punto 6).

Tabella `daily_report_works` (**V17**, lavorazioni; RLS, sincronizzazione): una riga per **gruppo** del rapportino,
`report_id`, `group_kind` (`team` squadra della ditta, `company` ditta in subappalto o cottimo, `person` persona
singola della ditta senza squadra), `group_key` (id del caposquadra, nome della ditta o id della persona),
`description` (testo delle lavorazioni). Una riga per gruppo, non un unico testo: due persone che
scrivono su gruppi diversi non si sovrascrivono.

**Presenti** (non si salvano finché il rapportino è aperto: si calcolano da `work_hours` del cantiere e del giorno):
- persone della ditta raggruppate **per squadra**, con la dicitura della Beta «Squadra Rossi (Bianchi, Verdi)»;
  chi della ditta non ha caposquadra ha una scheda sua;
- subappalto e cottimo raggruppati **per ditta** (`workers.company_name`);
- per ognuno: ore effettive (quelle del capocantiere se ci sono, altrimenti dell'operaio) e cassa integrazione.
  **Nessun costo** nel rapportino.
- «Aggiungi una ditta presente ma senza ore segnate»: crea solo la riga delle lavorazioni (`group_kind = company`),
  senza ore.

## Ruoli e permessi
Nessun permesso nuovo: le voci di menu esistono già in `VociMenu` (`rapportini-giorno`, `rapportini-archivio`,
`rapportini-lista` per la 1.13c).
- `GET /api/daily-reports/day?siteId=&date=` (rapportino del giorno con i presenti calcolati) e
  `GET /api/daily-reports?siteId=&from=&to=` (archivio) con `rapportini-giorno:view` o `rapportini-archivio:view`.
- `PUT /api/daily-reports/{id}` (meteo, note e `status`: `closed` chiude e salva lo snapshot, `open` riapre) e
  `PUT /api/daily-report-works/{id}` con `rapportini-giorno:edit`, upsert idempotenti dalla outbox (che sa fare solo
  `PUT` e `DELETE`); `DELETE /api/daily-report-works/{id}` (togli questa ditta) → `204`, ripetibile. Un rapportino
  chiuso non si modifica: risponde 409 finché non si riapre.
- Ambito come per i cantieri: il capocantiere e il responsabile solo sui cantieri assegnati, Manager e Proprietà su
  tutti (`AmbitiDati`).
- Chi ce l'ha oggi nei modelli di ruolo: **Capocantiere, Responsabile, Manager, Proprietà** in modifica.
  L'**Amministrativo** non vede il modulo (come nella Beta). **Operaio e Caposquadra** oggi lo avrebbero in
  consultazione (la voce era nell'area «Cantiere»): con la domanda 1 la voce passa all'area «Coordinamento» e i
  modelli «operaio» e «caposquadra» salgono alla versione 4.

Le pagine scelgono il cantiere da `GET /api/sites`, quindi chi ha i rapportini deve avere anche
`cantieri-elenco:view` (i modelli standard lo danno a tutti i ruoli che vedono i rapportini; un ruolo personalizzato
senza di esso vede la pagina vuota). Le modifiche a meteo e note partono dalla versione nota al server (`If-Match`):
su una copia vecchia diventano un conflitto da risolvere, non una sovrascrittura.

## Schermate
- **Rapportino del giorno** (`/rapportini/giorno`, prima per il telefono del capocantiere, poi PC):
  - in alto cantiere, giorno con frecce ‹ ›, stato (Aperto / Chiuso il … da …) e meteo a pulsanti con icona e
    testo, temperatura facoltativa;
  - una scheda per ogni squadra o ditta: nomi, ore e cassa integrazione dei presenti (dalle ore del giorno), sotto il
    campo «Lavorazioni». Pulsante «Inserisci nel rapportino» che copia le lavorazioni già scritte dagli operai e dal
    capocantiere nelle ore del giorno (si possono poi correggere). «Togli questa ditta» con conferma;
  - «+ Aggiungi una ditta presente ma senza ore segnate»; campo «Note del giorno» (visite, prove, ordini di servizio);
  - avviso se ci sono ore **non ancora confermate** per quel giorno, con il link a «Personale della ditta»;
  - «Chiudi il rapportino» / «Riapri per modificare»; «Esporta in Excel» (CSV, come le ore).
  - Su telefono la dettatura usa per ora il microfono della tastiera del telefono (vedi domanda 3).
- **Archivio rapportini** (`/rapportini/archivio`): settimana corrente in vista, con un giorno per riga (meteo,
  presenti, ore totali, stato; «da chiudere» in evidenza) e «Apri»; sotto, «Mostra lo storico» con tutti i rapportini
  raggruppati per mese («Novembre 2026 · 21 rapportini · 2 da chiudere»). Filtro per cantiere.
- Stati vuoti e di caricamento con testo, tema chiaro e scuro, marchio del cliente (regole di CLAUDE.md).

## Offline
Tabelle Dexie `daily_reports`, `daily_report_works` e `daily_report_views` (ultima risposta di ogni pagina, per
aprirla senza rete), in una **nuova** `version()` e in `DatiLocaliService.clear()`. Scritture solo dalla outbox,
idempotenti. I presenti offline si calcolano dalle ore già sul dispositivo (`work_hours`), quindi chi ha aperto le ore
del giorno vede anche il rapportino. Chiusura offline: si accoda come le altre scritture; lo snapshot lo scrive il
server quando arriva, con le ore che ha in quel momento. Conflitti: ogni gruppo è una riga sua; sulla stessa riga
vince l'ultima modifica.

## Scelte fatte in attesa di conferma (domande aperte per Alex)
1. **Operaio e caposquadra vedono il rapportino?** Nella Beta no (il modulo è tolto dalla loro barra: scrivono in
   Maestranze). Oggi i modelli di ruolo glielo darebbero in sola lettura. → **Proposta: no**, si toglie con una
   nuova versione dei modelli «operaio» e «caposquadra».
2. **Il rapportino chiuso resta «fotografato»?** → **Sì**: alla chiusura si salvano presenti e ore; se dopo si
   correggono le ore, per aggiornarlo si riapre e si richiude.
3. **Dettatura a voce per le prove**: → **per ora il microfono della tastiera del telefono** (gratis, funziona su
   Android e iPhone). La registrazione vocale salvata offline e trascritta dall'IA, con lo smistamento nelle squadre,
   arriva nella 1.13b dopo le prove (va prima scelto il fornitore IA, decisione aperta tra Claude e Gemini).
4. **Meteo**: → **scelto a mano** dal capocantiere (sei pulsanti + temperatura facoltativa). Il meteo automatico
   da un servizio esterno si può aggiungere dopo.
5. **Mezzi nel rapportino**: le ore delle attrezzature e i mezzi a nolo a caldo arrivano con il modulo Attrezzature
   (priorità n. 4). → Il rapportino ha già il posto «Mezzi presenti», vuoto finché non c'è quel modulo.

## Fuori scopo (per ora)
Lista da fare (1.13c), registrazione vocale e IA che smista il racconto libero (1.13b), meteo automatico, mezzi e ore
attrezzature (arrivano con Attrezzature), stampa in PDF con il modello Excel di Alex, invio del rapportino da parte
dei subappaltatori, firma, misura della percentuale di rapportini fatti nell'app (Jorge.md §12), collegamento con
l'avanzamento del Gantt.

## Note e dipendenze
Dipende da Cantieri (1.9) e da Maestranze e ore (1.12, `workers` e `work_hours`): il pacchetto `rapportini/` legge le
ore con query proprie (stesso livello «dominio», nessuna dipendenza Java verso `maestranze/`, ADR 0023) e verifica
il cantiere con `AmbitiDati`. Dati delle persone (nomi, ore): 🔐 `/security-review`.

## Fatto quando
1.13a: migrazione V17 con RLS, backend con test (isolamento tra aziende, `DELETE` ripetuto, stesso rapportino con
due id, presenti calcolati dalle ore effettive, chiuso → 409, snapshot alla chiusura, ambito «assegnati», permessi),
pagine con Dexie e outbox, esportazione CSV, schermate su PC e telefono in tema chiaro e scuro, documentazione.
