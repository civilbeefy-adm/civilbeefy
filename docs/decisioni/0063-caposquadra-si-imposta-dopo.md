# ADR 0063 — Il caposquadra si imposta dopo la creazione della squadra

- **Stato**: superata da 0066 (16/12/2026, [ADR 0066](0066-squadra-del-caposquadra.md)); era accettata (voce 1.12p della roadmap; indicazione di Jorge del 14/12/2026 dopo la prova di Gestione squadre)
- **Data**: 2026-12-14

## Contesto
L'[ADR 0060](0060-squadra-di-cantiere.md) (punto 5) voleva il caposquadra già alla creazione: `squadre.leader_id` era
obbligatorio e il servizio ne faceva subito un membro `leader`. Provando la pagina Gestione squadre (1.12n) è emerso
che non è il modo in cui si lavora: si crea la squadra, si mettono le persone nella tabella dei membri e **solo allora**
si sceglie chi la guida.

## Decisione
1. **La squadra nasce senza caposquadra.** `squadre.leader_id` diventa facoltativo (V34); il popup «Nuova squadra» ha
   nome, cantiere e note, non il caposquadra.
2. **Il caposquadra si imposta dalla tabella dei membri** («Imposta caposquadra» nel menu di una persona). Può guidare
   una squadra chi nell'elenco personale è segnato caposquadra, attivo e della ditta (come prima, 422 altrimenti). Se
   la persona è già in squadra diventa `leader` sul suo periodo; altrimenti entra da oggi. Il caposquadra precedente
   esce dal ruolo e dalla squadra da oggi (il vecchio periodo si chiude il giorno prima, o sparisce se era di oggi):
   per tenerlo in squadra lo si aggiunge come persona. La pagina lo chiede prima di cambiarlo.
3. **Finché manca il caposquadra** la squadra esiste (nome, cantiere, membri, rapportino per squadra) ma nessuno la
   guida: nessun caposquadra scrive le ore per i suoi e non si assegnano compiti alla squadra (422: l'esito lo segna il
   caposquadra). Rapportino, ore e compiti già costruiti su `leader_id` (ADR 0062) trattano il valore nullo.
4. **Solo persone libere nell'aggiunta.** L'elenco di chi si può aggiungere a una squadra contiene le persone della ditta
   attive senza un periodo in corso o futuro in una squadra (questa o un'altra): una persona sta in una sola squadra al
   giorno (ADR 0060), il 409 del server resta la rete di sicurezza.
5. Il resto dell'ADR 0060 e dell'ADR 0062 non cambia.

## Conseguenze
- Una squadra appena creata non ha ancora chi scrive le ore dei suoi: lo dice la pagina («Caposquadra da impostare»).
- Le squadre già esistenti hanno tutte un caposquadra: la migrazione V34 non tocca i dati.
- Offline, dopo «Imposta caposquadra» la tabella mostra il nuovo ruolo dopo la sincronizzazione, perché il periodo
  `leader` lo scrive il server.
