# Modulo Maestranze e ore

> Stato: **bozza** da confermare con Jorge (scritta da Alex con Claude). Voce **1.12** di [roadmap.md](../roadmap.md),
> divisa in quattro parti: **1.12a** elenco personale ✅, **1.12b** ore del giorno e conferma ✅, **1.12c** squadre e
> cassa integrazione ✅, **1.12d** foto delle attività ✅ (1.12b-d in un'unica PR impilata su 1.12a, ADR 0042);
> **1.12e** cassa integrazione proposta da operaio e caposquadra, con il motivo ✅; **1.12i** import ed export in
> Excel dell'elenco e filtri «In questo cantiere» / «In altri cantieri» ✅. **Alex ha confermato il 14/12/2026** le
> voci 1.12f, 1.12h e 1.12i (si possono sviluppare anche con la scheda in bozza); la **1.12g** (mezzi di subappaltatori
> e cottimisti) non si fa qui: «i mezzi li inseriremo in Attrezzature», da progettare nella voce 1.16. Fonte: Beta di Alex (modulo `mae`) e il suo documento di
> specifica (`Jorge.md`, §5.4, §8.1, §15.2). È la priorità n. 1 per le prove di fine dicembre 2026.

**Scopo.** In cantiere, ogni giorno, l'operaio (dal telefono) segna le sue ore e cosa ha fatto, il caposquadra le
segna per la sua squadra e il capocantiere le conferma; l'ufficio vede dal PC le ore effettive e il loro costo.
Tutto funziona anche senza rete. Si parte dall'**elenco del personale** (1.12a), su cui poggiano le ore.

## Entità e campi
Tabella `workers` (**V15**, elenco personale; RLS, colonne di sincronizzazione): `kind` (`company` ditta /
`subcontract` subappalto / `piecework` cottimo), `first_name`, `last_name`, `qualification`, `company_name` (la ditta,
obbligatoria per subappalto e cottimo, vuota per la ditta), `hourly_cost`, `phone`, `email`, `active`, `site_id`
(cantiere su cui è impegnata, vuoto = disponibile; una persona non attiva non è impegnata), `site_from` e
`site_until` (da quando e fino a quando è impegnata, **V31**, facoltative, vuote se disponibile; la fine non precede
l'inizio), `team_leader` (è
caposquadra), `team_leader_id` (il suo caposquadra, che deve avere `team_leader`), `user_id` (utente collegato, claim
`sub`, unico tra le persone attive: così l'operaio che entra vedrà le *sue* ore), `notes`.
**Utenti operaio e caposquadra**: quando si crea o si modifica un utente con ruolo `operaio` o `caposquadra`
(invito, import da file, cambio ruoli) la sua scheda persona nasce da sola, collegata all'utente (`user_id`), con
qualifica «Operaio»/«Caposquadra», costo orario 0 (da completare) e ditta come tipo. Si crea una volta sola: se la scheda
esiste già, anche cancellata, non viene ricreata. Per gli utenti già presenti, `POST /api/users/allinea-persone`
(`users:manage` o `maestranze-elenco:edit`, idempotente) crea le schede mancanti; l'elenco lo chiama all'apertura.
Un errore nella creazione della scheda non blocca mai l'utente.
Cantiere e caposquadra si verificano nel servizio sulla stessa azienda, perché le chiavi esterne non applicano la RLS.

Tabella `work_hours` (**V16**, ore del giorno; RLS, sincronizzazione): una riga per **persona, cantiere e giorno**
(unica su `site_id`, `worker_id`, `work_date`), `id` calcolato sul dispositivo da persona, cantiere e giorno (lo
stesso su due dispositivi offline; il server unisce comunque per chiave naturale). Campi separati per chi scrive, così
non si sovrascrivono mai a vicenda:
- `worker_hours`, `worker_activity`, `worker_sent_at` (scritti dall'operaio o dal caposquadra per lui);
- `manager_hours`, `manager_activity` (scritti dal capocantiere);
- `worker_cig_hours`, `worker_cig_reason` (cassa integrazione **proposta** dall'operaio o dal caposquadra per lui,
  1.12e, **V28**);
- `cig_hours`, `cig_reason` (cassa integrazione del capocantiere, es. pioggia: 4 h lavoro + 4 h CIG; vuota = vale
  la proposta). Motivi: `rain` pioggia, `snow_frost` neve o gelo, `wind` vento forte, `heat` caldo eccessivo,
  `other` altro; con ore di cassa integrazione il motivo è obbligatorio e ore lavorate + cassa integrazione non
  superano 24;
- `confirmed_by`, `confirmed_at`; `entered_by` (chi ha inserito per ultimo).

**Ore effettive** = `manager_hours` se presenti, altrimenti `worker_hours`. Se le due sono diverse, quelle
dell'operaio restano visibili **in giallo**. Costo = ore effettive × `hourly_cost` (servirà poi ai Costi industriali).
**Cassa integrazione effettiva** = quella del capocantiere se l'ha scritta, altrimenti la proposta (anche nel
rapportino del giorno); se ore o motivo sono diversi, la proposta resta visibile in giallo. Per ora è **senza
costo**; resta separata dalle ore lavorate, così un costo orario della cassa integrazione (revisione vicina) si
moltiplicherà direttamente per le ore effettive.

## Ruoli e permessi
Nessun permesso nuovo: le voci di menu esistono già in `VociMenu` (`maestranze-ore`, `maestranze-squadra`,
`maestranze-personale`, `maestranze-subappalto`, `maestranze-elenco`).
- **Elenco personale (1.12a)**: `GET /api/workers` e `GET /api/workers/{id}` con `maestranze-elenco:view`, `PUT`/`DELETE /api/workers/{id}` con
  `maestranze-elenco:edit`. L'elenco è di tutta l'azienda (nessun ambito «assegnati»): serve per spostare le persone
  tra i cantieri. Contiene il costo orario, quindi l'operaio e il caposquadra non lo leggono.
- **Ore** (1.12b-c): `GET /api/work-hours/mine` (`maestranze-ore:view`), `GET /api/work-hours/team`
  (`maestranze-squadra:view`), `GET /api/work-hours?siteId=&from=&to=` (`maestranze-personale:view` per la ditta,
  `maestranze-subappalto:view` per subappalto e cottimo), `PUT /api/work-hours/{id}` con `role` = `worker` o `manager`
  nel corpo, `DELETE /api/work-hours/{id}` (solo capocantiere). Nessun costo orario nelle risposte.
- **Operaio** (1.12b): `maestranze-ore` → vede e scrive solo le righe della persona collegata al suo utente, sul
  cantiere su cui è impegnata, non nel futuro e non dopo la conferma.
- **Caposquadra** (1.12b): in più `maestranze-squadra` → scrive le ore della sua squadra (sempre da confermare).
- **Capocantiere, Manager, Proprietà** (1.12b): `maestranze-personale` / `-subappalto` → confermano e
  correggono le ore; ambito «assegnati» o «tutti» come per i cantieri. Le pagine delle ore usano i loro endpoint
  `/api/work-hours`, senza costo orario.
- **Amministrativo**: secondo la specifica di Alex gestisce l'elenco personale e i costi, ma il modello di ruolo
  attuale gli dà solo l'area DIREZIONE (`maestranze-elenco` è in COORDINAMENTO). **Da decidere con Jorge**: aggiungere
  `maestranze-elenco:edit` al modello «amministrativo» (nuova versione in `ModelliRuolo`). Per ora non cambiato.

## Schermate
- **Elenco personale** (1.12a, `/maestranze/elenco`): filtri Tutti / Ditta / Subappalto / Cottimo / Disponibili /
  Non attivi con i conteggi, ricerca per nome, qualifica o ditta, filtro per cantiere; riga con nome, qualifica,
  etichetta «Caposquadra», tipo e ditta, cantiere (o «Disponibile») con sotto «dal … · fino al …» («fino a data da
  definire» se manca la fine, «scaduto il …» in rosso se è passata: la persona resta impegnata finché l'ufficio non la
  rilascia), costo orario. Filtro «Impegnati». Impegnando o cambiando cantiere, «dal» è oggi e «fino al» la fine
  prevista del cantiere, modificabili dalla scheda. Scheda in sola lettura →
  «Modifica» (o «Elimina» con conferma), «Aggiungi persona», selezione multipla con «Impegna sul cantiere» e
  «Rilascia», nomina del caposquadra dalla scheda. Su telefono le righe vanno su due livelli.
  **Dalla 1.12i**: scelto un cantiere, compaiono i filtri **«In questo cantiere»** (chi è impegnato lì, come prima) e
  **«In altri cantieri»** (chi è impegnato su un altro cantiere), con i conteggi, combinabili con gli altri filtri.
  Menu **«Excel»**: «Esporta in Excel» scarica un vero file .xlsx delle persone mostrate (con i filtri) con le colonne
  Cognome, Nome, Tipo, Ditta, Qualifica, Costo orario, Telefono, Email, Attiva, Cantiere («Disponibile» se libera),
  In cantiere dal, Fino al, Caposquadra, Note; «Importa da Excel» (solo `maestranze-elenco:edit`) legge un .xlsx o
  .csv con le stesse colonne (servono almeno Cognome e Nome) e mostra l'anteprima riga per riga: nuova, da
  aggiornare, invariata o scartata con il motivo (tipo sconosciuto, ditta mancante per subappalto e cottimo, costo,
  email o date non valide, cantiere non trovato tra quelli aperti, persona ripetuta nel file, omonimi senza email né
  ditta). Chi è già in elenco si riconosce dall'**email** o da **cognome, nome e ditta** e viene aggiornato, non
  duplicato; una cella vuota non cancella il dato che c'è; «Disponibile» nella colonna Cantiere rilascia la persona;
  un cantiere nuovo vale da oggi fino alla fine prevista del cantiere, se le date non sono nel file. La colonna
  Caposquadra è solo informativa (il caposquadra si nomina dalla scheda o dalle squadre) e il cantiere di chi è in
  squadra non cambia (avviso «si cambia da Gestione squadre»). Le righe confermate passano dalla outbox come le
  modifiche a mano: nessun endpoint nuovo, funziona anche offline.
- **Le mie ore** (1.12b, telefono): giorno con frecce ‹ ›, ore con pulsanti + e −, lavorazione svolta (testo),
  cassa integrazione con + e − e il motivo da scegliere (1.12e; senza motivo non si invia), stato dell'invio
  (orologio / spunta), pulsante «Invia al capocantiere».
- **La mia squadra** (1.12c, caposquadra): elenco della squadra, «Metti le mie ore e attività a tutta la squadra»
  (anche la cassa integrazione con il motivo, 1.12e), poi correzione persona per persona, «Invia al capocantiere».
- **Personale della ditta** (1.12b, capocantiere): tabella del giorno o della settimana con ore operaio e ore
  capocantiere affiancate, giallo dove differiscono, «Conferma le ore del giorno», cassa integrazione (1.12c; dalla
  1.12e la proposta dell'operaio compare nel campo vuoto, il capocantiere la conferma o scrive ore e motivo suoi),
  filtri, ordine per persone o per squadre. Su PC si scrive da tastiera.
- **Subappalto e cottimo** (1.12b): stessa tabella, con «Aggiungi dall'elenco» per la giornata.
- Esporta in Excel delle ore (CSV).

## Offline
Tabelle Dexie `workers` (1.12a, `version(6)`, cancellata all'uscita), `work_hours` e `work_hours_views` (1.12b,
`version(7)`: righe e ultima risposta di ogni pagina, per aprirla offline); scritture dalla outbox,
idempotenti (`PUT /api/workers/{id}`, `PUT /api/work-hours/{id}`). Sull'elenco vale l'ultima modifica. Sulle ore il
conflitto tipico (operaio e capocantiere sulla stessa riga) non c'è perché scrivono in campi diversi; per lo stesso
campo vince l'ultima modifica. Indicatore «Sei offline – N elementi in attesa» già presente nella base.

## Scelte fatte in attesa di conferma (domande aperte per Alex)
1. Una persona della ditta è impegnata su **un solo cantiere alla volta**? → **Sì** (un solo `site_id`).
   Cambiarlo dopo vuol dire una tabella di assegnazioni al posto della colonna.
2. Dopo la conferma del capocantiere, l'operaio può ancora cambiare le sue ore? → **No** (409); il capocantiere può
   riaprire la riga.
3. Le ore di cassa integrazione hanno un costo per l'impresa? → **No, solo conteggiate** (per ora: dati
   predisposti per un costo orario, 1.12e).
4. Per le foto, Operaio, Caposquadra, Capocantiere e Manager ricevono `attachments:read/write`
   (nuove versioni dei modelli di ruolo, ADR 0042).

## Decisioni del 12/12/2026 (confronto con la Beta, risposte di Alex)
Dal confronto punto per punto con la Beta (modulo `mae`) mancano sei gruppi di funzioni, tutti da fare prima delle
prove di fine dicembre, ciascuno con una voce di roadmap (1.12e-1.12l):
1. Cassa integrazione: la propongono anche operaio e caposquadra (anche per tutta la squadra), con il motivo scelto
   da un elenco (pioggia, neve o gelo, vento forte, caldo eccessivo, altro); il capocantiere conferma, in giallo se
   diversa. Per ora **senza costo**, ma il dato va predisposto per un costo in una revisione vicina (1.12e).
2. Ore del subappalto e del cottimo: **entrambe** le strade, le invia la persona (se ha un utente collegato) oppure le
   scrive il capocantiere (1.12f).
3. Mezzi di subappaltatori e cottimisti: **collegati ad Attrezzature**, non un elenco a parte in Maestranze (1.12g).
   Il 14/12/2026 Alex ha precisato: «i mezzi li inseriremo in Attrezzature» → la 1.12g passa alla voce 1.16
   (Attrezzature), da progettare; in Maestranze non si scrive codice per i mezzi.
4. Costo nel riepilogo della settimana: lo vedono Manager, Amministrativo, Proprietà **e Capocantiere** (1.12h).
5. Amministrativo: gestisce l'elenco personale e i costi (`maestranze-elenco:edit`, 1.12h). Chiude la domanda aperta
   in «Ruoli e permessi».
6. Elenco personale: import ed export in Excel, «In cantiere dal», filtri «In questo cantiere» e «In altri cantieri»
   (1.12i ✅). Dettatura a voce della lavorazione se fattibile con gli strumenti disponibili, altrimenti si decide con
   Jorge (1.12l).
In più rispetto alla Beta su GitHub: foto delle attività nelle ore, funzionamento offline, filtro «Non attivi».

## Squadre di cantiere (voce 1.12m)
Prima la squadra non era un'entità: era «il caposquadra X e chi punta a lui» (`team_leader_id`), senza nome, cantiere
proprio né storico. Dal diagramma UML delle entità e dalle risposte di Alex del 14/12/2026 ([ADR 0060](../decisioni/0060-squadra-di-cantiere.md)):

**Tabelle** (**V32**, RLS e colonne di sincronizzazione):
- `squadre`: `site_id` (cantiere), `name` (es. «Squadra Rossi»), `leader_id` (persona caposquadra, `team_leader`,
  della ditta e attiva), `active`, `notes`.
- `squadra_membri`: `squad_id`, `worker_id`, `valid_from`, `valid_until` (facoltativa), `role` (`leader` / `worker`).
  Dà lo storico: una persona cambia squadra senza perdere il passato.

**Regole** (decise da Alex):
1. Una persona sta in **una sola squadra al giorno**: i periodi non si sovrappongono (409). Per cambiare squadra si
   chiude il periodo e se ne apre un altro dal giorno dopo.
2. Una squadra **non cambia cantiere**: se ne crea una nuova e la vecchia si disattiva (422 al tentativo). Disattivandola, i periodi
   ancora aperti dei suoi membri finiscono ieri (o spariscono se iniziavano oggi), così le persone entrano subito nella nuova.
3. Il **costo orario resta sulla persona**; la squadra non ha costo.
4. Il cantiere della persona della ditta **è quello della sua squadra** (voce 1.12o, [ADR 0062](../decisioni/0062-rapportini-e-lista-su-squadre.md)):
   chi non è in squadra, perché senza caposquadra non può entrarci, conserva il cantiere salvato nella scheda.
5. In squadra c'è **solo il personale della ditta**; subappalto e cottimo restano fuori squadra (422), con la scheda
   della ditta nel rapportino. *(Risposta «sì» di Alex alla domanda sulle squadre dei subappaltatori, letta come
   conferma della proposta «fuori squadra»: da riconfermare se l'intenzione era l'opposto.)*
6. La **gestione è del capocantiere** (di default); nessun permesso nuovo: `maestranze-elenco:view` per leggere e
   `maestranze-elenco:edit` per scrivere, che il modello «capocantiere» ha già. Un'azienda può darli ad altri dai Ruoli. Con un ruolo a dati «assegnati» vede e modifica solo le squadre dei suoi cantieri (le altre: elenco
   senza di esse, 404 in scrittura, `DELETE` senza effetto).
7. Il caposquadra è un membro `leader` creato dal servizio quando lo si imposta o lo si cambia (il vecchio periodo si
   chiude il giorno prima; se era iniziato oggi sparisce). `leader` solo per il caposquadra della squadra. Dalla voce
   1.12p ([ADR 0063](../decisioni/0063-caposquadra-si-imposta-dopo.md)) la squadra **nasce senza caposquadra** (`leader_id`
   facoltativo, V34): lo si sceglie dopo, dalla tabella dei membri.

**API** (permessi sopra; upsert idempotente `PUT`, `DELETE` logico idempotente → 204): `GET /api/squads`,
`PUT|DELETE /api/squads/{id}`, `GET /api/squad-members`, `PUT|DELETE /api/squad-members/{id}`. Cancellare una squadra
toglie anche i suoi membri. Cantiere e persone si verificano sulla stessa azienda nel servizio, perché le chiavi esterne
non applicano la RLS.

**Dati esistenti**: la migrazione V32 crea «Squadra <cognome>» per ogni caposquadra attivo della ditta con un cantiere,
con lui (`leader`) e le persone della ditta che lo hanno come `team_leader_id` (periodo da `site_from`, o da oggi, fino a
`site_until`). Non modifica `workers`.

## Pagina «Gestione squadre» (voce 1.12n)
Voce di menu **Maestranze → Gestione squadre** (`/maestranze/squadre`, `features/maestranze/gestione-squadre.page.ts`),
distinta da «La mia squadra» (`/maestranze/squadra`, le ore della squadra del caposquadra). Guardia
`maestranze-elenco:view`; le scritture si vedono solo con `maestranze-elenco:edit`. Nessun permesso nuovo.

- **Elenco**: squadre raggruppate per cantiere, ciascuna con caposquadra e numero di persone in squadra oggi; filtro per
  cantiere e interruttori «Mostra le squadre disattivate» e «Mostra lo storico» (i periodi chiusi).
- **Squadra**: nome, cantiere, attiva, note; il caposquadra non è nel popup: si imposta dopo dalla tabella dei membri
  («Imposta caposquadra», solo per chi è segnato caposquadra nell'elenco personale; il precedente esce dalla squadra). Il cantiere si sceglie
  solo alla creazione. Disattivandola un avviso dice quante persone escono; la copia locale chiude i periodi aperti come
  fa il server.
- **Membri**: «Aggiungi persona» (solo personale della ditta, periodo dal–al), «Chiudi il periodo» (ultimo giorno in
  squadra) e «Cambia squadra» (chiude qui e apre il periodo nella nuova squadra il giorno dopo). Il caposquadra non si
  sposta da qui: si cambia dalla squadra. Le sovrapposizioni si segnalano prima di inviare; il server resta
  l'arbitro (409, 422).
- **Offline**: tabelle Dexie `squads` e `squad_members` (`version(16)`), con i nomi delle entità del backend perché la
  outbox e `sync/changes` le trovano da lì; scritture solo da `enqueue()` (`squadre.service.ts`), cancellate all'uscita
  con tutte le altre. Il caposquadra come membro `leader` lo crea il server: offline compare dopo la prima
  sincronizzazione.

## Correzioni dopo la prova (voce 1.12p)
[ADR 0063](../decisioni/0063-caposquadra-si-imposta-dopo.md): il caposquadra si imposta dopo (V34, `leader_id`
facoltativo; senza, la squadra non ha chi scrive le ore dei suoi e non riceve compiti di squadra); «Aggiungi persona»
propone solo persone **libere** (nessun periodo in corso o futuro in una squadra); l'etichetta del primo campo dei popup
non è più tagliata (spazio sopra il contenuto di ogni finestra).

## Rapportino, lista da fare e cantiere sulle squadre (voce 1.12o)
[ADR 0062](../decisioni/0062-rapportini-e-lista-su-squadre.md). La squadra è l'entità di 1.12m in ogni punto che prima
usava «il caposquadra X»:
- **Cantiere della persona**: per la ditta è quello della squadra in cui sta nel giorno; senza squadra resta quello
  della scheda (`site_id`, `site_from`, `site_until`), modificabile dall'elenco personale. Chi è in squadra non lo cambia
  da lì (il server ignora il campo, la scheda mostra il cantiere della squadra in sola lettura con il rimando a
  «Gestione squadre»). `GET /api/workers` restituisce `siteId` effettivo e, per chi è in squadra, `squadId` e
  `squadName`; l'elenco mostra per ogni persona della ditta il cantiere e la squadra, o «Senza squadra».
  Con un ruolo a dati «assegnati» il **nome** di una squadra di un cantiere fuori ambito non arriva (resta `squadId`: la
  persona è «in una squadra di un altro cantiere» e non si sposta da lì), come `/api/squads` non la elenca.
- **Ore**: «La mia squadra» è la squadra di cui il caposquadra è il capo oggi. Il caposquadra scrive le ore di chi è
  nella sua squadra **quel giorno**; per una riga nuova il cantiere deve essere quello della squadra della persona in
  quel giorno (422 altrimenti). `PersonaOre` porta `squadId`, `squadName` e `teamLeaderId` (il caposquadra della
  squadra, nullo per lui stesso).
- **Rapportino e lista da fare**: vedi [rapportini](rapportini.md).
- **Dati esistenti**: V33 traduce `group_key`, la fotografia dei rapportini chiusi e `assignee_teams`; il resto resta
  come era e si legge come vecchio id del caposquadra.
- `workers.team_leader_id` non è più usato: il campo «Il suo caposquadra» è tolto dalla scheda persona. La colonna
  resta in tabella.

## Fuori scopo (per ora)
Scheda completa HR (contratto, IBAN, scadenze, vestiario), corsi e attestati letti con IA, ferie e malattia,
richieste di personale (voce 1.20), pull da `sync/changes`, scelta dell'utente collegato da un elenco (oggi si scrive
l'identificativo, come il responsabile del cantiere). Import da Excel (1.12i ✅), dettatura e invio delle ore da parte
dei subappaltatori non sono più fuori scopo: voci 1.12f-1.12l. I mezzi dei subappaltatori stanno in Attrezzature.

## Note e dipendenze
Dipende da Cantieri (1.9): `site_id` è una chiave esterna verso `sites`, senza dipendenze Java tra i pacchetti
(`maestranze/` verifica il cantiere con una query propria e l'ambito con `AmbitiDati`). Le foto (1.12d) usano gli
allegati con coda offline (`entityType = work_hours`) e il controllo di riga registrato da `FotoOreConfig`.
Dati riservati (costi, ore delle persone): 🔐 `/security-review`.

## Fatto quando
1.12a: migrazione V15 con RLS, backend con test (isolamento tra aziende, `DELETE` ripetuto, cantiere e caposquadra
della stessa azienda, ditta obbligatoria per subappalto, utente collegato una volta sola, permessi), frontend con
Dexie, documentazione. 1.12b-d: migrazione V16 con RLS, test (`OraLavoroControllerTest`: chi scrive cosa, conferma
e giallo, squadra, cassa integrazione, stessa riga con due id, tipi visibili al capocantiere, isolamento tra aziende,
`DELETE` ripetuto, foto con controllo di riga), pagine con Dexie e outbox, esportazione CSV, documentazione.
1.12m: migrazione V32 con RLS e riporto dei dati, test (`SquadraControllerTest`: isolamento tra aziende, `DELETE` ripetuto,
una squadra al giorno, cantiere fisso, solo personale della ditta, cambio di caposquadra), documentazione e ADR 0060.
1.12e: migrazione V28, test (proposta con motivo obbligatorio e valido, al massimo 24 ore, conferma o modifica del
capocantiere in giallo, caposquadra solo per la sua squadra), motivo nel CSV, documentazione.
1.12i: solo frontend, nessuna migrazione; test della logica (`personale.excel.spec.ts`: export, riconoscimento senza
duplicati, riga esportata e reimportata invariata, cantiere e rilascio, chi è in squadra, righe scartate con il
motivo) e dei filtri (`personale.filtri.spec.ts`), documentazione.
