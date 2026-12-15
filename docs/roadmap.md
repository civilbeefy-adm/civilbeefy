# Roadmap di Civil Beefy

Questo file è la **fonte di verità** del lavoro da fare. Una pull request = una voce di questa
tabella = una sessione. Ogni modulo ha un file piccolo in [moduli/](moduli/) (scopo, entità,
permessi, schermate, offline, fuori scopo): si conferma **prima** di scrivere il codice, e si
aggiorna nella stessa PR se le scelte cambiano. Modello: [moduli/_modello.md](moduli/_modello.md).

Se una voce non sta in una sessione di lavoro, va spezzata qui prima di cominciare.

## Come avviare una sessione di lavoro

0. **Lavagna**: all'inizio `/coordina` (o `.github/scripts/task.sh stato`) mostra i task in corso e quelli liberi che non
   confliggono; `task.sh prendi <id>` lo prende ([ADR 0051](decisioni/0051-lavagna-dei-task.md)). `CLAUDE_UTENTE` identifica l'utente.
1. Una **sessione nuova per ogni pull request**.
2. Prompt di partenza con il numero della voce, ad esempio: «Voce 1.2 della roadmap, modulo
   `docs/moduli/clienti.md`. Segui il ricettario in CLAUDE.md.»
3. Sulle voci grandi: **prima il piano**, poi il codice.
4. Chiusura: `/code-review` (livello `medium`; `high` solo su RLS nuova, allegati, fatturazione e
   pagamenti), poi `/simplify`; `/security-review` sulle voci marcate 🔐.
5. Aggiorna lo **stato** della voce in questo file nella stessa PR.

## Legenda

Stato: ⬜ da fare · 🟨 iniziata o parziale (chi la sta lavorando adesso lo dice la lavagna, non questa colonna) · ✅ fatto · ⏸️ in attesa di una decisione esterna.

🔐 = passa da `/security-review`. La colonna *Migr.* è il numero Flyway **previsto**, un promemoria:
il numero reale è il prossimo libero segnalato dall'hook `SessionStart`
([ADR 0013](decisioni/0013-numerazione-migrazioni.md)).

---

## Fase 0 — Base in produzione

