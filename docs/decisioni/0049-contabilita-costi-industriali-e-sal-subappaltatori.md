# ADR 0049 — Contabilità: costi industriali calcolati e SAL dei subappaltatori con lucchetto

- **Stato**: accettata l'11/12/2026, voce costruita (voci 1.17a e 1.17b della roadmap, scheda confermata da Alex l'11/12/2026, da rivedere con Jorge)
- **Data**: 2026-12-11

## Contesto
La [scheda Contabilità](../moduli/contabilita.md) chiede di vedere quanto costa davvero ogni cantiere prendendo in
automatico ore, materiali, attrezzature e SAL dei subappaltatori, senza contare due volte la stessa spesa, e di
bloccare i documenti contabili confermati (regola 8 di Jorge.md). Il pacchetto `contabilita/` sta nel livello dominio
come gli altri moduli e non deve dipendere in Java da `maestranze/`, `materiali/` o `attrezzature/` (ADR 0023).

## Decisione
1. **Costi industriali calcolati sul server, non salvati** (`GET /api/accounting/industrial-costs?siteId=&from=&to=`).
   Il servizio legge con query proprie (JDBC) ore e persone, movimenti di carico dei DDT confermati, noleggi e
   acquisti, SAL confermati e costi scritti a mano. Così il numero è sempre coerente con i dati di origine, e il client
   offline mostra l'ultimo calcolo scaricato con la sua ora (`computedAt`).
2. **Regole contro il doppio conteggio**, nel calcolo:
   - una ditta di subappalto o cottimo con almeno un SAL confermato sul cantiere conta per i SAL, non per le ore (il
     confronto del nome della ditta ignora maiuscole e spazi ai lati);
   - un DDT compreso in un SAL confermato di **fornitura e posa** non conta nei materiali; un DDT sta in un solo SAL
     (409 se lo si mette in un secondo);
   - un SAL in bozza non conta da nessuna parte; sbloccarlo rimette ore e DDT nei rispettivi conti.
   Le esclusioni compaiono come note sotto i costi, i dati mancanti (costo orario, costo del materiale, tariffa del
   noleggio) come avvisi. I mezzi di proprietà valgono zero finché non ci sono le ore macchina (1.16c, domanda C4).
3. **Spese generali e utile per cantiere**, nuove colonne facoltative di `sites` (`overhead_pct`, `profit_pct`,
   `payment_days`) scritte solo da `PUT /api/site-contract-data/{siteId}`, senza toccare la versione del cantiere (la
   scheda cantiere non le conosce). SG = totale × SG %; utile = (totale + SG) × U %.
4. **Lucchetto dei SAL** (`subcontract_sals.status` = `draft` | `confirmed`). Conferma, sblocco e pagamento viaggiano
   nello stesso `PUT` idempotente dei dati (campi `status` e `paidOn`), così passano dalla outbox come ogni scrittura.
   Il server richiede il permesso nuovo **`accounting:approve`** per confermare, sbloccare e segnare o annullare un
   pagamento (403 senza); un SAL confermato risponde **409** a ogni modifica dei dati e alla cancellazione, anche per
   chi può sbloccare; il reinvio identico risponde 200 senza cambiare nulla. Ogni passaggio va nel registro `log`
   (JSONB: azione, chi, nome, quando). La riga si blocca (`SELECT … FOR UPDATE`) durante la scrittura.
5. **Righe figlie** del SAL (ripartizione WBS `subcontract_sal_splits`, DDT e voci di posa
   `subcontract_sal_delivery_notes`) con RLS, riscritte dal servizio a ogni salvataggio della bozza: non hanno
   sincronizzazione propria perché viaggiano dentro il SAL.
6. **`accounting:approve`** è dichiarato dal modulo con un `ContributoCatalogo` (`PermessiContabilita`) e assegnato ai
   modelli Proprietà v3, Manager v5 e Amministrativo v5; il Capocantiere v5 riceve la voce «Contabilità passiva» in
   modifica (prepara i SAL dei suoi cantieri, non li conferma) e non vede i costi industriali (domanda C2).
   L'Amministrativo v5 riceve anche `attachments:write` per registri e fatture dei SAL.
7. **Allegati dei SAL** con `entityType = subcontract_sals`: servono i permessi della passiva e il SAL deve essere di
   un cantiere nell'ambito dell'utente.

## Conseguenze
- La situazione «a tutto il…» (1.17d) userà lo stesso calcolo e salverà la fotografia dei numeri alla conferma.
- Il semaforo dei costi della scheda cantiere e la Dashboard potranno usare il totale calcolato (domanda C11) in una
  voce successiva.
- Le esportazioni «per Excel» sono CSV con il punto e virgola, come quelle esistenti; il modello dei costi a mano si
  ricarica come `.xlsx` (libreria `read-excel-file`, già usata) o `.csv`.
- Il costo orario usato è quello attuale della persona: lo storico dei costi orari è fuori scopo.
