# Inventario del prototipo «CivilBeefy Beta»

Fonte: prototipo interattivo di Alex (un solo file HTML/JS di 6.115 righe, condiviso come artefatto «CivilBeefy Beta»), letto per intero l'11/12/2026.
È un **riferimento di comportamento**, non un elenco di requisiti: dove contraddice una scheda in `docs/moduli/` o una regola di `CLAUDE.md`, vincono queste.
Le schede dei moduli citano la sezione di questo file come fonte; per i dettagli si consulta il prototipo, non lo si rilegge tutto.
Corrispondenze con la [roadmap](../roadmap.md) in fondo.

## Moduli (riga approssimata nel prototipo)
Home (~4650), Utenti e ruoli (~4100), Cantieri e nomine (~4000), Maestranze (~150), Attrezzature (~760), Rapportini (~1560, con Lista da fare ~3900), Materiali (~1090),
Fornitori (~1800), Contabilità (~2480), Gantt e WBS (~3630), Archivio (~5300). Extra: richieste ferie/malattia (~5140), richieste di personale (~4720),
registro gasolio (~5960), fatture di manutenzione (~5600), scheda HR e corsi (~5480), import Excel del personale (~5800), costi industriali via Excel (~4900).

## Ruoli e visibilità
Nel prototipo «Vista come»: operaio, caposquadra, capocantiere, amministrativo, manager, proprietà. Nella matrice compaiono anche responsabile e subappaltatore, senza schermate.
- **Operaio / caposquadra**: ore proprie, gasolio, segnalazioni, DDT con foto, materiale usato, richieste d'offerta (solo richiesta), foto in archivio. Nessun costo.
- **Capocantiere**: tutto il cantiere; niente costi (costo orario in sola lettura); SAL attivi in sola visione; SAL dei subappaltatori li gestisce ma non conferma, sblocca né paga.
- **Amministrativo**: costi, HR, fatture di manutenzione, contratti; ufficio richieste d'offerta.
- **Manager**: tutto sui propri cantieri. **Proprietà**: tutto, tutti i cantieri e la liquidità. La Situazione del cantiere è solo di manager e proprietà.
- Matrice 0 nessuno / 1 vede / 2 modifica / 3 approva per 11 moduli, modificabile ma **non applicata** dal codice.

