# ADR 0064 — Cantiere corrente nell'intestazione

- **Stato**: accettata (voce 1.7d della roadmap; indicazione di Jorge del 16/12/2026)
- **Data**: 2026-12-16

## Contesto
Ogni pagina di cantiere (attrezzature, gasolio, ore, squadre, rapportini, DDT, materiali, Gantt, contabilità…) aveva
una propria tendina «Cantiere», con regole diverse: alcune ricordavano l'ultima scelta in `localStorage` (tre chiavi
diverse), altre ripartivano dal primo cantiere, altre ancora offrivano «Tutti i cantieri». Chi lavora su un cantiere
doveva sceglierlo di nuovo a ogni pagina, e passando da una pagina all'altra poteva trovarsi su cantieri diversi.

## Decisione
1. **Un solo cantiere corrente, nell'intestazione.** `CantiereCorrenteService` (`core/cantiere-corrente/`) tiene il
   cantiere su cui lavora l'utente; `SelettoreCantiereComponent` lo mostra nella barra superiore, accanto al logo.
2. **Quali cantieri.** Quelli che il server fa vedere all'utente (`GET /api/sites`, già filtrato per ambito: tutta
   l'azienda o solo i cantieri di cui è responsabile). Prima i cantieri non chiusi, poi i chiusi (per consultarne
   l'archivio).
3. **Scelta automatica.** Con un solo cantiere è scelto da sé e l'intestazione lo mostra come etichetta; con più di uno
   parte il primo aperto e un menu permette di cambiarlo. Se il cantiere scelto non è più visibile si torna al primo.
4. **Le pagine non scelgono più il cantiere.** Leggono `CantiereCorrenteService.id` e si ricaricano quando cambia.
   Spariscono le tendine «Cantiere» e le opzioni «Tutti i cantieri». Un link con il cantiere (`?site=` dei rapportini,
   `?cantiere=` del Gantt, per esempio dalle notifiche) rende quel cantiere il corrente.
5. **Solo la dashboard vede tutti i cantieri** (aggregati del server). Restano fuori dal cantiere solo le pagine
   della fase iniziale e di amministrazione: utenti, ruoli, dati dell'azienda, elenco cantieri (quando un cantiere non
   c'è ancora). Personale mostra le persone del cantiere corrente e quelle disponibili (su nessun cantiere), non quelle
   di altri cantieri; il parco attrezzature mostra i mezzi di proprietà su questo cantiere, quelli disponibili in
   magazzino e i venduti, con le sole quantità del cantiere corrente.
6. **Restano i campi che assegnano un record a un cantiere** (cantiere di un'attrezzatura, di una persona, di un DDT
   da correggere): non sono filtri ma dati del record. Le nuove squadre, segnalazioni e DDT nascono sul cantiere
   corrente.
7. **Dove si ricorda.** La scelta sta nei metadati locali (`meta`, chiave `cantiere-corrente`, IndexedDB), che
   appartengono all'utente e si cancellano all'uscita. Le tre chiavi `localStorage` di prima si tolgono alla prima
   lettura.

## Conseguenze
- Nessuna modifica all'API né al database: i filtri per cantiere esistevano già, cambia solo chi li sceglie.
- Il controllo resta nel backend: il selettore mostra solo i cantieri visibili, ma ogni endpoint continua a
  verificare l'ambito del cantiere richiesto.
- La dashboard resta aziendale; filtrarla per il cantiere corrente richiede un parametro `siteId` negli endpoint
  `/api/dashboard/...` (voce futura).

## Aggiornamento del 17/12/2026 (voce 1.12x)
Su richiesta di Jorge l'**elenco personale non segue più il cantiere corrente**: mostra tutto il personale
dell'azienda, ogni persona con il suo cantiere o «Disponibile», uguale su qualunque cantiere. Il cantiere corrente resta
solo il bersaglio di «Impegna su questo cantiere». Il resto del punto 5 (parco attrezzature) non cambia.
