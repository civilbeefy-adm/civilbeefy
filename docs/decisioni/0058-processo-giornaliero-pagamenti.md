# ADR 0058 — Processo giornaliero dei pagamenti e coda email della piattaforma

- **Stato**: accettata (voce 1.5b della roadmap)
- **Data**: 2026-12-13

## Contesto
Le condizioni economiche ([ADR 0033](0033-storico-economico-senza-chiavi-esterne.md), voce 1.5a) hanno dati, API e generazione manuale
delle scadenze. Mancano tre cose che non dipendono da un amministratore collegato: la scadenza del mese creata da sola,
la sospensione automatica dopo il ritardo massimo e un riepilogo email agli amministratori della piattaforma. Le email
esistenti (`email_deliveries`, `NotificaService`) sono per tenant: gli amministratori della piattaforma non
appartengono a nessuna azienda e non stanno nella rubrica `app_users`.

## Decisione
1. **Processo giornaliero** `ProcessoEconomiaGiornaliero` (modulo `piattaforma/`), alle 6:15 ora di Roma
   (`civil-beefy.platform.economics.daily-cron`, variabile `PLATFORM_ECONOMICS_CRON`). Lavora con
   `ContestoWorker` `platform-admin`, lo stesso della console: le tabelle che tocca (`tenants`, `licenses`,
   `platform_audit`, tabelle economiche) hanno già quella policy. Nessuna policy nuova sulle tabelle delle aziende.
2. **Una sola istanza alla volta**: `pg_try_advisory_xact_lock` all'inizio della transazione; un'altra istanza
   dell'API salta il giro. Tutte le operazioni sono comunque idempotenti (scadenza unica per azienda e mese, sospensione
   solo di aziende attive, riepilogo unico per giorno e destinatario).
3. **Sospensione automatica**: la stessa operazione della sospensione manuale, con autore `system` / «sistema» in
   `platform_audit` (dettagli: importo e data del ritardo, nient'altro) e `tenant_billing_state.auto_suspended_at`. Il
   ritardo si conta da `max(scadenza non pagata più vecchia, riattivazione)`; la sospensione scatta il giorno dopo la
   soglia. Ogni passaggio da sospesa ad attiva dalla console scrive `reactivated_at`. **La riattivazione resta manuale.**
4. **Coda email della piattaforma** `platform_email_outbox` (V29): senza `tenant_id`, con una chiave di unicità
   (`dedupe_key`). Due policy: `platform-admin` la scrive, `email-dispatcher` la svuota. La consegna è di
   `InviatoreEmail`, con gli stessi tentativi e la stessa attesa crescente delle email delle aziende.
5. **Destinatari** dalla variabile `CIVIL_BEEFY_PLATFORM_ALERT_EMAILS` (separati da virgola), non dal realm
   `piattaforma`: il codice resta indipendente dal provider di identità. Vuota, o email disattivate: nessuna email,
   le scadenze e le sospensioni avvengono comunque.
6. **Contenuto**: un solo riepilogo al giorno, solo se ci sono sospensioni del giorno, preavvisi (sospensione entro 7
   giorni), nuovi ritardi (scadenza di ieri non incassata) o scadenze dei prossimi 7 giorni da incassare. Nome
   dell'azienda, importo e date: nessun altro dato.

## Conseguenze
- Un giorno saltato (API ferma alle 6:15) non perde la scadenza del mese né la sospensione: il giro dopo le recupera.
  Si perde solo la riga «nuovi ritardi» di quel giorno; il ritardo resta visibile nella console.
- La coda della piattaforma contiene indirizzi degli amministratori e importi: nessuna azienda la vede (RLS) e non
  passa dai log. Le email inviate o fallite si cancellano dopo 90 giorni, nello stesso processo.
- Prima di sospendere, il processo blocca la riga dell'azienda e rilegge soglia e riattivazione: una riattivazione
  fatta dalla console nello stesso momento non viene annullata.
- Nei test il processo pianificato è spento (`daily-cron: "-"`): i test chiamano `esegui()` con il giorno voluto.
- Gli avvisi in console all'amministratore che riattiva un'azienda ancora in arretrato sono della voce 1.5c
  (schermate), che legge `billing` e `summary` della scheda Economia.