## Funzioni per modulo ([completo] / [parziale] / [segnaposto])
- **Maestranze**: ore giornaliere di operaio e capo (priorità al capo, conferma) [c]; cassa integrazione con motivo [c]; squadre [c]; subappalto e cottimo con mezzi e ore [c]; elenco con filtri, impegno e rilascio per cantiere, import/export xlsx [c]; scheda HR (anagrafica, IBAN, idoneità, 50 corsi con scadenze, attestati letti dall'IA) [c]; ferie e malattia con allegati fino a 5 MB [c]; richieste di personale al manager [c]; foto nelle ore [s].
- **Attrezzature**: inventario di cantiere e parco aziendale con quantità e assegnazioni [c]; noleggi con costo maturato e scadenze [c]; ore delle macchine con proposta del caposquadra [c]; segnalazioni guasto (aperta, in carico, chiusa) [c]; vendita e fuori parco [c]; fatture di manutenzione con IA [c]; registro gasolio (cisterne, travasi, soglia 20%, consumi per mezzo, export xlsx) [c]; foto del problema [s].
- **Materiali**: DDT da foto con lettura IA, conferma del capo, carico e scarico [c]; scorta minima, stati, ripartizione su WBS, calcolatrice quantità [c]; valore del magazzino solo per chi vede i costi [c].
- **Rapportini**: giornaliero con persone e mezzi automatici da Maestranze e Attrezzature, lavorazioni per ditta, meteo, annotazioni, dettatura smistata dall'IA, chiusura e riapertura [c]; archivio settimanale [p]; Lista da fare manager → capo → squadre con esito [c].
- **Fornitori**: indagine di mercato con anagrafica unificata, lettura di visura, fattura e biglietto con IA, controllo P.IVA [c]; richieste d'offerta a 6 stati con offerte, punteggio di idoneità, messaggi, ritardi [c]; integrazione Gmail con analisi IA delle offerte [p].
- **Contabilità**: costi industriali (uomo, subappalti, materiali, attrezzature, vari, SG%, utile%) [c]; attiva con SAL, liste in economia, accordi bonari, riserve, fatture e incassi [c]; passiva con SAL dei subappaltatori (Lavori e fornitura-posa), lettura IA, conferma, blocco e sblocco con log, pagamento, ripartizione WBS, stampa [c]; Situazione del cantiere con rettifiche, blocco e storico degli snapshot [c]; fatture passive manuali [p, non esposte].
- **Gantt e WBS**: 4 versioni (contratto, progetto, attuale, prova), predecessori, riprogrammazione automatica, confronto, import da Excel, MS Project e PDF con IA, risorse e giorni-uomo [c]; WBS con costi per voce [c].
- **Home**: numeri dell'azienda (indicatori, grafici, piano pagamenti a 6 mesi, piano finanziario a 12 mesi, saldo di cassa) [c, dati reali solo sul Cantiere A]; costi operativi per voce e mese [c]; «operativa di oggi» con «da approvare» [c].
- **Cantieri e nomine**: scheda cantiere, semaforo costi e ritardo, nomine D.Lgs. 81 con lettera .doc [c, un solo cantiere reale]. **Utenti e ruoli**: procedura guidata di azienda, inviti con codice [p, account simulati].
- **Archivio**: foto per settimana [c]; contrattualistica con stati, scadenze e importi riservati [c]; stazione appaltante con protocollo e termini, preavviso 15 giorni [c].

## Regole e calcoli notevoli
- Ore effettive = valore del capo se presente, altrimenti dell'operaio; la cassa integrazione è esclusa da ore e costo.
- Noleggio = tariffa × (giorni + 1); mensile tariffa × giorni / 30. Ore attrezzatura × costo orario, con pesi frazionari se la settimana o il mese è a cavallo del periodo.
- Giacenza = somma dei movimenti; scarico oltre giacenza bloccato; sotto scorta segnalato.
- Costi industriali: subappalto = SAL confermati, altrimenti ore × costo; le ore dei subappaltatori con SAL e i DDT già in SAL non si contano due volte. Totale = costi + SG% + utile%.
- Semaforo cantiere: scostamento costi giallo > 5%, rosso > 10%; ritardo giallo > 7 giorni, rosso > 15; vale il peggiore.
- Riserve a ricavo solo se accolte, parziali o in accordo e fatturate. SAL dei subappaltatori in scadenza a data SAL + giorni di pagamento (60 predefiniti); incassi a 60 giorni; piano finanziario con stima uniforme del residuo.
- Gantt: durata senza domeniche, 8 ore al giorno per i mezzi, avanzamento bloccato se i predecessori sono sotto il 100%.
- Gasolio: il consumo medio esclude il primo rifornimento; un travaso è vincolato a giacenza e capacità.

## Cosa il prototipo non è (da portare nel prodotto)
- Nessun tenant, RLS, token o offline: stato su un database in tempo reale, accesso simulato da «Vista come»; ID non UUID v7; permessi non applicati dal codice.
- IBAN, codici fiscali, permessi di soggiorno e casellario in chiaro; allegati base64 nel database (10 MB, 5 MB per ferie e attestati).
- IA (lettura documenti, dettatura, smistamento), Gmail e librerie da CDN dipendono dall'ambiente claude.ai: da riprogettare nel modulo `ia/`, con ripiego manuale.
- Notifiche solo nella pagina (barra, badge, vibrazione): nessun push né email. Export CSV (`;` con BOM) quasi ovunque, xlsx per personale, parco, gasolio e modello costi.

## Incongruenze da decidere con Alex
1. Amministrativo: matrice a zero su Rapportini, Contabilità e Gantt/WBS, ma i testi e le schede lo trattano da utente contabile (codice morto).
2. Operai con schede di contabilità visibili, contro la matrice a 0.
3. Costo orario: il testo dice che il capo lo vede, il codice lo esclude per ramo.
4. «Ufficio» richieste d'offerta: il commento dice Manager e Proprietà, il codice include l'Amministrativo.
5. Multi-cantiere solo abbozzato (un solo cantiere con dati reali); termini di pagamento dei subappaltatori letti solo dal Cantiere A.
6. Responsabile e Subappaltatore/Cottimista: ruoli in matrice senza schermate.

## Corrispondenza con la roadmap (all'11/12/2026)
Maestranze 1.12, Rapportini 1.13 (con la Lista da fare), Materiali 1.14, Gantt e WBS 1.10-1.10d ✅. Attrezzature 1.16 (restano import e fatture di manutenzione).
Contabilità 1.17, Cantieri 1.9, Home 1.8, Utenti e ruoli 2.x in corso. **Senza riga di roadmap: Fornitori** (indagine di mercato, richieste d'offerta, Gmail) e **Archivio** (foto, contrattualistica, stazione appaltante):
la riga si aggiunge quando una sessione sta per prenderli. HR, corsi, ferie e richieste di personale **non sono coperti** da `docs/moduli/maestranze.md` (sono in «Fuori scopo (per ora)», senza riga di roadmap né tabelle); in `VociMenu` esistono già le voci `maestranze-ferie` e `maestranze-richieste`, senza pagina né endpoint. Aggiunte le righe 1.18 (Fornitori), 1.19 (Archivio) e 1.20 (Personale: HR, corsi, ferie e richieste), tutte ⬜ e senza scheda: la scheda si scrive e si conferma prima del codice.

**Controllo del 17/12/2026** (codice confrontato con questo inventario): Maestranze 1.12 (tranne 1.12l e 1.20), Rapportini 1.13, Materiali 1.14 e Contabilità 1.17a-d sono costruiti. Attrezzature: 1.16a-d costruite; restano le decisioni del 16/12 (nuove voci **1.16f–1.16m**, import da Excel compreso), i mezzi dei subappaltatori (1.12g) e le fatture di manutenzione (1.16e, con Fornitori). Restano senza scheda e senza codice Fornitori (1.18), Archivio (1.19) e Personale (1.20); nel menu sono voci «In arrivo». Dalla Beta mancano anche: versioni con nome, import e risorse del Gantt; lettera di nomina in Word; piano pagamenti e piano finanziario in Dashboard; invito via WhatsApp con codice e procedura guidata iniziale; valore del magazzino e calcolatrice delle quantità.
