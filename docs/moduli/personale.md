# Modulo Personale: HR, corsi, ferie e richieste

> Stato: **confermata** da Alex il 12/12/2026 (risposte in fondo). Voce **1.20** di [roadmap.md](../roadmap.md) 🔐, divisa in cinque parti
> (una PR ciascuna): **1.20a** scheda HR, **1.20b** corsi e attestati, **1.20c** ferie, permessi e malattia,
> **1.20d** richieste di personale, **1.20e** import ed export da Excel. Fonte: [inventario del
> prototipo](../riferimenti/prototipo-beta-inventario.md) (scheda HR e corsi ~5480, ferie e malattia ~5140, richieste di
> personale ~4720, import Excel ~5800). Il file del prototipo non è nel repository: i dettagli che l'inventario non
> riporta (l'elenco dei 50 corsi con la loro validità, le colonne del file Excel) vanno chiesti ad Alex prima della
> parte che li usa. Completa il modulo [Maestranze](maestranze.md), di cui riprende il «Fuori scopo».

**Scopo.** L'ufficio tiene in un posto solo i dati del rapporto di lavoro di ogni persona della ditta (contratto,
documenti e scadenze), i corsi di sicurezza con le loro scadenze, le ferie e le malattie; il capocantiere chiede
personale per il suo cantiere e il manager risponde. I dati delicati li vede solo chi ne ha bisogno.

## Suddivisione in parti

| Parte | Contenuto | Dipende da | Migr. |
|-------|-----------|------------|-------|
| **1.20a** | Scheda HR: anagrafica estesa, documento e permesso di soggiorno, contratto, IBAN, idoneità sanitaria, scadenze; cifratura dei campi delicati (ADR nuovo) | 1.12a | da definire |
| **1.20b** | Corsi e attestati: elenco dei corsi dell'azienda con la validità, corsi fatti da ogni persona, attestato allegato, scadenze | 1.12a (l'idoneità sul semaforo da 1.20a) | da definire |
| **1.20c** | Ferie, permessi e malattia: richiesta dal telefono, approvazione, assenze visibili al capocantiere | 1.12a, cifratura di 1.20a | da definire |
| **1.20d** | Richieste di personale: il capocantiere chiede, il manager risponde indicando le persone | 1.12a, 1.9 | da definire |
| **1.20e** | Import ed export da Excel del personale con i dati HR, nel browser | 1.20a | — |

Ordine proposto: a → b → c → d → e. Le parti b, c e d usano tabelle diverse e si possono sviluppare in parallelo dopo
a; si toccano solo nelle zone condivise (`VociMenu`, `ModelliRuolo`, `menu.config.ts`, `db-locale.ts`, rotte).

## Valutazione privacy

Il prototipo teneva tutto in chiaro (IBAN, codici fiscali, permessi di soggiorno, casellario) e gli allegati nel
database. Qui valgono cinque regole, da rispettare in ogni parte.

1. **Minimizzazione.** Si tiene solo ciò che serve all'impresa per gestire il cantiere e il rapporto di lavoro. Non si
   tengono: diagnosi, cartella sanitaria, certificato medico di malattia, casellario giudiziario (dato giudiziario,
   art. 10 GDPR), motivo dei permessi che rivela salute o disabilità (es. Legge 104: il tipo resta «permesso»).
   Niente note libere nella scheda HR (sono il posto dove finiscono i dati che non si dovrebbero scrivere).
2. **Separazione.** I dati HR stanno in tabelle proprie, con endpoint e permessi propri: non entrano mai nei DTO di
   `workers`, nell'Elenco personale, nei rapportini, nelle ore, nella Dashboard né nell'assistente.
