# ADR 0066 — La squadra è il caposquadra con le persone assegnate a lui

- **Stato**: accettata (voce 1.12q della roadmap; indicazioni di Jorge del 16/12/2026, prototipo validato
  `docs/proposte/gestione-squadre-caposquadra.html`)
- **Data**: 2026-12-16
- **Supera**: [ADR 0060](0060-squadra-di-cantiere.md), [ADR 0063](0063-caposquadra-si-imposta-dopo.md) e, per la
  chiave della squadra, [ADR 0062](0062-rapportini-e-lista-su-squadre.md)

## Contesto
Con 1.12m–1.12p la squadra era un'entità (`squadre`, `squadra_membri`) con nome, cantiere, membri e periodi dal–al,
gestita da una pagina che creava squadre, membri e cambi squadra. In prova è risultata più pesante di come si lavora
in cantiere: una squadra non ha un nome suo, è «la squadra di» un caposquadra, e quello che serve al capocantiere è
vedere tutte le persone e metterle sotto un caposquadra.

## Decisione
1. **Niente entità squadra**: si tolgono `squadre` e `squadra_membri` dal database, l'API `/api/squads` e
   `/api/squad-members`, le tabelle Dexie `squads` e `squad_members`. La squadra è il caposquadra
   (`workers.team_leader = true`) con le persone che lo hanno come caposquadra (`workers.team_leader_id`), come prima
   di 1.12m. Il suo nome è «Squadra di *nome del caposquadra*».
2. **Chi la gestisce**: chi ha la modifica dell'elenco personale (`maestranze-elenco:edit`, cioè il capocantiere e chi
   sta sopra di lui) nomina e revoca i caposquadra e assegna le persone. Nessun permesso nuovo. Con un ruolo a dati
   «assegnati» si toccano solo squadre dei propri cantieri (quello dove la persona va e quello dove è; 404 fuori).
   Un caposquadra deve essere attivo e della ditta.
3. **Cantiere**: la squadra sta sul cantiere del caposquadra. Una persona assegnata prende il cantiere del suo
   caposquadra; `cantiere_persona()` restituisce il cantiere del caposquadra per chi ne ha uno, altrimenti quello della
   scheda. La pagina mostra le persone del cantiere corrente e quelle disponibili (senza cantiere).
4. **Revoca**: revocando un caposquadra le sue persone tornano libere (`team_leader_id` a nullo), sul cantiere.
5. **Solo personale della ditta** si assegna a un caposquadra; subappalto e cottimo restano un punto aperto.
6. **Rapportini e lista da fare**: la chiave della squadra (`daily_report_works.group_key`, i gruppi della fotografia,
   `todo_tasks.assignee_teams`) torna l'id del caposquadra. La migrazione converte gli id delle squadre nell'id del
   loro caposquadra; quelli di squadre senza caposquadra restano com'erano (l'etichetta salvata resta leggibile).
7. **Storico**: la tabella `team_leader_history` registra, con inizio e fine (`TIMESTAMPTZ`), chi era sotto quale
   caposquadra, chi era caposquadra e su quale cantiere. La riempie un trigger su `workers` a ogni cambio di
   `team_leader`, `team_leader_id`, `site_id` o cancellazione, così nessun percorso del codice la salta. La migrazione
   vi copia i periodi di `squadra_membri`. Per ora non ha API né pagina: è conservato per usi futuri. Ha `tenant_id` e
   la RLS come ogni tabella di dominio; non si sincronizza.
8. **Giorni passati**: il diritto del caposquadra sulle ore di un giorno passato si legge dallo storico (guidava la
   persona quel giorno), così chi cambia squadra non porta con sé le ore già scritte. Il resto (raggruppamento del
   rapportino, cantiere della persona) usa la situazione di oggi, come prima di 1.12m: un rapportino di un giorno
   passato riaperto dopo un cambio di squadra raggruppa secondo le squadre di oggi.
9. **Ruolo del caposquadra** (voce 1.12s, aggiunta il 16/12/2026 dopo la prova): la nomina dà all'utente collegato
   alla scheda (`user_id`) il ruolo `caposquadra`, la revoca o la cancellazione della scheda lo tolgono. Chi ha il solo
   `operaio` lo scambia, chi ha altri ruoli li tiene, chi resta senza ruoli torna `operaio`. È un'azione di sistema
   (`audit_ruoli` con origine `system` e come attore chi ha nominato) limitata a quei due ruoli, quindi senza la regola
   «nessuna escalation»: nominare è già consentito a chi ha `maestranze-elenco:edit`. L'utente deve esistere
   nell'azienda: il `user_id` della scheda è scritto da chi gestisce il personale, e un identificativo inventato o di
   un'altra azienda non riceve ruoli; se il provider di identità non risponde, la nomina vale senza ruolo (log). Il
   legame va in un solo verso: un ruolo tolto da «Utenti» non revoca il caposquadra, e i caposquadra nominati prima di
   1.12s non sono stati allineati. La revoca toglie `caposquadra` anche se era stato assegnato a mano.
   **Rischio accettato**: chi ha `maestranze-elenco:edit` può dare `caposquadra` a qualunque utente dell'azienda (anche
   a sé) collegandolo a una scheda e nominandola. Va bene finché il ruolo resta vicino al modello; un'azienda che
   aggiunge permessi forti al proprio `caposquadra` li rende raggiungibili da chi gestisce il personale.

## Conseguenze
- Più semplice: una sola fonte (la scheda persona) per squadra e cantiere, scritta con l'outbox delle persone.
- Si perde la squadra «senza caposquadra» e il periodo futuro programmato (dal–al) dei membri: le assegnazioni
  valgono da subito. Lo storico resta ricostruibile da `team_leader_history`.
- Gli id delle squadre nei rapportini di squadre mai guidate da nessuno restano chiavi non risolte, mostrate con
  l'etichetta salvata.
