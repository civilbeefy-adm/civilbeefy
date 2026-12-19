# Modulo Maestranze e ore

> Stato: **bozza** da confermare con Jorge (scritta da Alex con Claude). Voce **1.12** di [roadmap.md](../roadmap.md),
> divisa in quattro parti: **1.12a** elenco personale ✅, **1.12b** ore del giorno e conferma ✅, **1.12c** squadre e
> cassa integrazione ✅, **1.12d** foto delle attività ✅ (1.12b-d in un'unica PR impilata su 1.12a, ADR 0042);
> **1.12e** cassa integrazione proposta da operaio e caposquadra, con il motivo ✅; **1.12i** import ed export in
> Excel dell'elenco e filtri «In questo cantiere» / «In altri cantieri» ✅; **1.12f** ore inviate dalle persone del
> subappalto e del cottimo ✅; **1.12h** costo della settimana e Amministrativo sull'elenco personale ✅. **Alex ha
> confermato il 14/12/2026** le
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
**Dalla 1.12y** vale anche per il ruolo `subappaltatore` («Subappaltatore / Cottimista»): la scheda nasce nel
**subappalto**, qualifica «Subappaltatore», ditta «Cognome Nome» (il subappalto la richiede; l'ufficio la corregge e
sposta la persona nel cottimo dalla scheda se serve). Così subappaltatori e cottimisti con un utente compaiono
nell'elenco e nei filtri «Subappalto» e «Cottimo».
Cantiere e caposquadra si verificano nel servizio sulla stessa azienda, perché le chiavi esterne non applicano la RLS.

Tabella `work_hours` (**V16**, ore del giorno; RLS, sincronizzazione): una riga per **persona, cantiere e giorno**
(unica su `site_id`, `worker_id`, `work_date`), `id` calcolato sul dispositivo da persona, cantiere e giorno (lo
stesso su due dispositivi offline; il server unisce comunque per chiave naturale). Campi separati per chi scrive, così
non si sovrascrivono mai a vicenda:
- `worker_hours`, `worker_activity`, `worker_sent_at` (scritti dall'operaio o dal caposquadra per lui);
- `manager_hours`, `manager_activity` (scritti dal capocantiere);
- `worker_cig_hours`, `worker_cig_reason` (cassa integrazione **proposta** dall'operaio o dal caposquadra per lui,
  1.12e, **V28**);
- `worker_weather` (meteo della giornata indicato dall'operaio o dal caposquadra per lui: `sunny`, `cloudy`, `rain`,
  `snow`, `wind`, `fog`; facoltativo, 1.12u, **V39**);
- `cig_hours`, `cig_reason` (cassa integrazione del capocantiere, es. pioggia: 4 h lavoro + 4 h CIG; vuota = vale
  la proposta). Motivi: `rain` pioggia, `snow_frost` neve o gelo, `wind` vento forte, `heat` caldo eccessivo,
  `other` altro; con ore di cassa integrazione il motivo è obbligatorio e ore lavorate + cassa integrazione non
  superano 24;
- `absence_reason` (motivo dell'assenza scritto dal capocantiere, voce 4.5b, **V45**: `holiday`, `sick`, `leave`,
  `other_site`; vale solo con 0 ore, altrimenti il server lo azzera);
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
- **Ore** (1.12b-c): `GET /api/work-hours/mine` (`maestranze-ore:view`; dalla 1.12r con i compagni della squadra di
  oggi tra le persone, senza le loro ore), `GET /api/work-hours/team`
  (`maestranze-squadra:view`), `GET /api/work-hours?siteId=&from=&to=` (`maestranze-personale:view` per la ditta,
  `maestranze-subappalto:view` per subappalto e cottimo), `PUT /api/work-hours/{id}` con `role` = `worker` o `manager`
  nel corpo, `DELETE /api/work-hours/{id}` (solo capocantiere). Nessun costo orario nelle risposte.
- **Operaio** (1.12b): `maestranze-ore` → vede e scrive solo le righe della persona collegata al suo utente, sul
  cantiere su cui è impegnata, non nel futuro e non dopo la conferma.
- **Caposquadra** (1.12b): in più `maestranze-squadra` → scrive le ore della sua squadra (sempre da confermare).
- **Capocantiere, Manager, Proprietà** (1.12b): `maestranze-personale` / `-subappalto` → confermano e
  correggono le ore; ambito «assegnati» o «tutti» come per i cantieri. Le pagine delle ore usano i loro endpoint
  `/api/work-hours`, senza costo orario.
- **Amministrativo** (1.12h, decisione di Alex del 12/12/2026, punto 5): gestisce l'elenco personale e i costi orari
  (`maestranze-elenco:view` ed `:edit`, modello «amministrativo» versione 8) e consulta l'elenco dei cantieri
  (`cantieri-elenco:view`), che serve a scegliere il cantiere e a impegnarvi le persone. Non vede né corregge le ore
  del giorno (`maestranze-personale` e `-subappalto` restano al capocantiere): ne vede il costo nella settimana.
  Con l'elenco in modifica può anche segnare «Caposquadra» su una scheda con utente collegato, e così (1.12s) dare o
  togliere il ruolo Caposquadra a quell'utente: scelta **provvisoria**, domanda aperta per Alex sulla issue della voce.
- **Costo della settimana** (1.12h): `GET /api/work-hours/costs?siteId=&from=&to=` (`maestranze-elenco:view`, cioè
  chi vede già il costo orario nell'elenco: Manager, Amministrativo, Proprietà e Capocantiere nei modelli standard;
  cantiere nell'ambito dell'utente, altrimenti 404). Restituisce le persone con ore nel periodo, di ogni tipo, con le
  ore effettive e la cassa integrazione di ogni giorno, lo stato del foglio (`same` ore inviate e rimaste uguali,
  `different` cambiate dal capocantiere, `no_sheet` la persona non ha inviato nulla), il costo (ore effettive × costo
  orario di oggi della persona, vuoto se manca il costo orario, cioè 0 nell'elenco) e i totali con il contatore e il numero di persone
  senza costo orario (escluse dal totale). La cassa integrazione resta senza costo (1.12e).

## Schermate
- **Elenco personale** (1.12a, `/maestranze/elenco`): filtri Tutti / Ditta / Subappalto / Cottimo / Disponibili /
  Non attivi con i conteggi, ricerca per nome, qualifica o ditta, filtro per cantiere; riga con nome, qualifica,
  etichetta «Caposquadra» e ditta (accanto alla qualifica; la colonna «Tipo» è tolta dalla 1.12w), cantiere (o «Disponibile») con sotto «dal … · fino al …» («fino a data da
  definire» se manca la fine, «scaduto il …» in rosso se è passata: la persona resta impegnata finché l'ufficio non la
  rilascia), costo orario. Filtro «Impegnati». Impegnando, «dal» è oggi e «fino al» la fine
  prevista del cantiere, modificabili dalla scheda. **Dalla 1.12w** chi ha già un cantiere non si impegna su un altro:
  prima si rilascia («Impegna sul cantiere» salta chi è già impegnato, la scheda offre solo il suo cantiere o
  «Nessuno», l'import Excel lo segnala con un avviso; il server risponde 409). **Rilasciare un caposquadra scioglie la
  squadra**: le sue persone escono dalla squadra e restano sul cantiere; lui resta caposquadra, senza persone. Scheda in sola lettura →
  «Modifica» (o «Elimina» con conferma), «Aggiungi persona», selezione multipla con «Impegna sul cantiere» e
  «Rilascia», nomina del caposquadra dalla scheda. Su telefono le righe vanno su due livelli.
  **Dalla 1.12x** l'elenco è **tutto il personale dell'azienda**, lo stesso qualunque sia il cantiere scelto
  nell'intestazione: ogni persona con il suo cantiere o «Disponibile». Il cantiere corrente serve solo a «Impegna su
  questo cantiere» (prima si vedevano solo le persone del cantiere corrente e quelle disponibili, ADR 0064).
  **Dalla 1.12y** **«Rilascia»** è attivo solo se tra le selezionate c'è chi ha un cantiere (non nella squadra di un
  altro): per chi è già disponibile non ha senso. La paginazione introdotta dalla 1.12y, tolta con la 4.6b, torna
  nell'elenco unico (20, 50 o 100 righe per pagina, scelta ricordata nel browser, chiave `civil-beefy.elenco.pagina`).
  **Dalla 4.6b** l'elenco usa l'**elenco unico** (`app-elenco`, ADR 0068): filtri a chip con i conteggi, ricerca con
  «/», ordinamento per persona, cantiere (disponibili prima, non attive in fondo) e costo, densità comoda o compatta,
  selezione con le azioni di gruppo «Impegna su questo cantiere», «Rilascia» ed «Esporta in Excel»; l'elenco è
  paginato (righe per pagina 20/50/100; l'esportazione prende tutte le righe filtrate, non solo la pagina). La **scheda della persona si apre nel pannello laterale** con l'indirizzo `/maestranze/elenco/:id`
  (si copia e si riapre; ↑ ↓ la fanno seguire alla riga; Esc o ✕ la chiudono e riportano il focus sulla riga; con la
  scheda in modifica non si cambia riga). Il contenuto è `PersonaScheda` (`persona-scheda.component.ts`); la finestra
  `persona.dialog.ts` resta solo per «Aggiungi persona». «Elimina» non chiede conferma: la persona sparisce e il messaggio ha «Annulla» per 10 s
  (la cancellazione parte dopo 12 s, voce 4.2b-1). Lo stesso vale per «Togli» sulle ore di una persona nel cantiere.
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
- **Le mie ore**, **La mia squadra** e **Personale della ditta** (1.12b-c, 1.12e): dalla 1.12r sono dentro
  «Gestione squadre», vedi [sotto](#ore-in-gestione-squadre-voce-112r).
- **Subappalto e cottimo** (1.12b, 1.12f): tabella del giorno o della settimana con ore inviate e ore capocantiere
  affiancate, giallo dove differiscono, «Conferma le ore del giorno», cassa integrazione e «Aggiungi dall'elenco» per la
  giornata. Dalla 1.12f stato e filtro «Da verificare» e «Conferma» per riga, vedi
  [sotto](#ore-inviate-da-subappalto-e-cottimo-voce-112f).
- Esporta in Excel delle ore (CSV).
- **Costo della settimana** (1.12h, `/maestranze/costo-settimana`, voce di menu sotto «Elenco personale», stesso
  permesso): per il cantiere corrente, settimana da lunedì a domenica con le frecce (non oltre quella in corso) e
  «Questa settimana»; in alto il costo della manodopera (con le persone senza costo orario escluse), le ore lavorate, la
  cassa integrazione (senza costo) e il contatore **«uguali · diverse · senza foglio»**; sotto, una riga per persona
  con le ore dei sette giorni (in grassetto le confermate, evidenziate le cambiate dal capocantiere, in corsivo quelle
  senza foglio, «CI» la cassa integrazione), il totale delle ore, il costo orario e il costo; riga dei totali per
  giorno. «Esporta in Excel» scarica il CSV della settimana. Solo con la rete: i costi non si salvano sul dispositivo
  (nessuna tabella Dexie).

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
4. Costo nel riepilogo della settimana: lo vedono Manager, Amministrativo, Proprietà **e Capocantiere** (1.12h ✅, pagina
   «Costo della settimana»: il riepilogo dei sette giorni della ditta era stato tolto con la 1.12r).
5. Amministrativo: gestisce l'elenco personale e i costi (`maestranze-elenco:edit`, 1.12h ✅). Chiude la domanda
   aperta in «Ruoli e permessi».
6. Elenco personale: import ed export in Excel, «In cantiere dal», filtri «In questo cantiere» e «In altri cantieri»
   (1.12i ✅). Dettatura a voce della lavorazione se fattibile con gli strumenti disponibili, altrimenti si decide con
   Jorge (1.12l).
In più rispetto alla Beta su GitHub: foto delle attività nelle ore, funzionamento offline, filtro «Non attivi».

## Squadra del caposquadra (voce 1.12q)
[ADR 0066](../decisioni/0066-squadra-del-caposquadra.md), indicazioni di Jorge del 16/12/2026 sul prototipo
[`docs/proposte/gestione-squadre-caposquadra.html`](../proposte/gestione-squadre-caposquadra.html). Supera 1.12m–1.12p:
la squadra **non è più un'entità**. È il caposquadra (`workers.team_leader`) con le persone che lo hanno come
caposquadra (`workers.team_leader_id`); il suo id è quello del caposquadra e il nome è «Squadra di *Nome Cognome*».

- **Database (V38)**: tolte `squadre` e `squadra_membri`. `caposquadra_di(tenant, persona)` dà il caposquadra della
  squadra di una persona (lei stessa se è caposquadra; solo ditta, caposquadra attivo e con cantiere);
  `cantiere_persona()` restituisce il cantiere del caposquadra per chi è in squadra, altrimenti quello della scheda.
- **Storico**: `team_leader_history` (RLS, non sincronizzata) registra chi era caposquadra e chi era sotto quale
  caposquadra, su quale cantiere, dal… al… (`TIMESTAMPTZ`). La scrive solo il trigger `workers_storico_caposquadra` a
  ogni cambio di `team_leader`, `team_leader_id`, `site_id`, `active` o cancellazione; V38 vi ha copiato i periodi
  delle squadre (con `squad_name`). Per ora non ha API né pagina.
- **Regole (server, `PersonaService`)**: sotto un caposquadra va solo una persona della ditta che non guida una squadra,
  e prende il cantiere del caposquadra (il campo cantiere inviato si ignora). Salvando un caposquadra le sue persone lo
  seguono sul cantiere; se non è più caposquadra, non è più attivo o viene cancellato tornano libere (`team_leader_id`
  nullo) sul cantiere dove sono. Il caposquadra deve essere attivo e della ditta. Nessun permesso nuovo: serve
  `maestranze-elenco:edit` (il capocantiere); con dati «assegnati» solo sui propri cantieri (404 fuori ambito).
- **Pagina «Gestione squadre»** (`/maestranze/squadre`, `gestione-squadre.page.ts`, guardia `maestranze-elenco:view`)
  sul cantiere dell'intestazione: in alto le schede delle squadre (caposquadra, persone con «✕» per toglierle, campo
  «Aggiungi persona» con autocompletamento, «Revoca caposquadra» con conferma se ha persone); in basso le **persone
  senza squadra** del cantiere e quelle disponibili (senza cantiere), con ricerca e autocompletamento per nome,
  qualifica, ditta o tipo, e per ogni persona della ditta «Aggiungi a squadra» e «Nomina caposquadra» (da disponibile
  prende il cantiere da oggi). Subappalto e cottimo si vedono ma non si assegnano. Senza `:edit` la pagina è in sola
  lettura. Ogni azione è un salvataggio della scheda persona dalla outbox (`squadre.service.ts`, funzioni pure in
  `squadre.model.ts`); le tabelle Dexie `squads` e `squad_members` sono tolte (`version(18)`, che toglie anche le loro
  modifiche rimaste in coda). Un caposquadra impegnato dall'elenco personale porta con sé la sua squadra; rilasciato, la squadra si scioglie (1.12w).
- **Ore, rapportini, lista da fare**: `AppartenenzeSquadra` ricava la squadra dal caposquadra (situazione di oggi;
  per le ore di un giorno passato il caposquadra ha diritto solo se lo storico dice che guidava la persona quel giorno);
  `PersonaDto` e `PersonaOre` portano ancora `squadId` (= id del caposquadra) e `squadName`. Il `group_key` del
  rapportino e `assignee_teams` della lista da fare tornano l'id del caposquadra: V38 ha convertito i dati di 1.12o; gli
  id di squadre senza caposquadra restano com'erano. Vedi [rapportini](rapportini.md).
- **Ruolo «Caposquadra» (voce 1.12s, ADR 0066 punto 9)**: la nomina dà il ruolo `caposquadra` all'utente collegato
  alla scheda (`user_id`), la revoca o la cancellazione della scheda lo tolgono; cambiando l'utente collegato di un
  caposquadra il ruolo passa al nuovo. Chi ha il solo `operaio` lo scambia; chi ha altri ruoli li tiene; chi resta senza
  ruoli torna `operaio`. È un'azione di sistema (`GestioneRuoliService.allineaCaposquadra`, `audit_ruoli` con origine
  `system`, attore chi ha nominato, `details.reason = team_leader`) senza la regola «nessuna escalation», limitata a
  `caposquadra` e `operaio`; l'utente deve esistere nell'azienda (un `user_id` inventato o di un'altra azienda non
  riceve ruoli; provider di identità irraggiungibile: nomina senza ruolo). Rischio accettato nell'ADR: chi gestisce il
  personale può dare `caposquadra` a qualunque utente dell'azienda. Conta solo la nomina, non lo stato attivo; i caposquadra nominati prima non sono stati allineati; un
  ruolo tolto da «Utenti» non revoca il caposquadra. Scheda senza utente: nessun ruolo, avviso alla nomina e icona
  `no_accounts` sulla scheda della squadra.
- **Punto aperto**: subappalto e cottimo nelle squadre.

## Ore in Gestione squadre (voce 1.12r)
[ADR 0067](../decisioni/0067-ore-in-gestione-squadre.md), decisioni di Jorge del 16/12/2026 sul prototipo
[`docs/proposte/gestione-squadre-ore.html`](../proposte/gestione-squadre-ore.html). «Gestione squadre» sostituisce
«Le mie ore», «La mia squadra» e «Personale della ditta» (le vecchie rotte portano lì); «Subappalto e cottimo» resta a
parte. Rotta e voce di menu ammettono `maestranze-elenco`, `-ore`, `-squadra` o `-personale` (`view`).

- **Capocantiere** (`maestranze-elenco:view`): giorno con ‹ ›, ogni squadra a tutta larghezza con «Squadra di …» su
  una riga, «Aggiungi persona», «Conferma la squadra (n)» e «Revoca caposquadra»; per ogni persona una riga con le ore
  inviate dall'operaio (anche la cassa integrazione con il motivo), le ore con − e + già riempite con quelle inviate,
  «+ Cassa integrazione» con ore e motivo, lo stato a parole e «Conferma» (dopo la conferma «Modifica»). Quello che
  cambia si salva dopo un attimo ed è in giallo se diverso dalle ore inviate. Le persone della ditta senza squadra di
  questo cantiere hanno le stesse righe; le altre (disponibili, subappalto, cottimo) solo il nome con le etichette.
  Il menu della persona ha «Aggiungi alla squadra di …» e «Nomina caposquadra». «Esporta in Excel» scarica le ore della
  ditta del giorno (CSV). Le ore richiedono `maestranze-personale` (`:edit` per correggere e confermare).
- **Caposquadra** (`maestranze-squadra`, se oggi guida una squadra): la sua squadra; scrive e invia la riga di ognuno.
- **Operaio** (`maestranze-ore`): la sua squadra di oggi; la propria riga («Le tue ore», cassa integrazione con il
  motivo, «Invia») e dei compagni solo il nome. Senza squadra solo la propria riga; senza cantiere un messaggio.
- **Sotto ogni riga**, a richiesta: lavorazione svolta (l'operaio la scrive, il capocantiere la legge) e «Foto della
  lavorazione» (allegati `work_hours` in una finestra a parte, dopo che le ore sono salvate).
- **Compiti del giorno** della lista da fare sopra la squadra, per operaio e caposquadra (`compiti-del-giorno.component.ts`).
- **Codice**: `gestione-squadre.page.ts`, `riga-ore.component.ts`, funzioni pure in `ore-squadre.model.ts`; scritture
  da `OreService` (outbox). Tolti `mie-ore.page.ts` e `squadra.page.ts`; `ore-cantiere.page.ts` resta solo per
  subappalto e cottimo. Tolti anche il riepilogo dei sette giorni e la vista della settimana per la ditta.

Prima di 1.12q (storia): con 1.12m–1.12p ([ADR 0060](../decisioni/0060-squadra-di-cantiere.md),
[0062](../decisioni/0062-rapportini-e-lista-su-squadre.md), [0063](../decisioni/0063-caposquadra-si-imposta-dopo.md))
la squadra era un'entità con nome, cantiere fisso, membri e periodi dal–al, gestita da una pagina che creava squadre e
periodi.

## Gestione squadre semplificata (voce 1.12t)
Decisioni di Jorge del 17/12/2026 sul prototipo
[`docs/proposte/gestione-squadre-semplice.html`](../proposte/gestione-squadre-semplice.html): la pagina di 1.12r
mostrava insieme la composizione della squadra e le ore del giorno (fino a sette controlli per riga), poco leggibile e
scomoda da telefono. Restano le regole, i permessi e le scritture di 1.12r; cambia solo l'interfaccia del capocantiere.

- **Due modalità**, con un selettore in alto nell'ordine «Componi squadre» e «Ore del giorno». La pagina si apre su
  «Ore del giorno»; il selettore compare solo a chi può fare entrambe le cose (`maestranze-elenco:edit` e
  `maestranze-personale:view`), chi ne ha una sola vede direttamente quella.
- **Componi squadre**: per ogni squadra le persone con «Togli» e in fondo «Aggiungi persona» (autocompletamento delle
  persone libere); «Revoca caposquadra» nel menu ⋮ della squadra, con conferma. Le persone senza squadra hanno il menu
  «Aggiungi alla squadra di …» e «Nomina caposquadra». Niente ore.
- **Ore del giorno**: in alto il riepilogo (da confermare, non inviate, confermate) ed «Esporta in Excel». Ogni squadra
  si richiude e in testata ha «n di m confermate» e «Conferma tutte (n)». Per ogni persona: nome, un'unica etichetta
  di stato con le ore inviate («Non inviate», «Inviate 8 h, da confermare», «Confermate»), ore con − e + (in giallo e
  con «L'operaio ne aveva inviate …» se diverse) e una sola azione: «Conferma», «Modifica» dopo la conferma; senza ore
  nessun pulsante disattivato. Cassa integrazione, lavorazione svolta e foto si aprono toccando la persona; se c'è
  cassa integrazione la riga lo segnala. Niente aggiungi, togli o revoca.
- **Telefono**: riga su due livelli (nome e stato; ore e azione), bersagli da 48 px, barra in basso «Conferma tutte»
  per tutte le squadre.
- **Operaio e caposquadra**: stessa riga semplificata, con «Invia» al posto di «Conferma» e la cassa integrazione nel
  dettaglio.
- **Codice**: `gestione-squadre.page.ts` (selettore `modalita`, squadre richiuse, riepilogo, barra del telefono),
  `riga-ore.component.ts` (riga su griglia con aree, sotto i 760 px su tre livelli), `testoStato` in
  `ore-squadre.model.ts`. In «Componi squadre» non c'è la scelta del giorno: la composizione non dipende dal giorno.

## Accordion della persona e meteo (voce 1.12u)
Decisioni di Jorge del 17/12/2026 sul prototipo
[`docs/proposte/gestione-squadre-accordion.html`](../proposte/gestione-squadre-accordion.html).

- **Accordion chiuso**: ore lavorate (− e +), cassa integrazione (− e +; sopra lo zero il motivo, obbligatorio), meteo
  (sei pulsanti con il nome: sereno, nuvoloso, pioggia, neve, vento, nebbia) e «Invia». Per l'operaio e per il
  caposquadra sulle righe della sua squadra.
- **Accordion aperto**: lavorazione eseguita e «Foto della lavorazione».
- **Meteo per persona** (scelta di Jorge, non uno per cantiere): ognuno indica il meteo della propria giornata, salvato
  in `work_hours.worker_weather` (V39, stessi valori del meteo del rapportino) insieme alle ore e inviato con
  «Invia». Facoltativo. Il capocantiere lo vede nella riga in «Ore del giorno», in sola lettura; il rapportino tiene il
  suo meteo.
- **Data del giorno** al centro della pagina, con ‹ e › ai lati.
- **Componi squadre**: le squadre si richiudono come in «Ore del giorno».
- **Codice**: `riga-ore.component.ts` (riga a campi con l'etichetta sopra e larghezze fisse, meteo con
  `mat-button-toggle-group`; «Reinvia» dopo il primo invio), `SceltaGiornoComponent` con `centrato`; backend
  `OraLavoro.workerWeather`, `OraLavoroDto` (`workerWeather` nella risposta e nell'`Input` del ruolo `worker`, ignorato
  per `manager`). L'icona della nebbia del meteo (anche nel rapportino) è `foggy`.

## Assegnare più persone a una squadra (voce 1.12v)
Decisione di Jorge del 17/12/2026 sul prototipo
[`docs/proposte/gestione-squadre-assegna-piu.html`](../proposte/gestione-squadre-assegna-piu.html).

- In «Componi squadre», nelle «Persone senza squadra», una casella per ogni persona assegnabile (della ditta e libera:
  `assegnabile()`); subappalto e cottimo non l'hanno. Toccare la riga seleziona la persona; il menu della persona
  resta per le azioni sulla singola («Aggiungi alla squadra di …», «Nomina caposquadra»).
- «Seleziona tutte» in testa all'elenco vale per le persone trovate dalla ricerca.
- Con almeno una persona selezionata compare in basso una barra: «n selezionate», la squadra di destinazione,
  «Annulla» e «Aggiungi». Dopo l'aggiunta un messaggio («n persone aggiunte alla squadra di …»), le persone evidenziate
  nella squadra e la selezione vuota.
- Una assegnazione per persona dalla outbox (`SquadreService.assegna`), come la singola: nessuna modifica a database
  e API. Se una non riesce, le altre restano fatte e il messaggio lo dice.

## Ore inviate da subappalto e cottimo (voce 1.12f)
Decisione di Alex del 12/12/2026 (punto 2): le ore del subappalto e del cottimo le invia la persona, se ha un utente
collegato, oppure le scrive il capocantiere. Nessuna migrazione: si usano i campi `worker_*` e `worker_sent_at` di
`work_hours`, come per la ditta.

- **Utente della persona**: si invita dalla pagina «Utenti» con il ruolo **Operaio** e la **stessa email** scritta
  nella sua scheda. All'invito, se nell'elenco c'è **una sola** scheda attiva senza utente con quell'email (senza
  distinguere maiuscole), il server la collega all'utente (`user_id`) invece di crearne una nuova: tipo, ditta e costo
  restano quelli della scheda (`PersonaService.creaDaUtente` con `collegaPerEmail`). Con più schede uguali o nessuna
  nasce la scheda della ditta come prima. Il collegamento per email avviene **solo all'invito** (email appena scritta da
  chi gestisce gli utenti), non nel cambio dei ruoli né nell'allineamento automatico, così chi cambia da sé la propria
  email non prende la scheda di un altro.
- **La persona** entra in «Gestione squadre» come un operaio senza squadra: vede e invia solo la propria riga sul
  cantiere della sua scheda (ore, lavorazione, cassa integrazione con il motivo, foto), non nel futuro e non dopo la
  conferma. Il server la tratta come l'operaio della ditta (`maestranze-ore:edit`, persona collegata all'utente).
- **Il capocantiere**, in «Subappalto e cottimo»: la colonna «Ore inviate» affianca le sue; sotto il nome «Invia le
  ore dall'app» per chi ha un utente (`PersonaOre.sendsOwnHours`, solo nella tabella del capocantiere, mai l'utente
  collegato); stato **«Da verificare»** per le ore inviate che non ha ancora corretto né confermato (corrette e non
  confermate restano «Da confermare»), con filtro e conteggio; **«Conferma»** per la singola riga oltre a «Conferma le
  ore del giorno». Per chi non ha utente le ore le scrive lui («Le scrive il capocantiere»).
- **Pallino nel menu**: sulla voce «Subappalto e cottimo» un pallino con il numero delle righe da verificare sui
  cantieri del suo ambito (`GET /api/work-hours/to-verify/count`, `maestranze-subappalto:view`: il numero e, dalla voce 4.8,
  giorno e cantiere della riga più vecchia, `firstDate` e `firstSiteId`, per il link della dashboard),
  aggiornato ogni minuto con la pagina visibile, al ritorno della rete e dopo ogni conferma o correzione
  (`OreDaVerificareService`; i menu ricevono i pallini per rotta in `badgeVoci`). Nessuna notifica per ogni invio.
  La pagina legge dall'indirizzo `?filtro=daVerificare&giorno=aaaa-mm-gg&cantiere=<id>` (voce 4.8): la coda «Da fare
  adesso» della dashboard la apre già sul giorno, sul cantiere e sul filtro giusti.
- **Risposte di Alex del 16/12/2026** (issue #171): 1) pallino con il numero sulla voce di menu, niente notifica per
  ogni invio; 2) la persona del subappalto entra con il ruolo **Operaio**, nessun ruolo dedicato; 3) il titolare della
  ditta **non** invia le ore dei suoi operai: ognuno invia le sue oppure le scrive il capocantiere.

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
1.12f: nessuna migrazione; test (`OraLavoroControllerTest`: la persona del cottimo invia solo le sue ore, il
capocantiere le vede con «invia da sé», le corregge e conferma, poi la persona non le cambia, altra azienda esclusa,
pallino che conta solo i cantieri dell'ambito;
`PersonaControllerTest`: collegamento per email solo all'invito, una sola scheda, isolamento tra aziende) e della
logica «Da verificare» (`ore.service.spec.ts`) e del pallino (`ore-da-verificare.service.spec.ts`), documentazione.
1.12i: solo frontend, nessuna migrazione; test della logica (`personale.excel.spec.ts`: export, riconoscimento senza
duplicati, riga esportata e reimportata invariata, cantiere e rilascio, chi è in squadra, righe scartate con il
motivo) e dei filtri (`personale.filtri.spec.ts`), documentazione.
