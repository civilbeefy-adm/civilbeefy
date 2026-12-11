# ADR 0047 — Lista da fare e racconti a voce del rapportino

- **Stato**: accettata l'11/12/2026, voce costruita (voci 1.13b e 1.13c della roadmap; la conferma di Jorge non risulta nel repository)
- **Data**: 2026-12-11

## Contesto
Nella Beta il capocantiere assegna compiti alle squadre (pagina «Lista da fare») e detta il rapportino con il
microfono del browser, che offline non funziona. Le risposte di Alex sono nella
[scheda Rapportini](../moduli/rapportini.md) (domande V1–V4 e L1–L5): registrazione anche senza rete, audio cancellato
alla chiusura, smistamento dell'IA solo come proposta modificabile, esito dei compiti di squadra segnato solo dal
caposquadra, notifiche.

## Decisione
1. **Lista da fare** (V23): `todo_tasks` (cantiere, titolo, dettagli, giorno, posizione, destinatari come array JSONB
   di persone e di squadre, attrezzature, `stage` `to_site_manager` | `assigned`, `status` `open` | `done`,
   `forwarded_from` per il giro dal Manager) e `todo_task_outcomes` (un esito per compito e persona, id deterministico
   calcolato dal client). Le squadre sono i capisquadra (`workers.team_leader`), come nelle ore.
2. **Permessi**: `rapportini-lista:view/edit` per chi gestisce la lista; chi lavora legge i propri compiti
   (`GET /api/todo-tasks/mine`) e manda l'esito con i permessi delle ore (`maestranze-ore`). Per un compito di squadra
   l'esito lo manda solo il caposquadra; il compito diventa `done` quando tutti i destinatari hanno detto «fatto».
3. **Notifiche** con `NotificaService`: ai destinatari di un compito nuovo (persone e membri delle squadre con un
   utente), al capocantiere del cantiere quando il Manager gli manda un compito, a chi ha creato il compito quando
   arriva un esito.
4. **Racconti a voce** (V24, `daily_report_dictations`): audio **WAV mono 16 kHz** registrato sul dispositivo
   (formato che ogni browser sa produrre e che il fornitore IA legge), salvato come allegato `audio/wav` e inviato con
   la coda degli allegati, quindi anche offline. All'arrivo dell'audio il server lo trascrive una volta con il modulo
   `ia/`; «Smista tra le ditte» chiede all'IA una proposta per gruppo del rapportino (codici G1…Gn, i codici
   sconosciuti finiscono in «non assegnato»). La proposta non scrive nulla: l'utente la corregge e la aggiunge in coda
   alle lavorazioni e alle note.
5. **Audio cancellato alla chiusura** del rapportino (file nello storage e allegato), resta il testo. Senza IA
   (fornitore `none` o funzionalità assistente non nel piano) il racconto resta `failed` con un messaggio: si ascolta e
   si scrive a mano.

## Conseguenze
- Il microfono e la posizione richiedono i permessi del browser e, su Android, `RECORD_AUDIO` e
  `ACCESS_*_LOCATION` nel manifest.
- I compiti ricorrenti, il collegamento con il Gantt e i compiti ai subappaltatori restano fuori (scheda).
- La voce è un dato personale: va citata nell'informativa e nel contratto con il fornitore IA
  ([privacy-gdpr.md](../privacy-gdpr.md)).