3. **Cifratura e mascheramento.** IBAN, codice fiscale, numero del documento e del permesso di soggiorno, limitazioni
   dell'idoneità e protocollo del certificato di malattia sono cifrati dall'API prima di arrivare al database
   (AES-GCM, chiave da variabile d'ambiente, mai nel repository): un dump o un backup non li mostra in chiaro.
   L'IBAN nelle risposte è mascherato (`IT** **** **** 1234`); intero solo a chi può modificare la scheda HR. Il
   codice fiscale ha anche un'impronta (HMAC) per controllare i doppioni senza decifrare. ADR nuovo in 1.20a.
4. **Niente dati delicati sul dispositivo.** La scheda HR non va in IndexedDB: si apre solo con la rete. I documenti
   HR (scansioni) non entrano nella cache dei file aperti di recente. Sul telefono dell'operaio restano solo le sue
   richieste di ferie, senza il protocollo della malattia.
5. **Conservazione e cancellazione.** «Elimina dati HR» azzera davvero i campi delicati (non solo `deleted_at`,
   [ADR 0018](../decisioni/0018-cancellazione-logica.md)) e cancella gli allegati della scheda. I tempi di
   conservazione dopo la cessazione sono nella domanda 7; la pulizia automatica è fuori scopo (vedi
   [privacy-gdpr.md](../privacy-gdpr.md), sezione 6).

| Dato | Categoria | Chi lo vede (proposta) | Protezione |
|------|-----------|------------------------|------------|
| Nascita, cittadinanza, residenza, contratto, scadenze | comune | Proprietà, Amministrativo | permesso HR |
| Codice fiscale, numero documento e permesso di soggiorno | comune, da proteggere (furto d'identità) | Proprietà, Amministrativo | cifrato, impronta per i doppioni |
| IBAN | comune, da proteggere (frodi) | Proprietà, Amministrativo (intero solo con modifica) | cifrato, mascherato |
| Idoneità: giudizio e scadenza | relativo alla salute (art. 9) | Proprietà, Amministrativo; capocantiere solo «valida / in scadenza / scaduta» | permesso HR |
| Idoneità: limitazioni operative | salute (art. 9) | Proprietà, Amministrativo (capocantiere: domanda 2) | cifrato |
| Malattia: date e protocollo INPS | salute (art. 9) | chi approva le assenze; capocantiere solo «assente» | protocollo cifrato |
| Corsi e attestati | comune | Proprietà, Amministrativo, Manager, Capocantiere | permesso corsi |

Ogni parte aggiorna [privacy-gdpr.md](../privacy-gdpr.md) e la pagina `/privacy` (tabelle IndexedDB, dati
trattati) e passa da `/security-review`. Nessun dato di questo modulo va al fornitore dell'IA (domanda 8).

## Entità e campi

**1.20a** `worker_profiles` (una per persona della ditta, `kind = company`; RLS, colonne di sincronizzazione):
`worker_id` (unico tra le righe non cancellate), `tax_code` (cifrato) e `tax_code_hash`, `birth_date`, `birth_place`,
`citizenship`, `address`; documento: `id_document_type` (carta d'identità, passaporto, patente), `id_document_number`
(cifrato), `id_document_expires_on`; permesso di soggiorno: `residence_permit_number` (cifrato),
`residence_permit_reason`, `residence_permit_expires_on`; contratto: `contract_type` (indeterminato, determinato,
apprendistato, somministrato, altro), `collective_agreement` (CCNL), `level`, `hired_on`, `contract_ends_on`,
`part_time_percent`, `terminated_on`; `iban` (cifrato) e `iban_last4`; idoneità: `fitness_outcome` (idoneo, idoneo
con limitazioni, non idoneo temporaneo, non idoneo), `fitness_limitations` (cifrato), `fitness_checked_on`,
`fitness_expires_on`. Allegati `entityType = worker_profiles` (documenti, contratto, giudizio di idoneità) con
controllo di riga che chiede il permesso HR ([ADR 0042](../decisioni/0042-ore-del-giorno-e-controllo-di-riga-allegati.md)).
Controlli nel servizio: codice fiscale e IBAN validi, persona della stessa azienda.

**1.20b** `training_courses` (elenco dei corsi dell'azienda): `name`, `validity_months` (vuoto = non scade),
`active`; un pulsante carica l'elenco predefinito del prototipo, poi ogni azienda lo modifica.
`worker_trainings`: `worker_id`, `course_id`, `completed_on`, `expires_on` (calcolata dalla validità, modificabile),
`provider` (ente), `hours`. Attestato come allegato `entityType = worker_trainings`. Vale per ditta, subappalto e
cottimo (la verifica dei corsi dei subappaltatori serve in cantiere). Stato: valido, in scadenza (entro 60 giorni),
scaduto.

**1.20c** `leave_requests`: `worker_id`, `kind` (`vacation` ferie, `permit` permesso, `sickness` malattia),
`start_date`, `end_date`, `hours` (permesso a ore), `note`, `status` (`requested`, `site_ok`, `approved`,
`rejected`, `cancelled`; la malattia nasce `approved`: è una comunicazione), `sickness_protocol` (cifrato),
`site_ok_by`, `site_ok_at` (ok del capocantiere), `decided_by`, `decided_at`, `decision_note`. Approvazione in due
passi (domanda 4): le ferie e i permessi di operai e caposquadra passano prima dal capocantiere di un loro cantiere
(`requested` → `site_ok`, oppure `rejected` con nota), poi dalla conferma di Manager, Amministrativo o Proprietà
(`site_ok` → `approved` o `rejected`). Chi conferma vede se manca l'ok del capocantiere e può decidere comunque
(persona senza cantiere, capocantiere assente); le richieste del capocantiere e dell'ufficio vanno direttamente alla
conferma. La persona viene dall'utente collegato (`workers.user_id`), come per le ore.

**1.20d** `staff_requests`: `site_id`, `qualification`, `quantity`, `start_date`, `end_date`, `note`, `status`
(`open`, `answered`, `rejected`, `cancelled`), `requested_by`, `answered_by`, `answered_at`, `answer_note`, persone
proposte (elenco di `worker_id` della stessa azienda). Cantiere e persone si verificano nel servizio sulla stessa
azienda, come in Maestranze.

**1.20e** Nessuna tabella: il file Excel si legge e si scrive nel browser (`read-excel-file`, `write-excel-file`,
come l'import degli utenti), le righe vanno all'API una a una con `PUT` idempotenti che rifanno ogni controllo.

## Ruoli e permessi

Voci di menu nuove in `VociMenu`: `maestranze-hr` («Scheda HR») e `maestranze-corsi` («Corsi e attestati»).
Esistenti, oggi solo interfaccia: `maestranze-ferie` (area LAVORO) e `maestranze-richieste` (COORDINAMENTO).
Permessi nuovi senza voce: `leave:site-ok` (ok del capocantiere alle ferie degli operai dei suoi cantieri),
`leave:approve` (conferma ferie e permessi) e `staff-requests:approve` (risponde alle
richieste di personale). Nuove versioni dei modelli in `ModelliRuolo`; il ruolo di sistema ha tutto il catalogo,
quindi vede anche i dati HR: va dato solo a persone fidate (da scrivere nella guida).

| Funzione | Proprietà | Amministrativo | Manager | Capocantiere | Caposquadra / Operaio |
|----------|-----------|----------------|---------|--------------|-----------------------|
| Scheda HR (1.20a) | modifica | modifica | solo scadenze | — | — |
| Corsi e attestati (1.20b) | modifica | modifica | modifica | vede | — |
| Le mie ferie e malattie (1.20c) | sì | sì | sì | sì | sì |
| Ok alle ferie degli operai (1.20c) | — | — | — | sì (suoi cantieri) | — |
| Conferma ferie e permessi (1.20c) | sì | sì | sì | vede gli assenti dei suoi cantieri | — |
| Richieste di personale (1.20d) | risponde | — | crea e risponde | crea (suoi cantieri) | — |
| Import ed export Excel (1.20e) | sì | sì | — | — | — |

Il Subappaltatore resta senza permessi. Nessuna funzionalità di piano nuova (il modulo non è venduto a parte, salvo
decisione commerciale).

## Schermate

- **Scheda HR** (1.20a, `/maestranze/hr`, PC): elenco delle persone della ditta con il semaforo delle scadenze
  (documento, permesso di soggiorno, contratto a termine, idoneità), filtro «in scadenza»; scheda a sezioni
  (anagrafica, documenti, contratto, pagamento, idoneità) in sola lettura → «Modifica»; IBAN mascherato con «Mostra»
  per chi modifica; «Elimina dati HR» con conferma. Senza rete: «Serve la connessione».
- **Corsi e attestati** (1.20b): tabella persone × corsi con il colore della scadenza, filtro per cantiere e per corso;
  scheda della persona con i corsi, «Aggiungi corso», attestato da foto o PDF; pagina «Elenco dei corsi».
- **Ferie e malattia** (1.20c): sul telefono «Le mie richieste» (nuova ferie o permesso, comunica malattia con il
  protocollo, stato); per il capocantiere «Da vedere» con ok o rifiuta; su PC «Da
  confermare» con conferma o rifiuta (con l'indicazione dell'ok del capocantiere) e calendario delle assenze del mese. Nelle ore del
  capocantiere la persona assente ha l'etichetta «Ferie» o «Assente».
- **Richieste di personale** (1.20d): elenco per stato e cantiere; «Nuova richiesta» (cantiere, qualifica, quante
  persone, dal… al…); «Rispondi» con le persone dall'Elenco personale e «Impegna sul cantiere».
- **Import ed export** (1.20e): «Importa da Excel» con anteprima, abbinamento delle colonne, righe sbagliate in
  rosso, persone già presenti riconosciute dal codice fiscale; «Esporta in Excel» con le colonne che l'utente può
  vedere (l'IBAN solo a chi modifica la scheda HR).

Notifiche (modulo esistente): richiesta di ferie → chi approva; esito → la persona; richiesta di personale → chi
risponde; risposta → chi l'ha fatta. Le scadenze compaiono nella pagina e nel blocco scadenze della Dashboard.

## Offline

- 1.20a: nulla sul dispositivo (regola privacy 4); le scritture richiedono la rete.
- 1.20b: tabelle Dexie dei corsi e dell'elenco dei corsi (dati non delicati), scritture dalla outbox; attestati come
  allegati con coda offline, scaricati su richiesta.
- 1.20c: l'operaio vede e crea le sue richieste senza rete (outbox, `PUT` idempotente); dopo la decisione non può più
  cambiarle (409), può solo chiedere l'annullamento. Il protocollo della malattia non resta sul dispositivo dopo
  l'invio. Per lo stesso campo vince l'ultima modifica.
- 1.20d: richieste in Dexie e outbox; sulla risposta vince la prima (una richiesta già evasa dà 409).
- Tutte le tabelle nuove nel `clear()` all'uscita ([ADR 0008](../decisioni/0008-privacy-dati-sul-dispositivo.md)).

## Fuori scopo (per ora)

Lettura degli attestati con l'IA (domanda 8), buste paga e saldo delle ferie (restano al consulente del lavoro),
infortuni e INAIL, vestiario e DPI consegnati, visite mediche come agenda del medico competente, cancellazione
automatica a fine conservazione, registro di chi ha letto i dati HR, invio dei documenti al consulente, «I miei
corsi» per l'operaio, pull da `sync/changes`.

## Note e dipendenze

Dipende da Maestranze 1.12a (`workers`, utente collegato), Cantieri 1.9 (richieste di personale, ambito «assegnati»),
allegati ([ADR 0016](../decisioni/0016-archivio-allegati.md): bucket con cifratura del fornitore, URL firmati brevi),
notifiche. 1.20a introduce la chiave di cifratura: variabile di produzione nuova (`.env.example`, `compose.yml`,
guida di deploy) e piano per non perderla (persa la chiave, i campi cifrati non si leggono più). Il controllo del
codice fiscale oggi sta in `piattaforma/ValidatoriFiscali`: va spostato in `condiviso/` per riusarlo. L'Amministrativo
oggi non ha l'Elenco personale (domanda aperta di [maestranze](maestranze.md)): la Scheda HR ha un suo elenco, quindi
non serve dargliela. Dati sanitari e identificativi: 🔐 `/security-review` su ogni parte; revisione con sub-agenti su
1.20a (RLS nuova e allegati nuovi su dati delicati).

## Fatto quando

Per ogni parte: migrazione con RLS e colonne di sincronizzazione, backend con test (isolamento tra aziende, `DELETE`
ripetuto, permessi di ogni ruolo della tabella, campi delicati assenti dalle risposte di chi non ha il permesso),
frontend con rotta e guard, Dexie dove previsto, documentazione (questa scheda, [roadmap](../roadmap.md),
[privacy-gdpr.md](../privacy-gdpr.md), `docs/database.md`). In più: 1.20a cifratura verificata nel database (il
valore salvato non è in chiaro), IBAN mascherato, «Elimina dati HR» che azzera i campi, ADR; 1.20c l'operaio vede
solo le sue richieste, il capocantiere dà l'ok solo alle persone dei suoi cantieri e il capocantiere non vede il motivo delle assenze; 1.20d persone e cantiere della stessa
azienda; 1.20e righe sbagliate scartate senza fermare l'import.

## Decisioni confermate da Alex (12/12/2026)

Tutte le risposte proposte sono confermate, con una modifica alla 4.

1. **Chi vede la scheda HR completa** (IBAN, codice fiscale, documenti, idoneità)? → Solo Proprietà e Amministrativo.
   Il Manager vede le scadenze, non i dati; il Capocantiere vede corsi e «idoneità valida o scaduta».
2. **Idoneità sanitaria: cosa scriviamo?** → Solo il giudizio del medico competente (idoneo, con limitazioni, non
   idoneo), la data e la scadenza, più le limitazioni di lavoro («no lavori in quota»), mai diagnosi. Le limitazioni
   le vede anche il capocantiere delle persone sui suoi cantieri, perché servono a non mandarle in pericolo.
3. **Malattia: serve caricare il certificato?** → No. L'operaio scrive le date e il numero di protocollo INPS; nessun
   file. Nemmeno per le ferie servono allegati.
4. **Chi approva ferie e permessi?** → In due passi: il capocantiere dà il suo ok alle ferie e ai permessi degli
   operai dei suoi cantieri, poi conferma Manager, Amministrativo o Proprietà. Per la malattia il capocantiere vede
   solo «assente», senza motivo.
5. **Richieste di personale: chi chiede e chi risponde?** → Chiede il capocantiere per i suoi cantieri (anche il
   Manager); risponde il Manager o la Proprietà indicando le persone, e da lì con un clic le impegna sul cantiere.
6. **Dati che il prototipo aveva e che proponiamo di non tenere**: casellario giudiziario, note libere nella scheda
   HR, motivo dettagliato dei permessi (es. Legge 104). → Non li teniamo. Se il casellario serve per un appalto, si
   annota solo «verificato il…».
7. **Per quanto teniamo i dati di chi lascia l'azienda?** → IBAN e idoneità si cancellano alla cessazione; il resto
   della scheda HR e i corsi 10 anni; ferie e malattie 5 anni. Da far confermare al consulente del lavoro. In questa
   prima versione si cancella con un pulsante, non in automatico.
8. **Lettura degli attestati con l'IA, come nel prototipo?** → Non subito: vorrebbe dire mandare nome, codice fiscale
   e data di nascita al fornitore dell'IA. In 1.20b gli attestati si inseriscono a mano; la lettura con l'IA diventa
   una voce a sé, dopo aver verificato il contratto con il fornitore.
