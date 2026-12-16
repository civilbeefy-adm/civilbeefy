# ADR 0060 — La squadra di cantiere è un'entità

- **Stato**: superata da 0066 (16/12/2026, [ADR 0066](0066-squadra-del-caposquadra.md)); era accettata (voce 1.12m della roadmap; risposte di Alex del 14/12/2026); il punto 5 è modificato dall'[ADR 0063](0063-caposquadra-si-imposta-dopo.md): il caposquadra si imposta dopo
- **Data**: 2026-12-14

## Contesto
Fin dalla voce 1.12a la squadra non esiste come entità: è «il caposquadra X e le persone con `team_leader_id` = X»
(ADR 0042, scheda [maestranze](../moduli/maestranze.md)). Non ha nome, cantiere proprio né storico; una persona ha un
solo `site_id` e spostarla cancella il passato; rapportino e lista da fare indicano la squadra con l'id del
caposquadra. Il diagramma UML delle entità lo mostra come lacuna.

## Decisione
1. **Due tabelle** con RLS e colonne di sincronizzazione (V32): `squadre` (`site_id`, `name`, `leader_id`, `active`,
   `notes`) e `squadra_membri` (`squad_id`, `worker_id`, `valid_from`, `valid_until`, `role` `leader`/`worker`).
2. **Una persona sta in una sola squadra al giorno**: i periodi di una stessa persona non si sovrappongono (409). Il
   controllo è nel servizio e non in un vincolo del database, perché le righe cancellate (tombstone) non contano.
3. **Una squadra non cambia cantiere**: se serve, se ne crea una nuova e la vecchia si disattiva; ore e rapportini
   passati restano legati al cantiere giusto (422 al tentativo). Disattivare la squadra chiude i periodi aperti dei membri.
4. **In squadra c'è solo il personale della ditta** (`kind = company`); subappalto e cottimo restano fuori squadra,
   con la scheda della ditta nel rapportino, come oggi.
5. **Il caposquadra è un membro `leader`**: lo crea il servizio quando la squadra nasce o cambia caposquadra (il
   vecchio periodo si chiude il giorno prima). Il ruolo `leader` è ammesso solo per il caposquadra della squadra.
6. **Permessi**: nessuno nuovo; si usano `maestranze-elenco:view` e `:edit`. Di default le modifica il capocantiere
   (è nel modello di ruolo); un'azienda può concederlo ad altri dai Ruoli. Il costo orario resta sulla persona.
7. **Dati esistenti**: la migrazione V32 crea una squadra «Squadra <cognome>» per ogni caposquadra attivo della ditta
   con un cantiere, con lui e le persone della ditta che lo hanno come caposquadra (periodo da `site_from`, o da oggi).
   Non modifica `workers`.
8. **Passi successivi, voci a parte**: la pagina Squadre (1.12n); rapportino (`group_key`) e lista da fare
   (`assignee_teams`) su `squad_id`, con `site_id` della persona derivato dalla squadra attiva (1.12o).

## Conseguenze
- Storico delle squadre per cantiere e per persona; basi per i rapportini per squadra vera.
- Finché non c'è 1.12o i due modelli convivono: `team_leader_id` della persona resta la fonte di rapportini e lista
  da fare, e le squadre non lo aggiornano da sole.
