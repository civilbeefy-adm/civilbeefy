# Modulo Rapportini

> Stato: 1.13a **confermata da Alex** l'8/12/2026 e fatta (ADR 0043); 1.13b e 1.13c **confermate da Alex**
> l'11/12/2026 e fatte (ADR 0047) (sezioni in fondo, con le risposte alle domande). Voce **1.13** di [roadmap.md](../roadmap.md),
> divisa in tre parti: **1.13a** rapportino del giorno e archivio (minimo per le prove di fine dicembre 2026),
> **1.13b** messaggi vocali e smistamento con IA, **1.13c** lista da fare. Fonte: Beta di Alex (modulo `rap`) e il suo
> documento di specifica (`Jorge.md`, §5.6, §7 riga 2, §15.2 righe 4, 9, 27, 28, Appendice A «Rapportini»). È la
> priorità n. 2 per le prove, dopo [Maestranze e ore](maestranze.md), su cui poggia.
> **4.4** (rapportino senza rete come bozza dal giorno precedente): **confermata** il 18/12/2026, in fondo con le decisioni B1–B8.

**Scopo.** A fine giornata il capocantiere apre il rapportino del cantiere: trova già i presenti con le ore (presi
da Maestranze), sceglie il meteo, scrive (o detta) le lavorazioni per ogni ditta o squadra e lo chiude. L'ufficio,
il Manager e la Proprietà lo leggono dal PC, anche nell'archivio per settimana e per mese. Funziona senza rete.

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
singola della ditta senza squadra), `group_key` (id della squadra, cioè del caposquadra dalla voce 1.12q, nome della ditta o id della persona),
`description` (testo delle lavorazioni). Una riga per gruppo, non un unico testo: due persone che
scrivono su gruppi diversi non si sovrascrivono.

