# ADR 0062 — Rapportino, lista da fare e cantiere della persona seguono la squadra

- **Stato**: accettata (voce 1.12o della roadmap; risposte di Jorge del 14/12/2026); la chiave della squadra torna l'id del caposquadra con l'[ADR 0066](0066-squadra-del-caposquadra.md)
- **Data**: 2026-12-14

## Contesto
L'[ADR 0060](0060-squadra-di-cantiere.md) ha reso la squadra un'entità (V32) ma ha lasciato rapportino, lista da fare e
cantiere della persona sul vecchio modello: `daily_report_works.group_key` e `todo_tasks.assignee_teams` contenevano
l'id del **caposquadra**, «La mia squadra» e il permesso di scrivere le ore si ricavavano da `workers.team_leader_id`, e
il cantiere di una persona era `workers.site_id`, scritto a mano dall'elenco personale. I due modelli convivevano.

## Decisione
1. **La squadra del rapportino e della lista da fare è l'id della squadra.** `group_key` dei gruppi `team` e gli
   elementi di `assignee_teams` sono id di `squadre`. L'etichetta del gruppo è il nome della squadra, con tra parentesi
   gli altri presenti. Una squadra assegnabile a un compito è attiva e dello **stesso cantiere** del compito (422).
2. **Il rapportino è per squadra e cantiere.** Una persona della ditta è nel gruppo della sua squadra se quel giorno è
   in una squadra **del cantiere del rapportino**; se ha ore su un altro cantiere (la sua squadra è altrove) è una
   scheda sua. Chi non è in squadra resta una scheda sua; subappalto e cottimo restano per ditta.
3. **Il cantiere di una persona della ditta è quello della sua squadra** nel giorno. Chi non è in una squadra, perché
   senza caposquadra non può entrarci, **conserva il cantiere salvato nella scheda** (`workers.site_id`) e si
   cambia dall'elenco personale: nessun dato perso. Dall'elenco il cantiere di chi è in squadra non si cambia (il
   server ignora il campo; la scheda lo mostra in sola lettura).
4. **Un solo punto per ricavarlo.** In Java `AppartenenzeSquadra` (squadra, cantiere, caposquadra di ogni persona in un
   giorno); in SQL la funzione `cantiere_persona(tenant, persona, giorno)` e `oggi_roma()` (V33). I periodi sono quelli
   di `squadra_membri`: uscire da una squadra toglie il diritto alla squadra da quel giorno.
5. **Permessi invariati.** Il caposquadra scrive le ore di chi è nella sua squadra **quel giorno**; l'esito di un
   compito di squadra lo manda il caposquadra della squadra assegnata; nessun permesso nuovo. «Le mie ore» e «La mia
   squadra» ricevono squadra e cantiere dal server, perché il caposquadra non ha `maestranze-elenco:view`.
6. **Dati esistenti (V33).** Per ogni azienda, `group_key` delle lavorazioni, la chiave dei gruppi `team` nella
   fotografia dei rapportini chiusi e `assignee_teams` dei compiti passano dall'id del caposquadra a quello della sua
   squadra **sul cantiere del rapportino o del compito** (se più d'una, prima l'attiva, poi la più vecchia). Ciò che
   non corrisponde resta com'è: una chiave che non è una squadra si legge come il vecchio id del caposquadra, quindi lo
   storico non si perde. Le righe toccate cambiano versione e data per essere riscaricate dai telefoni. Le etichette
   storiche non cambiano.
7. **Colonne.** `workers.team_leader_id`, `site_id`, `site_from`, `site_until` restano in tabella (nessuna cancellazione
   ora); `team_leader_id` non è più letto da nessuna regola e il campo sparisce dalla scheda persona.

## Conseguenze
- Storico per squadra vera nei rapportini e nelle liste; una squadra che finisce non lascia id orfani.
- Il vecchio `team_leader_id` delle persone non ancora in una squadra smette di raggrupparle: serve metterle in
  squadra dalla pagina Gestione squadre (V32 ne ha create per i caposquadra con cantiere).
- Una scrittura accodata offline prima del rilascio con un id di caposquadra come squadra viene rifiutata (422): la voce
  resta in coda con l'errore e si rifà scegliendo la squadra.
- Le persone senza squadra con un cantiere salvato lo conservano; se in futuro il cantiere dovesse venire solo dalla
  squadra, servirà una decisione e una migrazione a parte.
