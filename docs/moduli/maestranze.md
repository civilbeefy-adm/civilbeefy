# Modulo Maestranze e ore

> Stato: **bozza** da confermare con Jorge (scritta da Alex con Claude). Voce **1.12** di [roadmap.md](../roadmap.md),
> divisa in quattro parti: **1.12a** elenco personale ✅, **1.12b** ore del giorno e conferma ✅, **1.12c** squadre e
> cassa integrazione ✅, **1.12d** foto delle attività ✅ (1.12b-d in un'unica PR impilata su 1.12a, ADR 0042);
> **1.12e** cassa integrazione proposta da operaio e caposquadra, con il motivo ✅. Fonte: Beta di Alex (modulo `mae`) e il suo documento di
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
4. Costo nel riepilogo della settimana: lo vedono Manager, Amministrativo, Proprietà **e Capocantiere** (1.12h).
5. Amministrativo: gestisce l'elenco personale e i costi (`maestranze-elenco:edit`, 1.12h). Chiude la domanda aperta
   in «Ruoli e permessi».
6. Elenco personale: import ed export in Excel, «In cantiere dal», filtri «In questo cantiere» e «In altri cantieri»
   (1.12i). Dettatura a voce della lavorazione se fattibile con gli strumenti disponibili, altrimenti si decide con
   Jorge (1.12l).
In più rispetto alla Beta su GitHub: foto delle attività nelle ore, funzionamento offline, filtro «Non attivi».

## Proposta: la squadra come entità (da confermare con Alex)
Dal diagramma UML delle entità (scheda «1 · Cantieri, persone e squadre») risulta che la **squadra di un cantiere oggi
non esiste come entità**: è solo l'insieme delle persone con `team_leader_id` uguale al caposquadra. Quindi una squadra
non ha nome, cantiere proprio né storico; una persona ha un solo `site_id` (con `site_from`/`site_until`) e spostarla
cancella il passato; rapportino (`group_key`) e lista da fare (`assignee_teams`) indicano la squadra con l'id del
caposquadra, e senza caposquadra non c'è squadra. È la conseguenza prevista dalla domanda aperta n. 1.

**Proposta** (nessuna tabella o migrazione ancora: solo scheda, il codice parte dopo la conferma):
- **Squadra** (`squadre`, RLS e colonne di sincronizzazione): `site_id` (cantiere), `name` (es. «Squadra Rossi»),
  `leader_id` (persona caposquadra, `team_leader = true`), `active`, `notes`. Una squadra appartiene a un solo cantiere.
- **MembroSquadra** (`squadra_membri`, RLS e colonne di sincronizzazione): `squad_id`, `worker_id`, `valid_from`,
  `valid_until` (facoltativa), `role` (`leader` / `worker` / altro). Dà lo storico: una persona cambia squadra o
  cantiere senza perdere il passato.
- `group_key` della lavorazione del rapportino (con `group_kind = team`) e `assignee_teams` della lista da fare
  passerebbero dall'id del caposquadra a `squad_id`; i dati esistenti si migrano nella stessa migrazione (una squadra per
  ogni caposquadra, con i suoi membri attuali), senza modificare migrazioni già applicate.
- `team_leader_id`, `site_id`, `site_from` e `site_until` della persona restano finché non è deciso il punto 4;
  se la squadra li sostituisce, diventano derivati dall'appartenenza attiva.
- Permessi: nessuno nuovo se la gestione resta sotto `maestranze-elenco`; la visibilità resta quella dell'ambito del
  cantiere. La squadra si gestisce dal capocantiere e dall'Amministrativo (da confermare).

**Domande per Alex**
1. Una persona può stare in **due squadre lo stesso giorno**? → **Proposta: no**, una sola squadra attiva per giorno
   (un unico periodo aperto per persona).
2. Una squadra può **cambiare cantiere**, o se ne crea una nuova? → **Proposta: se ne crea una nuova**, la vecchia si
   disattiva e mantiene lo storico di ore e rapportini.
3. Il **costo orario** resta sulla persona? → **Proposta: sì**, la squadra non ha costo proprio.
4. Il `site_id` della persona diventa **derivato** dalla squadra attiva? → **Proposta: sì**, ma solo dopo che le pagine
   dell'elenco personale e delle ore sono passate alla squadra; fino ad allora resta com'è.
5. Le persone di subappalto e cottimo (1.12f) stanno in squadre della ditta o fuori squadra? → **Proposta: fuori
   squadra** (hanno la scheda della ditta nel rapportino, come oggi).

Roadmap: voce **1.12m** (⬜, dipende dalla conferma). Tocca anche [rapportini](rapportini.md) (`group_key`, lista da
fare) e va in 🔐 `/security-review` per l'isolamento tra aziende.

## Fuori scopo (per ora)
Scheda completa HR (contratto, IBAN, scadenze, vestiario), corsi e attestati letti con IA, ferie e malattia,
richieste di personale (voce 1.20), pull da `sync/changes`, scelta dell'utente collegato da un elenco (oggi si scrive
l'identificativo, come il responsabile del cantiere). Import da Excel, mezzi dei subappaltatori, dettatura e invio
delle ore da parte dei subappaltatori non sono più fuori scopo: voci 1.12f-1.12l.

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
1.12e: migrazione V28, test (proposta con motivo obbligatorio e valido, al massimo 24 ore, conferma o modifica del
capocantiere in giallo, caposquadra solo per la sua squadra), motivo nel CSV, documentazione.