**Presenti** (non si salvano finché il rapportino è aperto: si calcolano da `work_hours` del cantiere e del giorno):
- persone della ditta raggruppate **per squadra e cantiere**: la squadra in cui stanno **sul cantiere del rapportino**,
  cioè il loro caposquadra ([ADR 0066](../decisioni/0066-squadra-del-caposquadra.md); per 1.12o–1.12p era l'entità
  squadra, [ADR 0062](../decisioni/0062-rapportini-e-lista-su-squadre.md)), con la dicitura «Squadra di Mario Rossi
  (Bianchi, Verdi)» (nome della squadra, poi gli altri presenti); chi della ditta non è in una squadra di questo
  cantiere ha una scheda sua. Una chiave `team` di una squadra di 1.12m senza caposquadra (V38 non l'ha convertita)
  si mostra con l'etichetta salvata;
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
- Ambito come per i cantieri (`AmbitiDati`): con ambito «assegnati» (Capocantiere, Caposquadra e Operaio nei modelli
  standard, voce 1.9i) si vedono solo i cantieri di cui si è `manager_id` o su cui è impegnata la propria scheda.
- Chi ce l'ha oggi nei modelli di ruolo: **Capocantiere, Manager, Proprietà** in modifica.
  L'**Amministrativo** non vede il modulo (come nella Beta). **Operaio e Caposquadra** non lo vedono: la voce sta
  nell'area «Coordinamento» (modelli «operaio» e «caposquadra» dalla versione 4). Dalla 4.7c il **caposquadra** (modello versione 9) lo vede in sola lettura, con Oggi, per la barra in basso sul telefono; non lo modifica.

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
  - avviso se ci sono ore **non ancora confermate** per quel giorno, con il link a «Gestione squadre»;
  - «Chiudi il rapportino» / «Riapri per modificare»; «Esporta in Excel» (CSV, come le ore).
  - Su telefono la dettatura usa per ora il microfono della tastiera del telefono (vedi domanda 3).
  - **Al telefono (voce 4.5, prototipo `design-proposals/rapportino-mobile-v1.html`)**: in alto i passi Meteo,
    Presenti, Lavori e Foto (facoltativa) con lo stato («Sereno», «4 di 6», «2 scritte») e una barra di avanzamento; restano visibili
    mentre si scorre e un tocco porta alla sezione. **Presenti**: una riga per persona (assegnate al cantiere, con
    ore quel giorno o dalla bozza) con − / + da 44 px a mezz'ora; il primo + su chi non ha ore mette 8 h, il primo −
    lo segna assente (0 h). «Tutti presenti, 8 h» mette 8 h a chi non ha ancora ore, con «Annulla» per 10 s (le
    scritture partono dalla outbox dopo 12 s e «Annulla» le ritira). Le ore sono quelle del capocantiere sulle ore del
    giorno (`work_hours`, ruolo `manager`) e chi le segna qui le conferma; servono `maestranze-personale:edit` o
    `maestranze-subappalto:edit`, altrimenti i presenti si vedono in sola lettura come prima. Con il rapportino chiuso
    si vedono i presenti della fotografia di chiusura. **Barra d'azione fissa in basso** (sopra la navigazione della
    4.7b) con dove sono le modifiche («Tutto salvato», «3 modifiche da inviare», «Salvato sul telefono») e «Chiudi
    rapportino», che apre un **riepilogo** (meteo, presenti, ore totali, lavorazioni, ore da confermare o bozza) prima
    di confermare. «Esporta in Excel» resta solo su PC.
  - «Detta o scrivi tutto» produce **proposte**: ogni parte (una squadra o ditta, le note, il testo non assegnato) si
    corregge e si applica con il suo «Applica», oppure tutte con «Applica tutte»; niente entra nel rapportino senza un
    tocco. Il racconto passa a smistato quando tutte le parti sono applicate; una parte già presente nel testo non si
    aggiunge due volte.
  - **Motivo dell'assenza e foto del giorno (voce 4.5b)**: sotto ogni persona a 0 h dei presenti il motivo in un
    tocco (ferie `holiday`, malattia `sick`, permesso `leave`, altro cantiere `other_site`), scritto dal capocantiere
    in `work_hours.absence_reason` (V45; azzerato dal server se le ore sono > 0; campo `absenceReason` di
    `OraLavoroDto` e `OraLavoroDto.Input`, valori validati). Il quarto passo **«Foto»** (facoltativo, funziona offline con
    la coda degli allegati) raccoglie le foto del giorno come allegati con `entity_type = 'daily_reports'` e id del
    rapportino, registrati in `AllegatiRapportiniConfig`. Controllo di riga `RapportinoService.puoAccedere`: legge
    chi vede il rapportino (`rapportini-giorno:view` o `rapportini-archivio:view`) di un cantiere del proprio
    ambito; scrive chi ha `rapportini-giorno:edit`, anche a rapportino chiuso (una foto scattata senza rete può partire dopo
    la chiusura; la pagina la mostra in sola lettura) e prima che il rapportino esista (senza riga vale il solo
    permesso di scrittura). Il riepilogo di chiusura mostra foto, assenti
    e quanti senza motivo.
- **Archivio rapportini** (`/rapportini/archivio`): settimana corrente in vista, con un giorno per riga (meteo,
  presenti, ore totali, stato; «da chiudere» in evidenza) e «Apri»; sotto, «Mostra lo storico» con tutti i rapportini
  raggruppati per mese («Novembre 2026 · 21 rapportini · 2 da chiudere»). Filtro per cantiere.
- Stati vuoti e di caricamento con testo, tema chiaro e scuro, marchio del cliente (regole di CLAUDE.md).

## Offline
Tabelle Dexie `daily_reports`, `daily_report_works` e `daily_report_views` (ultima risposta di ogni pagina, per
aprirla senza rete), in una **nuova** `version()` e in `DatiLocaliService.clear()`. Scritture solo dalla outbox,
idempotenti. I presenti offline vengono dalla vista del giorno salvata (`daily_report_views`); un giorno mai aperto con
la rete si apre come bozza con le schede dell'ultimo giorno scaricato (voce 4.4, sotto). Chiusura offline: si accoda come le altre scritture; lo snapshot lo scrive il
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

---

# 1.13b Messaggi vocali e smistamento con IA

