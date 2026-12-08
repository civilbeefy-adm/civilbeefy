# Modulo Maestranze e ore

> Stato: **bozza** da confermare con Jorge (scritta da Alex con Claude). Voce **1.12** di [roadmap.md](../roadmap.md),
> divisa in quattro PR: **1.12a** elenco personale ✅, **1.12b** ore del giorno e conferma, **1.12c** squadre e
> cassa integrazione, **1.12d** foto delle attività. Fonte: Beta di Alex (modulo `mae`) e il suo documento di
> specifica (`Jorge.md`, §5.4, §8.1, §15.2). È la priorità n. 1 per le prove di fine dicembre 2026.

**Scopo.** In cantiere, ogni giorno, l'operaio (dal telefono) segna le sue ore e cosa ha fatto, il caposquadra le
segna per la sua squadra e il capocantiere le conferma; l'ufficio vede dal PC le ore effettive e il loro costo.
Tutto funziona anche senza rete. Si parte dall'**elenco del personale** (1.12a), su cui poggiano le ore.

## Entità e campi
Tabella `workers` (**V15**, elenco personale; RLS, colonne di sincronizzazione): `kind` (`company` ditta /
`subcontract` subappalto / `piecework` cottimo), `first_name`, `last_name`, `qualification`, `company_name` (la ditta,
obbligatoria per subappalto e cottimo, vuota per la ditta), `hourly_cost`, `phone`, `email`, `active`, `site_id`
(cantiere su cui è impegnata, vuoto = disponibile; una persona non attiva non è impegnata), `team_leader` (è
caposquadra), `team_leader_id` (il suo caposquadra, che deve avere `team_leader`), `user_id` (utente collegato, claim
`sub`, unico tra le persone attive: così l'operaio che entra vedrà le *sue* ore), `notes`.
Cantiere e caposquadra si verificano nel servizio sulla stessa azienda, perché le chiavi esterne non applicano la RLS.

Tabella `work_hours` (**1.12b**, ore del giorno; RLS, sincronizzazione): una riga per **persona, cantiere e giorno**
(unica su `site_id`, `worker_id`, `work_date`), `id` generato sul dispositivo. Campi separati per chi scrive, così
non si sovrascrivono mai a vicenda:
- `worker_hours`, `worker_activity`, `worker_sent_at` (scritti dall'operaio o dal caposquadra per lui);
- `manager_hours`, `manager_activity` (scritti dal capocantiere);
- `cig_hours` (ore di cassa integrazione, es. pioggia: 4 h lavoro + 4 h CIG);
- `confirmed_by`, `confirmed_at`; `entered_by` (chi ha inserito per ultimo).

**Ore effettive** = `manager_hours` se presenti, altrimenti `worker_hours`. Se le due sono diverse, quelle
dell'operaio restano visibili **in giallo**. Costo = ore effettive × `hourly_cost` (servirà poi ai Costi industriali).

## Ruoli e permessi
Nessun permesso nuovo: le voci di menu esistono già in `VociMenu` (`maestranze-ore`, `maestranze-squadra`,
`maestranze-personale`, `maestranze-subappalto`, `maestranze-elenco`).
- **Elenco personale (1.12a)**: `GET /api/workers` con `maestranze-elenco:view`, `PUT`/`DELETE /api/workers/{id}` con
  `maestranze-elenco:edit`. L'elenco è di tutta l'azienda (nessun ambito «assegnati»): serve per spostare le persone
  tra i cantieri. Contiene il costo orario, quindi l'operaio e il caposquadra non lo leggono.
- **Operaio** (1.12b): `maestranze-ore` → vede e scrive solo le righe della persona collegata al suo utente.
- **Caposquadra** (1.12b): in più `maestranze-squadra` → scrive le ore della sua squadra (sempre da confermare).
- **Capocantiere, Responsabile, Manager, Proprietà** (1.12b): `maestranze-personale` / `-subappalto` → confermano e
  correggono le ore; ambito «assegnati» o «tutti» come per i cantieri. Le pagine delle ore avranno un loro endpoint
  senza costo orario.
- **Amministrativo**: secondo la specifica di Alex gestisce l'elenco personale e i costi, ma il modello di ruolo
  attuale gli dà solo l'area DIREZIONE (`maestranze-elenco` è in COORDINAMENTO). **Da decidere con Jorge**: aggiungere
  `maestranze-elenco:edit` al modello «amministrativo» (nuova versione in `ModelliRuolo`). Per ora non cambiato.

## Schermate
- **Elenco personale** (1.12a, `/maestranze/elenco`): filtri Tutti / Ditta / Subappalto / Cottimo / Disponibili /
  Non attivi con i conteggi, ricerca per nome, qualifica o ditta, filtro per cantiere; riga con nome, qualifica,
  etichetta «Caposquadra», tipo e ditta, cantiere (o «Disponibile»), costo orario. Scheda in sola lettura →
  «Modifica» (o «Elimina» con conferma), «Aggiungi persona», selezione multipla con «Impegna sul cantiere» e
  «Rilascia», nomina del caposquadra dalla scheda. Su telefono le righe vanno su due livelli.
- **Le mie ore** (1.12b, telefono): giorno con frecce ‹ ›, ore con pulsanti + e −, lavorazione svolta (testo), stato
  dell'invio (orologio / spunta), pulsante «Invia al capocantiere».
- **La mia squadra** (1.12c, caposquadra): elenco della squadra, «Metti le mie ore e attività a tutta la squadra»,
  poi correzione persona per persona, «Invia al capocantiere».
- **Personale della ditta** (1.12b, capocantiere): tabella del giorno o della settimana con ore operaio e ore
  capocantiere affiancate, giallo dove differiscono, «Conferma le ore del giorno», cassa integrazione (1.12c),
  filtri, ordine per persone o per squadre. Su PC si scrive da tastiera.
- **Subappalto e cottimo** (1.12b): stessa tabella, con «Aggiungi dall'elenco» per la giornata.
- Esporta in Excel delle ore (CSV).

## Offline
Tabelle Dexie `workers` (1.12a, `version(6)`, cancellata all'uscita) e `work_hours` (1.12b); scritture dalla outbox,
idempotenti (`PUT /api/workers/{id}`, `PUT /api/work-hours/{id}`). Sull'elenco vale l'ultima modifica. Sulle ore il
conflitto tipico (operaio e capocantiere sulla stessa riga) non c'è perché scrivono in campi diversi; per lo stesso
campo vince l'ultima modifica. Indicatore «Sei offline – N elementi in attesa» già presente nella base.

## Scelte fatte in attesa di conferma (domande aperte per Alex)
1. Una persona della ditta è impegnata su **un solo cantiere alla volta**? → **Sì** (un solo `site_id`).
   Cambiarlo dopo vuol dire una tabella di assegnazioni al posto della colonna.
2. Dopo la conferma del capocantiere, l'operaio può ancora cambiare le sue ore? → **No** (si decide in 1.12b).
3. Le ore di cassa integrazione hanno un costo per l'impresa? → **No, solo conteggiate** (si decide in 1.12c).

## Fuori scopo (per ora)
Scheda completa HR (contratto, IBAN, scadenze, vestiario), corsi e attestati letti con IA, import da Excel,
ferie e malattia, richieste di personale, mezzi a nolo a caldo nelle ore dei subappaltatori (arrivano con
Attrezzature), dettatura vocale, invio delle ore da parte dei subappaltatori stessi, pull da `sync/changes`,
scelta dell'utente collegato da un elenco (oggi si scrive l'identificativo, come il responsabile del cantiere).

## Note e dipendenze
Dipende da Cantieri (1.9): `site_id` è una chiave esterna verso `sites`, senza dipendenze Java tra i pacchetti
(`maestranze/` verifica il cantiere con una query propria). Le foto (1.12d) useranno gli allegati con coda offline.
Dati riservati (costi, ore delle persone): 🔐 `/security-review`.

## Fatto quando
1.12a: migrazione V15 con RLS, backend con test (isolamento tra aziende, `DELETE` ripetuto, cantiere e caposquadra
della stessa azienda, ditta obbligatoria per subappalto, utente collegato una volta sola, permessi), frontend con
Dexie, documentazione. 1.12b–d: vedi le voci della roadmap.