| PR | Contenuto | Migr. | Stato |
|----|-----------|-------|-------|
| 0.1 | Environment `production`, server preparato e primo Deploy verde ([deploy-cloud.md](deploy-cloud.md)) | — | ✅ |
| 0.2 | Installazione pulita e accesso alla console ([console-piattaforma.md](console-piattaforma.md#guida-rapida-allaccesso)) | — | ✅ |
| 0.3 | Primo tenant e prima licenza dalla console di piattaforma; privilegi di `civil_beefy_app` ([database.md](database.md)) | — | ✅ |
| 0.4 | ESLint e Prettier nella CI web, budget sulla dimensione del bundle | — | ✅ |
| 0.5 | Documentazione, ripartenza pulita: indice [docs/README.md](README.md), README breve, [mappa dei moduli](mappa-moduli.md), [guida per chi sviluppa](sviluppo.md), indice degli ADR, stati delle schede allineati al codice. Poi: controllo automatico e agente che tengono allineati i documenti | — | ✅ |
| 0.6 | Documentazione: [database.md](database.md) con le tabelle di dominio fino a `V26`, sintesi «in una pagina» in [architettura.md](architettura.md), guide di deploy unite in [deploy-cloud.md](deploy-cloud.md), controllo di allineamento (`controlla-doc.sh`) | — | ✅ |
| 0.7 | Agente `doc-allineatore`: a fine sviluppo allinea i documenti sotto `docs/` alla diff ([ADR 0053](decisioni/0053-agenti-di-progetto.md)) | — | ✅ |

## Fase 1 — Funzionalità dell'applicativo (verticale: imprese edili e di cantiere)

Scelta del verticale: [ADR 0030](decisioni/0030-verticale-edilizia.md). L'applicazione parte vuota:
le funzionalità si definiscono qui, una alla volta. Per ognuna si scrive prima un file in
[moduli/](moduli/) dal [modello](moduli/_modello.md), si conferma, e solo dopo si apre la PR.

| PR | Contenuto | Migr. | Stato |
|----|-----------|-------|-------|
| 1.1 | Scegliere il verticale e scriverlo in un ADR ([ADR 0030](decisioni/0030-verticale-edilizia.md)) | — | ✅ |
| 1.2 | [Anagrafica azienda](moduli/anagrafica-azienda.md) 🔐 | V2 | ✅ |
| 1.3 | [Contratto](moduli/contratto.md) 🔐 (console: contratto firmato per azienda, bucket S3 dedicato) | V3 | ✅ |
| 1.4 | [Dashboard clienti](moduli/dashboard-clienti.md) 🔐 (console: clienti, ricavi, costi inseriti a mano, margine). Clienti, costi, CSV; seconda consegna: ricavi attesi e incassati, entrate ricorrenti, margine, pagamenti in ritardo, contratti in scadenza | V4 | ✅ |
| 1.5 | [Condizioni economiche](moduli/condizioni-economiche.md) 🔐 (console: prezzo, quota mensile e pagamenti per azienda, solo per i due amministratori). In tre PR: **1.5a** dati e API, **1.5b** processo giornaliero/sospensione/email, **1.5c** schermate (scheda Economia, pagina Pagamenti, ritardo nell'elenco aziende) | V5, V29 | ✅ |
| 1.6 | [Errori](moduli/errori.md) 🔐 (console: avvisi ed errori dell'API raccolti da Logback, raggruppati per impronta, conservati 30 giorni) | V6 | ✅ |
| 1.7 | Navigazione a menu e sottomenu (frontend): definizione unica `core/layout/menu.config.ts`, due disposizioni a scelta (laterale chiara riducibile con ricerca rapida Ctrl+K, e barra superiore con tendine, ADR 0039), voci senza modulo come pagina «In arrivo», permessi per voce `<voce>:view`/`<voce>:edit` (sostituiscono `management:view` e `site:*`) e `roles:manage`. Scelte B e D, le altre tolte; selettore «Layout» nella testata | — | 🟨 |
| 1.7b | Terza disposizione del menu, «pannello» ([ADR 0061](decisioni/0061-menu-pannello-terza-disposizione.md)): barra tonale a tre stati (aperta, ridotta alle icone, chiusa in un pulsante tondo) con barra chiara sul bordo; adattata da una sidebar condivisa, con solo Material e colori del tema; terza scelta nel selettore «Layout». Solo frontend | — | ✅ |
| 1.7c | Pannello: goccia animata che raccorda la voce attiva alla barra, barra chiara a sinistra, logo come pulsante per chiudere e riaprire il menu, sottomenu e stati animati ([ADR 0061](decisioni/0061-menu-pannello-terza-disposizione.md)). Solo frontend | — | ✅ |
| 1.7d | Pannello: sottomenu con linea e puntino acceso sulla pagina attiva, voce e gruppo che si accendono subito al clic (senza attendere la navigazione), goccia che raggiunge subito il gruppo toccato ([ADR 0061](decisioni/0061-menu-pannello-terza-disposizione.md)). Solo frontend | — | ✅ |
| 1.8 | [Dashboard](moduli/dashboard.md): pagina iniziale per permessi al posto di «Home». **1.8a** struttura, blocchi, indicatori e semaforo, ricerca ✅; **1.8b** personalizzazione sul server per utente ✅; **1.8c** barra «Chiedi» con l'assistente 🔐; **1.8d** numeri veri dai moduli fatti (Operativa di oggi, rapportino, ore e presenze, semaforo, scadenze, segnalazioni, Numeri, Costi operativi) ✅; dopo: fatturato e incassi dalla Contabilità 1.17c, costi industriali 1.17a nel semaforo | V9 (1.8b) | 🟨 |
| 1.9 | [Cantieri e nomine](moduli/cantieri.md) 🔐: elenco con semaforo costi/tempi, scheda (dati, nomine, contatti esterni), ambito «assegnati» per i responsabili, offline con outbox. Il blocco semaforo della Dashboard è in 1.8d. **1.9b** scheda cantiere senza il pannello di andamento (avanzamento e tempi, costi, fatturazione) sopra le schede, solo front-end ✅. Resta: pull da `sync/changes`, allegati | V10 | 🟨 |
| 1.9c | Cantieri, scheda Nomine rivista: **incarico «Capocantiere»**, nomine **in colonna**, ogni riga con **scelta tra gli utenti dell'azienda o nome nuovo** (`appointments` → `{ name, user_id? }`, il vecchio formato resta leggibile, nessuna migrazione dei dati), endpoint di sola scelta degli utenti con `cantieri-nomine:edit`, copia Dexie per l'offline. 🔐 Scheda: [cantieri](moduli/cantieri.md#nomine-in-colonna-con-scelta-da-utenti-voce-19c); il Capocantiere scelto tra gli utenti diventa anche responsabile del cantiere, da confermare con Alex | — | ✅ |
| 1.9d | Cantieri, scheda Dati: **Responsabile scelto dall'elenco utenti** al posto dell'identificativo, coerente con il Capocantiere di 1.9c (`manager_id`, ambito «assegnati»). Poggia su 1.9c. Solo frontend | — | ✅ |
| 1.10 | [Gantt](moduli/gantt.md) ✅ (base): attività del cronoprogramma per cantiere, diagramma con `@worktile/gantt`, aggiunta/modifica/spostamento/eliminazione, offline con outbox | V11 | ✅ |
| 1.10b | Gantt, struttura: sottoattività e raggruppamenti (WBS) con date e avanzamento calcolati dai figli, milestone, collegamenti trascinando tra le barre con i quattro tipi (FS, SS, FF, SF) e il ritardo, linea di oggi, colore e responsabile | V12 | ✅ |
| 1.10c | Gantt, pianificazione: calendario lavorativo (weekend, festivi, ferie), percorso critico, ricalcolo delle successive, ordinamento delle righe trascinando | V13 | ✅ |
| 1.10d | Gantt, controllo: baseline e confronto con il reale (voce «Confronto»), WBS come vista (voce «WBS»), esportazione PDF/immagine e stampa | V14 | ✅ |
| 1.11 | [Preventivo costi](moduli/preventivo-costi.md) (console: costi di esercizio previsti, confronto tra server con Docker e Kubernetes e tra database in Docker e gestito; voce «Preventivo» del menu della console, dopo «Costi»; solo frontend, senza API né migrazioni) | — | ✅ |
| 1.12 | [Maestranze e ore](moduli/maestranze.md) 🔐 (priorità per le prove di fine dicembre 2026; divisione da confermare con Jorge). **1.12a** elenco personale: persone della ditta, subappalto e cottimo, qualifica e costo orario, caposquadra, impegno sul cantiere anche con selezione multipla, offline con outbox ✅; **1.12b** ore del giorno (operaio, capocantiere, conferma, ore in giallo), «Le mie ore», «Personale della ditta» e «Subappalto e cottimo», esporta in Excel ✅; **1.12c** «La mia squadra» e cassa integrazione ✅; **1.12d** foto delle attività, con controllo di riga degli allegati (ADR 0042) ✅ | V15 (1.12a), V16 (1.12b-d) | ✅ |
| 1.12e | Maestranze, confronto con la Beta (12/12/2026): **cassa integrazione proposta da operaio e caposquadra** (anche per tutta la squadra) con **motivo** (pioggia, neve o gelo, vento forte, caldo eccessivo, altro), conferma del capocantiere, in giallo se diversa; ore di cassa integrazione ancora senza costo, ma predisposte per un costo orario in una revisione vicina. Scheda: [maestranze](moduli/maestranze.md) | V28 | ✅ |
| 1.12f | Maestranze, Beta: **ore inviate dalle persone del subappalto e del cottimo** (utente collegato, «Da verificare», conferma del capocantiere) accanto a quelle scritte dal capocantiere | da prenotare | ⬜ |
| 1.12g | Maestranze, Beta: **mezzi di subappaltatori e cottimisti** con le loro ore, sotto un operaio o senza operaio, riepilogo «Mezzi della settimana», **collegati ad Attrezzature** (dipende da 1.16) | da prenotare | ⬜ |
| 1.12h | Maestranze, Beta: **costo nel riepilogo della settimana** (ore × costo orario, totali) per Manager, Amministrativo, Proprietà e Capocantiere; contatore «uguali · diverse · senza foglio»; **Amministrativo** con gestione dell'elenco personale e dei costi (nuova versione dei modelli di ruolo) | — | ⬜ |
| 1.12i | Maestranze, Beta: elenco personale **importa ed esporta in Excel** (.xlsx, aggiorna senza duplicare, righe con errori segnalate), filtri **«In questo cantiere»** e **«In altri cantieri»** | da prenotare | ⬜ |
| 1.12l | Maestranze, Beta: **dettatura a voce** della lavorazione svolta (Le mie ore, La mia squadra). Se gli strumenti disponibili non bastano, si rimanda e si decide con Jorge | — | ⬜ |
| 1.12m | Maestranze, dal diagramma UML delle entità: **squadra di cantiere come entità**, parte database e API: `squadre` e `squadra_membri` con storico dal–al, una squadra al giorno per persona, squadra fissa sul cantiere, solo personale della ditta, gestione al capocantiere, riporto dei dati esistenti (una squadra per caposquadra). Decisioni di Alex del 14/12/2026 ([ADR 0060](decisioni/0060-squadra-di-cantiere.md)). Scheda: [maestranze](moduli/maestranze.md#squadre-di-cantiere-voce-1-12m) | V32 | ✅ |
| 1.12n | Maestranze, squadre: **pagina «Gestione squadre»** per il capocantiere (crea squadra, caposquadra, membri con periodo, chiusura e cambio squadra; storico), tabelle Dexie `squads` e `squad_members` (i nomi delle entità del backend, come vuole la outbox), offline con outbox. Poggia su 1.12m. Scheda: [maestranze](moduli/maestranze.md#pagina-gestione-squadre-voce-112n) | — | ✅ |
| 1.12o | Maestranze e Rapportini, squadre: **`group_key` del rapportino e `assignee_teams` della lista da fare su `squad_id`** (la squadra è l'id della squadra, attiva e dello stesso cantiere), cantiere della persona della ditta derivato dalla squadra del giorno (senza squadra resta quello della scheda), ore e rapportini per squadra e cantiere, migrazione dei dati (V33). 🔐 Poggia su 1.12n e tocca 1.13. [ADR 0062](decisioni/0062-rapportini-e-lista-su-squadre.md); schede: [maestranze](moduli/maestranze.md#rapportino-lista-da-fare-e-cantiere-sulle-squadre-voce-112o), [rapportini](moduli/rapportini.md) | V33 | ✅ |
| 1.12p | Maestranze, squadre, dopo la prova di Gestione squadre: **il caposquadra si imposta dopo** (la squadra nasce senza, dalla tabella dei membri si sceglie chi la guida), **solo persone libere** nell'elenco di chi si aggiunge, etichetta del primo campo dei popup non più tagliata. Modifica il punto 5 di [ADR 0060](decisioni/0060-squadra-di-cantiere.md): `leader_id` diventa facoltativo. Poggia su 1.12n e 1.12o. [ADR 0063](decisioni/0063-caposquadra-si-imposta-dopo.md) | V34 | ✅ |
| 1.13 | [Rapportini](moduli/rapportini.md) 🔐 (priorità n. 2 per le prove di fine dicembre 2026, poggia su 1.12). **1.13a** rapportino del giorno (ADR 0043): presenti e ore dalle ore del giorno raggruppati per squadra e ditta, meteo, lavorazioni per gruppo, note, chiusura con fotografia dei presenti, archivio per settimana e mese, esporta in Excel, offline con outbox ✅; **1.13b** racconti a voce registrati anche offline, trascritti e smistati con IA come proposta modificabile, audio cancellato alla chiusura ✅; **1.13c** lista da fare con squadre, persone, attrezzature, foto e posizione, giro dal Manager, esiti in «Le mie ore» (compiti di squadra: solo il caposquadra) e notifiche ✅ (ADR 0047) | V17 (1.13a), V23-V24 (1.13b-c) | ✅ |
| 1.14 | [Materiali e DDT](moduli/materiali-ddt.md) 🔐 (priorità n. 3 per le prove di fine dicembre 2026, scheda confermata da Alex). **1.14a** elenco materiali e DDT (ADR 0044): carica DDT dal telefono con foto offline, controllo e conferma del capocantiere con movimenti di carico, voce WBS per riga con Duplica e differenza suggerita, Apri e Modifica che sostituisce i movimenti ✅; **1.14b** lettura della foto con IA (automatica all'arrivo della foto, «Leggi con IA», solo campi vuoti, quota e registro dei costi) ✅; **1.14c** materiale usato e giacenza (ADR 0046): scarico dal telefono con voce WBS facoltativa, correzione del capocantiere, colonna «Giacenza» nell'elenco ✅ | V18 (1.14a) | ✅ |
| 1.15 | Dati dell'azienda modificabili dalla Proprietà 🔐 ([ADR 0056](decisioni/0056-dati-azienda-dalla-proprieta.md)): popup dal nome azienda in alto (permesso `company:manage`, ruolo Proprietà v2), avviso alla console con i campi cambiati (campanella, interrogazione ogni 15 s) | V20 | ✅ |
| 1.16 | [Attrezzature](moduli/attrezzature.md) 🔐 (scheda confermata da Alex, ADR 0046). **1.16a** parco di proprietà, inventario di cantiere (carica dal parco per quantità), noleggi e acquisti con maturato, scadenze di revisione, assicurazione e manutenzione, costi visibili anche al capocantiere ✅; **1.16b** segnalazioni (guasto, manutenzione, richiesta) con foto, presa in carico, chiusura con intervento e costo, notifiche al capocantiere e al manager ✅; **1.16c** ore delle macchine dal rapportino e dal registro, una riga per mezzo e giorno, costo ore × costo orario solo per i mezzi di proprietà ✅; **1.16d** registro gasolio: cisterne di cantiere, carichi e rifornimenti ai mezzi vincolati a giacenza e capacità, avviso sotto il 20% (anche come notifica al capocantiere), consumo medio per mezzo, export xlsx, litri × prezzo nei costi del cantiere, carichi con il prezzo corretti da Amministrativo, Manager e capocantiere ✅; 1.16e import da Excel e fatture di manutenzione | V21 (1.16a), V22 (1.16b), V30 (1.16c), V35 (1.16d) | 🟨 |
| 1.17 | [Contabilità](moduli/contabilita.md) 🔐 (scheda confermata da Alex l'11/12/2026, ADR 0049). **1.17a** costi industriali (manodopera, subappalto, materiali, attrezzature e noli, costi a mano e da Excel, SG % e utile %) ✅; **1.17b** contabilità passiva: SAL dei subappaltatori con lucchetto, ripartizione WBS, fornitura e posa, pagamenti ✅; **1.17c** contabilità attiva: SAL, fatture, liste in economia, riserve e accordi bonari, incassi ✅; **1.17d** situazione cantiere «a tutto il…» con colonne contabile e rettificata, lucchetto, storico ed Excel ✅ (ADR 0050); poi 1.17e lettura IA dei documenti contabili | V25 (1.17a-b), V26 (1.17c-d) | 🟨 |
| 1.18 | **Fornitori** 🔐 (dal prototipo: indagine di mercato con anagrafica unificata, lettura di visura, fattura e biglietto con IA, controllo P.IVA; richieste d'offerta a sei stati con offerte e punteggi; chi fa da «ufficio» richieste d'offerta, Amministrativo compreso, da decidere). Scheda da scrivere con `analista-progettista` e da confermare con Alex prima del codice; allegati e IA sul modello di 1.14 | da definire | ⬜ |
| 1.19 | **Archivio** 🔐 (dal prototipo: foto per settimana, contrattualistica con stati, scadenze e importi riservati, stazione appaltante con protocollo e termini e preavviso di 15 giorni). Scheda da scrivere e da confermare con Alex; riusa gli allegati ([ADR 0016](decisioni/0016-archivio-allegati.md)) | da definire | ⬜ |
| 1.20 | **Personale: HR, corsi, ferie e richieste** 🔐 (oggi in «Fuori scopo» di [maestranze](moduli/maestranze.md): scheda HR con contratto, IBAN e scadenze, corsi e attestati, ferie e malattia, richieste di personale, import da Excel). Le voci di menu `maestranze-ferie` e `maestranze-richieste` esistono già in `VociMenu` senza pagina né endpoint. Dati personali sensibili (IBAN, codice fiscale, permessi di soggiorno): scheda e valutazione privacy prima del codice | da definire | ⬜ |

## Fase 2 — Ruoli e permessi configurabili per azienda

[ADR 0035](decisioni/0035-ruoli-e-permessi-dinamici-per-azienda.md) accettata il 04/12/2026 (D1: assegnazioni nel database).
Le questioni D2–D7 sono decise (raccomandazioni accettate il 04/12/2026); resta aperto solo il contenuto dei modelli dei nuovi ruoli operativi, da definire modulo per modulo. Ogni voce è una PR; non si inizia la successiva prima del merge della precedente
(l'ordine è quello della migrazione dell'ADR, sezione 8).

| PR | Contenuto | Migr. | Stato |
|----|-----------|-------|-------|
| 2.1 | Catalogo dei permessi autoregistrante (`ContributoCatalogo`), l'enum `Permesso` diventa il contributo del nucleo, `CatalogoPermessiTest` (ogni `hasAuthority` dei controller è nel catalogo), `GET /api/permissions/catalog`. Nessuna tabella | — | ✅ |
| 2.2 | Tabelle `tenant_roles`, `tenant_role_permissions`, `user_roles`, `audit_ruoli` con RLS e policy dedicate (console, riconciliatore); modelli standard in codice; creazione azienda con i modelli e il ruolo di sistema; seed delle aziende esistenti 🔐 (RLS nuova: revisione `high`) | V7 | ✅ |
| 2.3 | `PermessiEffettiviService` con cache (TTL 60 s, espulsione dopo commit), `RuoloAutoritaConverter` e `/api/me` in modalità `ibrido` (database + claim), metrica delle differenze 🔐 | — | ✅ |
| 2.4 | Backfill dai ruoli compositi dell'ADR 0025 (job da console, idempotente, con anteprima e rapporto) 🔐 | — | ✅ |
| 2.5 | API di ruoli e assegnazioni lato azienda (`roles:manage`), protezione «almeno un titolare del ruolo di sistema» transazionale, nessuna escalation, scrittura in `audit_ruoli`; bloccare il backfill (2.4) o limitarlo ai ruoli nuovi, perché non annulli le modifiche fatte nel database 🔐 | — | ✅ |
| 2.6 | Console di piattaforma: ruoli e assegnazioni sul database (sostituisce le chiamate sui compositi), rimedio di emergenza 🔐 | — | ✅ |
| 2.7 | Frontend: pagina dei ruoli (editor per modulo e livello) e assegnazione dei ruoli nella pagina Utenti; `/api/users` e il selettore dei ruoli sul database; il primo amministratore di un'azienda nuova è titolare del ruolo di sistema 🔐 | — | ✅ |
| 2.8 | Riconciliatore dei modelli: aggiornamento dei ruoli non personalizzati, segnalazione e differenza per quelli personalizzati 🔐 | — | ✅ |
| 2.9 | Passaggio alla sorgente `db` (fine della doppia lettura) e contratto `AmbitoDati`; la prima applicazione dell'ambito sui dati arriva con il modulo cantieri 🔐 | — | ✅ (codice; l'attivazione di `db` in produzione è un interruttore dell'utente, vedi ADR 0035) |
| 2.9b | Ruoli dell'azienda ridotti a Proprietà, Manager, Amministrativo, Capocantiere, Caposquadra, Operaio, Subappaltatore/Cottimista più l'Amministratore (primo utente); `operator` e `viewer` diventano ruoli base tecnici nascosti; permessi per ogni voce di menu e sottomenu con «vede» + Consultazione/Modifica; modelli in nuova versione, il riconciliatore li applica | — | 🟨 |
| 2.9c | Backfill automatico dei ruoli all'avvio dell'API (stesso allineamento della console, solo additivo, ritenta se il provider non risponde; `civil-beefy.security.backfill-ruoli-avvio`): il passaggio a `db` non richiede più il passo manuale dalla console | — | 🟨 (da verificare in CI e in produzione) |
| 2.10 | Pulizia di Keycloak: compositi, client `civil-beefy-ruoli`, ruoli-permesso del realm, permessi v2 del service account, `RealmPermessiTest`, i ruoli base tecnici `operator`/`viewer`, sorgenti `claim`/`ibrido`, backfill; aggiornati ADR 0025, 0027 e 0035 e `gestione-utenti-e-aziende.md` | — | 🟨 (da verificare in CI) |
| 2.11 | Importa utenti da Excel o CSV dalla pagina Utenti (nessuna migrazione, nessun endpoint nuovo). **2.11a** flusso manuale ✅: il file si legge nel browser (`read-excel-file`, MIT), menu per associare colonne e ruoli del file, anteprima modificabile con controlli (campi, duplicati, piano) e ruolo scelto riga per riga, creazione riga per riga con `POST /api/users`, esito e CSV delle righe non importate; **2.11b** ✅ associazione fatta **solo** dall'assistente al caricamento del file (senza assistente, o se non risponde, i menu restano vuoti e si associa a mano): `POST /api/users/import/suggest-mapping` (modulo `utenti/`, via `ia/`; piano con `aiAssistant`, quota e registro dei consumi come l'assistente). Manda solo titoli, la forma di 3 righe (`Xxxxx`, `x@x.xx`, `999`: nessun dato vero) e i nomi dei ruoli, più i valori della colonna del ruolo solo se ripetuti; il risultato riempie gli stessi menu e non crea nulla | — | ✅ |
| 2.12 | [ADR 0045](decisioni/0045-email-come-nome-di-accesso.md): l'email è il nome di accesso (`registrationEmailAsUsername`), così lo stesso nome e cognome può esistere in più aziende. Tolto «nome utente» da invito, importazione e console; `keycloak-setup.sh` lo applica ai realm esistenti; nessuna migrazione del database. **Da verificare in CI** (test di integrazione non eseguiti qui: manca Docker) e con un invito reale su Keycloak | — | 🟨 |
| 2.13 | Il browser non è più una PWA offline: niente service worker nel web, così ogni caricamento serve l'ultima versione; l'offline resta alle app Desktop e Android. Il service worker già installato si rimuove da solo (`ngsw-worker.js` che si annulla), ADR nuovo che supera la scelta «PWA per il web», aggiornati `architettura.md`, `privacy-gdpr.md`, README e `CLAUDE.md`. Solo front-end e documentazione | — | ✅ |

## Fase 3 — Esercizio: rilasci senza interruzioni

[ADR 0036](decisioni/0036-rilascio-senza-interruzioni.md) (accettata il 04/12/2026): si resta su Docker Compose e si elimina
l'interruzione dei rilasci di API e web, con rollback automatico. Ogni voce è una PR, in ordine.

| PR | Contenuto | Migr. | Stato |
|----|-----------|-------|-------|
| 3.1 | ADR 0036 accettata; `healthcheck` di `api`, `web` e `keycloak` nel compose con `depends_on: service_healthy`; il deploy salva il tag precedente e, se la verifica finale fallisce, ripristina le immagini precedenti; `docs/deploy-cloud.md` (nessuna nuova variabile: `.env.example` invariato) | — | 🟨 |
| 3.2 | `infra/deploy/cloud/rilascia.sh` (blu/verde di `api` e `web`: due repliche, attesa dello stato *healthy*, rimozione della vecchia), Caddy con nuovi tentativi di connessione (`lb_try_duration`), arresto graceful dell'API, limite di memoria dell'API, `deploy.yml` che lo usa anche per il ripristino; **da provare su un'installazione di test prima di segnare ✅** | — | 🟨 |
| 3.3 | Regola «migrazioni compatibili con la versione precedente»: controllo in CI sulle istruzioni distruttive delle nuove migrazioni, sezione in ADR 0013 e in `docs/deploy-cloud.md`; indicazione dei rilasci con riavvio di Keycloak fuori orario | — | ⬜ |
| 3.4 | Osservabilità: Loki, Alloy, Prometheus e Grafana ([ADR 0037](decisioni/0037-log-e-metriche-loki-prometheus-grafana.md), accettata dopo la verifica delle licenze). Scritto: servizi nel compose (immagini fisse, limiti di memoria, volumi propri), retention 14/30 giorni, Prometheus con scoperta DNS delle repliche, Grafana su `/grafana` solo dalla rete amministrativa, dashboard e 3 allarmi via email provisionati, log senza dati personali, `deploy-cloud.md` §12. **Da provare su un'installazione di test** (non è stato possibile qui: nessun Docker daemon): avvio dei servizi, scoperta DNS, accesso di Alloy al proxy del socket, allarmi, misura della RAM reale (stima 1–1,5 GB) 🔐 (accesso amministrativo e log) | — | 🟨 |