> Stato: **confermato da Alex** l'11/12/2026 (domande V1–V4 in fondo). Fonte: Beta (azioni «Detta o
> scrivi tutto», «■ Ferma», «Smista tra le ditte», «Aggiungi»), Jorge.md §3.2 (`dictation`: «registrazione audio
> locale + trascrizione al ritorno della rete, da fare»), §5.6, §7 riga 2.

**Scopo.** A fine giornata il capocantiere racconta a voce (o scrive) cosa è successo in cantiere, tutto insieme e
senza pensare a chi l'ha fatto; l'IA divide il racconto nelle schede delle squadre e delle ditte presenti e mette nelle
«Note del giorno» quello che non è di una ditta (visite della direzione lavori, prove, ordini di servizio). Il
capocantiere controlla e aggiunge. Il vocale si registra anche senza rete.

## Entità e campi
Tabella `daily_report_dictations` (**V24**, RLS, colonne di sincronizzazione), un racconto per
riga: `report_id`, `site_id`, `report_date`, `has_audio` (l'audio è un allegato del modulo allegati con `entity_type = 'daily_report_dictations'` e lo stesso id del racconto; falso se è solo scritto),
`duration_seconds`, `text` (scritto a mano oppure trascritto dall'IA, modificabile), `status` (`recorded` registrato
in attesa di rete, `transcribing`, `ready` pronto da smistare, `sorted` smistato, `failed` non riuscito con il motivo in
`error`), `proposal` (JSONB: la proposta dell'IA, un testo per ogni gruppo presente più le note del giorno),
`created_by_name`. Più racconti nello stesso giorno sono righe diverse (mattina e sera, oppure due persone).

## Come funziona
1. Rapportino del giorno → «Detta o scrivi tutto»: finestra con un campo di testo grande e il pulsante del microfono.
   Il microfono **registra l'audio sul dispositivo** (anche offline, salvato nel database locale come le foto dei
   DDT) finché non si preme «■ Ferma». In alternativa si scrive (o si usa il microfono della tastiera, come oggi).
2. Quando c'è rete l'audio parte da solo (outbox e allegati); il server lo fa **trascrivere dall'IA appena arriva**
   (stesso schema della lettura automatica dei DDT, 1.14b) e lo stato diventa «pronto». Sul rapportino compare
   «1 racconto pronto da smistare».
3. «Smista tra le ditte»: il server manda all'IA il testo e l'elenco dei gruppi presenti quel giorno (es. «Squadra
   Rossi (Bianchi, Verdi)», «Edil Sud srl») e riceve un testo per gruppo e le note del giorno, con un segno sui pezzi
   incerti. Il capocantiere vede la proposta gruppo per gruppo, può modificarla e scriverci altro testo, poi preme «Aggiungi»: il testo si **aggiunge in
   fondo** alle lavorazioni già scritte, non le sostituisce. Le scritture partono dalla outbox come sempre.
4. Un rapportino chiuso non accetta né racconti né smistamenti (409, come le altre modifiche).

## Ruoli e permessi
Nessun permesso nuovo: registrare, trascrivere e smistare richiedono `rapportini-giorno:edit` e
`attachments:write` (già nei modelli di Capocantiere, Manager e Proprietà), con l'ambito del cantiere (`AmbitiDati`).
Endpoint: `PUT /api/daily-report-dictations/{id}` (upsert dalla outbox), `DELETE …/{id}` → `204` ripetibile,
`POST /api/daily-report-dictations/{id}/transcribe` (rifai la trascrizione) e `POST …/{id}/sort` (smista; risponde con
la proposta, non scrive nelle lavorazioni).

## IA
Modulo `ia/` (provider-agnostico): aggiungere l'audio come allegato (audio WAV, registrato dal frontend con `registratore-wav.ts`) accanto alle
immagini già gestite, e una risposta JSON per lo smistamento. Ogni chiamata registra tenant, utente, modello, token e
costo (`QuotaIaService`). Dati personali: all'IA vanno la voce del capocantiere e i nomi dei presenti; si invia solo
se il tenant ha la configurazione che lo consente (regola di CLAUDE.md), altrimenti il pulsante spiega perché non c'è.
Senza chiave IA configurata: il racconto resta scritto o registrato, e la pagina dice «trascrizione non disponibile».

## Offline
Tabella Dexie `daily_report_dictations` (nuova `version()`, in `DatiLocaliService.clear()`). L'audio si registra e si
salva offline; trascrizione e smistamento servono la rete (sono dell'IA) e si fanno quando torna. La proposta
accettata diventa scritture normali delle lavorazioni, quindi offline-sicure.

## Fuori scopo (1.13b)
Dettatura «in diretta» del browser (non funziona offline e manda la voce a un servizio esterno), riconoscimento di chi
parla, smistamento dei mezzi (le ore attrezzature 1.16c ci sono, nella sezione «Mezzi presenti»; lo smistamento dall'IA no), traduzione.

## Fatto quando (1.13b)
Migrazione con RLS, backend con test (isolamento, `DELETE` ripetuto, rapportino chiuso → 409, smistamento con un
provider IA finto, permessi e ambito), registrazione e coda offline nel frontend, schermate su PC e telefono in tema
chiaro e scuro, privacy (`/privacy` e `docs/privacy-gdpr.md`: microfono e audio), documentazione.

---

# 1.13c Lista da fare

> Stato: **confermato da Alex** l'11/12/2026 (domande L1–L5 in fondo). Fonte: Beta (pagina `rlista`,
> schede `cardMan` e `cardSq`, azioni «+ Nuovo compito», «Invia al capocantiere», «Gira di nuovo», «Segna come da
> fare», «Modifica», «Sposta a domani», «📍 Usa la mia posizione»), Jorge.md §5.6 e §15.2 righe 27 e 28.

**Scopo.** Il capocantiere assegna i lavori del giorno (o di domani) alle squadre e agli operai, con le attrezzature
da usare, una foto e la posizione; gli operai li trovano in cima a «Le mie ore» e, quando mandano le ore, dicono se
sono fatti. Il Manager può preparare un compito e mandarlo al capocantiere, che lo gira alle squadre uguale o cambiato.

## Entità e campi
Tabella `todo_tasks` (**V23**, RLS, sincronizzazione; nome diverso da `site_tasks`, che sono
le attività del Gantt): `site_id`, `title` (descrizione breve), `details` (estesa, facoltativa), `due_date` (giorno in
cui va fatto), `latitude`/`longitude` (facoltative: il punto del cantiere dove lavorare, preso dal telefono con «Usa la
mia posizione»), `assignee_workers` e `assignee_teams` (JSONB: persone e squadre, la squadra è l'id della squadra di cantiere, voce 1.12o: attiva e dello stesso cantiere del compito, 422 altrimenti),
`equipment_ids` (JSONB: attrezzature dell'inventario del cantiere, 1.16a), `stage` (`to_site_manager` mandato dal
Manager e ancora da girare, `assigned` alle squadre), `status` (`open` / `done`), `done_by`, `done_at`, `forwarded_from`
(il compito del Manager da cui è stato girato), `created_by_name`. Foto: allegati del compito (modulo allegati).

Tabella `todo_task_outcomes` (stessa migrazione): l'esito mandato da chi lavora, una riga per **compito e persona**
(`task_id`, `worker_id`, `done` sì/no, `note`, foto come allegati): due operai offline non si sovrascrivono.

## Schermate
- **Lista da fare** (`/rapportini/lista`, capocantiere e Manager): cantiere e giorno con frecce ‹ ›; in alto le
  schede arrivate dal Manager («Gira di nuovo», «Modifica», elimina, «Segna come fatto / da fare»); sotto i compiti del
  giorno per squadra, con lo stato e gli esiti arrivati dagli operai («Modifica», elimina, «Sposta a domani»).
  Compiti non fatti dei giorni prima: in evidenza come «non fatto ieri» finché non si spostano o si chiudono.
- **Nuovo compito** (stessa scheda per Manager e capocantiere): titolo, descrizione estesa, giorno, squadre e operai
  (a spunta, dall'elenco del cantiere), attrezzature (dall'inventario del cantiere), foto, «📍 Usa la mia posizione».
  Il Manager preme «Invia al capocantiere»; il capocantiere «Assegna».
- **Le mie ore** (operaio e caposquadra; dalla 1.12r sopra la squadra in «Gestione squadre»): in cima i compiti di oggi per lui o per la sua squadra, con foto, posizione
  (link alla mappa) e attrezzature; per ognuno «Fatto» o «Non fatto» con una nota e una foto facoltative, che
  partono insieme alle ore con «Invia al capocantiere».

## Ruoli e permessi
Nessun permesso nuovo. `rapportini-lista:edit` (Capocantiere, Manager, Proprietà) per creare, girare, modificare e
spostare; ambito del cantiere come per i rapportini. L'operaio e il caposquadra leggono **solo i propri compiti** con
`GET /api/todo-tasks/mine?date=` e scrivono il **proprio** esito con `PUT /api/todo-task-outcomes/{id}` col permesso
che hanno già per le ore (`maestranze-ore:edit`), verificando che il compito sia assegnato a loro o alla loro squadra.
Upsert `PUT /api/todo-tasks/{id}` e `DELETE …/{id}` → `204` ripetibile.

## Offline
Tabelle Dexie `todo_tasks` e `todo_task_outcomes` (nuova `version()`, in `DatiLocaliService.clear()`), scritture dalla
outbox. L'operaio vede i compiti già scaricati e manda gli esiti anche senza rete. Conflitti: il compito vince
l'ultima modifica; gli esiti sono righe per persona.

## Fuori scopo (1.13c)
Compiti ricorrenti, collegamento con le attività del Gantt e con l'avanzamento, mappa del cantiere con i punti,
promemoria a orario, compiti ai subappaltatori (non hanno ancora un accesso).

## Fatto quando (1.13c)
Migrazione con RLS, backend con test (isolamento, `DELETE` ripetuto, l'operaio vede solo i suoi compiti e scrive solo
il suo esito, ambito, giro dal Manager al capocantiere), pagine con Dexie e outbox, schermate su PC e telefono in tema
chiaro e scuro, privacy (posizione), documentazione.

---

## Domande per Alex (1.13b e 1.13c): risposte dell'11/12/2026
Alex ha risposto «ok a tutto» con tre correzioni, riportate sotto ogni domanda (**Deciso**).
**V1. Vocale registrato sul telefono anche senza rete**, trascritto dall'IA quando torna la rete (invece della
dettatura in diretta del browser, che offline non va). → **Proposta: sì.**
**V2. L'audio si tiene?** → **Proposta: resta ascoltabile finché il rapportino è aperto e si cancella alla chiusura**;
del racconto resta il testo. Meno dati personali (la voce) conservati.
**V3. Lo smistamento dell'IA è solo una proposta**: il capocantiere controlla e preme «Aggiungi»; il testo va in fondo
a quello già scritto. → **Proposta: sì.** **Deciso**: sì, e il testo proposto si può anche modificare e
allungare prima di aggiungerlo.
**V4. Fornitore dell'IA**: lo stesso già usato per i DDT (oggi Gemini, si cambia da un'impostazione).
→ **Proposta: sì.**
**L1. Chi assegna i compiti**: il capocantiere alle squadre e agli operai; il Manager (e la Proprietà) al
capocantiere, che li gira. → **Proposta: sì, come nella Beta.**
**L2. Compito dato a una squadra**: basta che uno della squadra lo segni fatto (di solito il caposquadra); tutti vedono
chi l'ha segnato. → **Proposta: sì.** **Deciso**: per i compiti della squadra **solo il caposquadra**
segna l'esito, per tutta la squadra; l'operaio segna solo i compiti dati a lui personalmente.
**L3. Compiti non fatti**: restano in evidenza nei giorni dopo («non fatto ieri») finché il capocantiere non li
sposta o li chiude. → **Proposta: sì.**
**L4. Notifica sul telefono quando arriva un compito**: nella Beta non c'è, il compito compare in cima a «Le mie ore».
→ **Proposta: no, per ora.** **Deciso**: **sì, notifica** a chi riceve il compito (operai, caposquadra,
capocantiere quando glielo manda il Manager) e al capocantiere quando arriva un esito.
**L5. Attrezzature del compito**: solo quelle nell'inventario del cantiere (1.16a). → **Proposta: sì.**

---

# 4.4 Rapportino senza rete: bozza dal giorno precedente 🔐

> Stato: **confermata** il 18/12/2026 (B1–B8 accettate con la raccomandazione). Voce **4.4** di [roadmap.md](../roadmap.md), problema C1
> di `design-proposals/REPORT-applicazione.md`.

**Scopo.** La mattina in cantiere, senza campo, il capocantiere apre il rapportino di oggi mai aperto con la rete:
invece del vicolo cieco «Rapportino non disponibile senza rete» trova una **bozza sul telefono** con le schede delle
squadre e delle ditte dell'ultimo giorno scaricato di quel cantiere, la compila, la può chiudere, e al ritorno della
rete tutto arriva al server **una volta sola**.

## Com'è oggi (punto di partenza)
- La pagina mostra il vicolo cieco quando `RapportiniService.giornoLocale` non trova né la vista del giorno
  (`daily_report_views`, chiave `day:<cantiere>:<giorno>`) né il rapportino locale: succede per ogni giorno mai aperto
  con la rete. I presenti offline vengono dalla vista salvata, **non** dalle ore locali (`work_hours`), contrariamente a
  quanto dice la sezione «Offline» della 1.13a.
- L'id del rapportino è già **deterministico** (UUID v8 da SHA-256 di `daily_reports|cantiere|giorno`), e così quello
  delle lavorazioni (`daily_report_works|rapportino|tipo|chiave`): due telefoni offline producono gli stessi id. Il
  server fa upsert per id **oppure** per cantiere e giorno (indice unico parziale `daily_reports_uq` su tenant,
  cantiere, giorno tra i non cancellati, V17) e lo stesso per le lavorazioni (rapportino, tipo, chiave): **non possono
  nascere duplicati**.
- La outbox invia in ordine di accodamento (`createdAt` strettamente crescente) e si ferma al primo errore
  transitorio: lavorazioni e meteo accodati prima della chiusura partono prima della chiusura. Una chiusura ripetuta
  con gli stessi dati risponde 200 senza rifare nulla; la voce si toglie dalla coda solo dopo la risposta.
- Due lacune che la bozza rende probabili:
  1. il `PUT` di un rapportino mai visto dal server parte **senza** `If-Match` (il client lo manda solo se la versione
     locale è > 0): se nel frattempo un altro l'ha creato, meteo e note si **sovrascrivono in silenzio**; se un altro
     l'ha **chiuso**, un `PUT` con `status = open` (qualsiasi modifica a meteo o note fatta nella bozza) lo **riapre in
     silenzio** e la fotografia di chiusura si perde;
  2. una lavorazione che arriva su un rapportino chiuso riceve un 409 «chiuso» (non un conflitto di versione): resta
     in coda con l'errore e si ritenta a ogni invio, senza una scelta per l'utente.

## Cosa contiene la bozza
| Dato | Nella bozza | Perché |
|------|-------------|--------|
| Cantiere (codice, nome) | dalla vista dell'ultimo giorno scaricato o dall'elenco dei cantieri già sul telefono | serve solo per l'intestazione |
| Schede squadre, persone singole, ditte (tipo, chiave, etichetta, nomi e qualifiche) | **copiate** dall'ultimo giorno scaricato dello stesso cantiere (vedi B2) | la squadra di solito è la stessa; la chiave `team` è l'id del caposquadra, stabile tra i giorni |
| Ore e cassa integrazione | **no**: «ore al ritorno della rete» (vedi B7) | i presenti non si salvano nel rapportino aperto; la fotografia la fa il server alla chiusura con le ore che ha |
| Lavorazioni | **non scritte**: sotto ogni scheda «Ieri: …» con «Copia» (vedi B1) | copiarle in automatico metterebbe nel giornale dei lavori testo non vero e sovrascriverebbe quello di un collega sullo stesso gruppo |
| Meteo, temperatura, nota meteo, note del giorno | **no** | sono del giorno |
| Racconti, foto, audio, suggerimenti dalle ore | **no** | del giorno; i suggerimenti servono la rete |
| Ore da confermare | non note offline: la chiusura avvisa (vedi B6) | |

Aprire la bozza **non scrive nulla**: è una vista costruita in memoria. La prima modifica (meteo, una lavorazione, un
racconto, la chiusura) crea il rapportino locale e accoda le scritture come oggi, con gli id deterministici.

## Due persone sullo stesso giorno (proposta)
- **Stesso giorno creato da due telefoni**: stesso id, upsert per cantiere e giorno → un solo rapportino. Le lavorazioni
  sono righe per gruppo: gruppi diversi si sommano, sullo stesso gruppo vince l'ultima (come oggi).
- **Meteo e note già scritti da un altro** (B4): un `PUT` senza versione nota su un rapportino che sul server ha già
  meteo o note **diversi** diventa conflitto di versione (409 `urn:civil-beefy:conflitto-versione` con lo stato del
  server, [ADR 0029](../decisioni/0029-conflitti-di-versione.md)) e si risolve con la finestra dei conflitti che c'è
  già; se sul server sono vuoti (rapportino nato solo da una lavorazione o da un racconto) o uguali, passa.
- **Giorno già chiuso da un altro** (B5): la **riapertura richiede `If-Match`**; senza, il server risponde conflitto di
  versione e non riapre. Il client manda la versione (anche 0) per ogni scrittura su un rapportino che ha già in locale:
  parte senza solo la prima scrittura di un rapportino nato sul telefono, e quelle accodate dopo ricevono la versione
  restituita dal server (`alignVersions`). Una chiusura senza versione con dati diversi da quelli chiusi è anch'essa un
  conflitto. Le lavorazioni e i racconti su un rapportino chiuso restano il 409 «chiuso» di oggi (vedi Fuori scopo).

## Ruoli e permessi
Nessun permesso nuovo: `rapportini-giorno:view` per vedere la bozza, `rapportini-giorno:edit` per scrivere e chiudere
(controllati dal server a ogni `PUT` della outbox, con l'ambito del cantiere di `AmbitiDati`). Chi non ha `:edit` vede
la bozza in sola lettura. Se il permesso o il cantiere vengono tolti mentre si è offline, il server risponde 403/404 e
la voce resta in coda con l'errore (comportamento attuale della outbox).

## Schermate
- Rapportino del giorno: al posto del vicolo cieco, etichetta **«Bozza sul telefono»** (icona e testo) con la riga
  «Squadre di <giorno>: le ore arrivano al ritorno della rete»; l'etichetta resta finché il server non ha mai restituito
  quel giorno o ci sono scritture in coda per il rapportino. Se non c'è nessun giorno scaricato utilizzabile: bozza
  vuota (meteo, note, «Aggiungi una ditta presente ma senza ore segnate»).
- «Chiudi il rapportino» nella bozza: conferma con il testo di B6.
- Al ritorno della rete la pagina si ricarica dal server (schede vere, ore, stato) come oggi.

## Offline
Nessuna tabella Dexie nuova e nessuna nuova `version()`: l'ultimo giorno scaricato si trova sulla chiave primaria di
`daily_report_views` (intervallo `day:<cantiere>:` … `day:<cantiere>:<giorno>`, l'ultima), le lavorazioni di quel giorno
su `daily_report_works` per id del rapportino. Nessun pre-scaricamento (B3): costo zero in banda e IndexedDB.
Non serve `ritardoMs` né `ritira` della outbox (voce 4.2a).

## 🔐 Sicurezza e dati personali
- Tenant e RLS invariati: ogni scrittura della bozza passa dagli stessi `PUT` (tenant dal JWT, RLS, ambito del cantiere,
  giorno non nel futuro → 422). L'id deterministico non apre collisioni tra aziende: dipende dall'id del cantiere, e
  `findByIdAndTenantId` sotto RLS non vede righe di altri tenant.
- Dati personali: la bozza riusa nomi e qualifiche **già** salvati sul telefono nelle viste del rapportino (nessun dato
  nuovo copiato in locale); si cancellano con `DatiLocaliService.clear()` all'uscita, come oggi. Nessuna ora copiata.
- La bozza si costruisce solo da viste dello **stesso cantiere** scelto dall'elenco dei cantieri dell'utente.
- Revisione: `/security-review` sulla diff (regole di conflitto e riapertura nel backend).

## Backend e database
- **Nessuna migrazione Flyway** (V44 resta libera) e **nessun endpoint nuovo**.
- `RapportinoService.upsert`: riapertura solo con `If-Match`; `PUT` senza versione su rapportino con meteo o note
  diversi, o che chiude con dati diversi un rapportino già chiuso → conflitto di versione.
- Test: bozza creata da due id uguali e da due utenti (un solo rapportino), chiusura ripetuta (200, una sola
  fotografia), `PUT` aperto senza `If-Match` su rapportino chiuso → 409 e resta chiuso, `PUT` senza versione su meteo
  diverso → 409 conflitto, su rapportino vuoto → 200; isolamento tra aziende e `DELETE` ripetuto restano quelli della 1.13a.

## Fuori scopo (4.4)
Calcolo offline dei presenti e delle ore dalle ore locali (`work_hours`), pre-scaricamento di giorni o cantieri,
fusione automatica di testi in conflitto, bozza di giorni futuri, avanzamento in quattro passi da telefono (voce 4.5).
**Limite noto**: una lavorazione o un racconto scritti nella bozza su un giorno che un collega ha chiuso nel frattempo
ricevono il 409 «chiuso» e restano in coda con l'errore. Con «Riapri e invia le mie» sul conflitto del rapportino
partono all'invio successivo; con «Tieni quella chiusa» restano in coda finché il rapportino non viene riaperto
(la coda non ha ancora un «scarta» per le voci rifiutate: voce da aggiungere alla roadmap).

## Fatto quando (4.4)
Telefono in modalità aereo, rapportino di oggi mai aperto: si apre come «Bozza sul telefono» con le squadre dell'ultimo
giorno scaricato, si compilano meteo e una lavorazione e si chiude; al ritorno della rete il server ha **un** rapportino
chiuso con quelle lavorazioni (nessun duplicato, nessun errore in coda). Un rapportino chiuso da un altro non viene
riaperto da una bozza arrivata dopo. Test di backend sopra, test del servizio web (bozza dall'ultimo giorno, bozza vuota,
nessuna scrittura all'apertura), schermate su PC e telefono in tema chiaro e scuro, documentazione.

## Decisioni (4.4), confermate il 18/12/2026 con la raccomandazione
**B1. Lavorazioni di ieri nella bozza**: copiarle in automatico o proporle? → **Raccomandazione: proporle** («Ieri: …»
sotto la scheda, con «Copia» che le mette nel campo da correggere); mai scritte senza un tocco.
**B2. Da quale giorno copiare le schede**: → **l'ultimo giorno scaricato dello stesso cantiere, non più vecchio di 7
giorni**; oltre, o se non c'è, bozza vuota.
**B3. Pre-scaricare giorni o cantieri**: → **no**: il capocantiere apre di norma il rapportino del giorno prima per
chiuderlo, e la mattina non ci sono ancora ore da scaricare; costo zero.
**B4. Meteo e note già scritti da un collega sullo stesso giorno**: → **conflitto da risolvere** con la finestra dei
conflitti (si sceglie quale tenere), non sovrascrittura silenziosa; le lavorazioni restano «per gruppo, vince l'ultima».
**B5. Giorno chiuso da un altro mentre ero offline**: → **resta chiuso**; le mie modifiche diventano un conflitto: «Tieni
quella chiusa» (scarto le mie) oppure «Riapri e invia le mie» (serve `rapportini-giorno:edit`, la fotografia si rifà
alla nuova chiusura).
**B6. Chiusura offline**: → **sì, con avviso**: «Le ore si fotografano quando il rapportino arriva al server. Se le ore
degli operai non sono ancora arrivate, dovrai riaprirlo e richiuderlo.»
**B7. Ore nella bozza**: → **solo i nomi**, con «ore al ritorno della rete»; niente calcolo dalle ore locali (fuori
scopo, richiederebbe di rifare sul telefono il raggruppamento per squadra del server).
**B8. Quali giorni**: → **qualsiasi giorno non futuro** mai aperto con la rete (stesso meccanismo di oggi), con la stessa
etichetta «Bozza sul telefono».
