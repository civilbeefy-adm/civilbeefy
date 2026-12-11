# ADR 0044 — Materiali e DDT: righe nel DDT, movimenti sostituiti alla conferma, foto prima del DDT

- **Stato**: accettata l'11/12/2026, voce costruita (voce 1.14a della roadmap; la conferma di Jorge non risulta nel repository)
- **Data**: 2026-12-09

## Contesto
In cantiere l'operaio fotografa il DDT quando arriva il camion, spesso senza rete; il capocantiere controlla le
righe, assegna le voci WBS e conferma. Le regole di Alex (Jorge.md §8 punto 7, decisioni dell'8/12/2026 in
[materiali-ddt.md](../moduli/materiali-ddt.md)) dicono che modificare un DDT **sostituisce** i movimenti, non li somma;
che la voce WBS si prende dalla riga, poi dal DDT, poi dalla scheda del materiale; che l'elenco materiali è unico per
l'azienda.

## Decisione
1. **Tre tabelle** (V18): `materials` (unica per azienda, nome unico senza maiuscole tra i non cancellati),
   `delivery_notes` e `material_movements`, tutte con RLS e colonne di sincronizzazione.
2. **Le righe del DDT stanno in una colonna JSONB** validata dall'API, non in una tabella: si leggono e si scrivono
   sempre insieme al DDT, con un'unica scrittura dalla outbox (niente DDT con metà delle righe). Le quantità per
   materiale e cantiere si sommano dai movimenti.
3. **Movimenti solo dal server**: alla conferma (e a ogni salvataggio di un DDT confermato) il servizio cancella
   logicamente i movimenti del DDT e li ricrea dalle righe. La voce WBS del movimento è già risolta: riga → DDT →
   ultima WBS usata per quel materiale nello stesso cantiere (sostituisce la «WBS della scheda materiale», perché le
   WBS sono attività del Gantt di ogni cantiere e l'elenco è unico). Le righe senza materiale si abbinano per nome o
   creano una scheda nuova, con il prezzo della bolla se c'è.
4. **Prezzo**: la riga ha un prezzo facoltativo «sulla bolla», copiato nel movimento. Il costo vale prezzo dell'ordine
   APV (quando ci sarà il modulo Fornitori) → prezzo della bolla → costo della scheda materiale.
5. **Due livelli di scrittura** sullo stesso `PUT /api/delivery-notes/{id}`: con solo `materiali-carica-ddt:edit` si
   scrivono cantiere e nota, solo sui DDT propri e ancora da controllare; con `materiali-ddt:edit` tutto, compresa la
   conferma. Un DDT confermato non torna «da controllare»; uno scartato non rinasce da un reinvio della outbox (409).
   Un reinvio identico di un DDT confermato non cambia nulla (niente «modificato da» spurio).
6. **Foto prima del DDT**: le foto sono allegati `delivery_notes` con controllo di riga (ADR 0042). Poiché la foto
   scattata offline può arrivare al server prima del DDT, un DDT **non ancora esistente** si può allegare da chi può
   caricare DDT; da quando esiste valgono le regole di lettura del DDT (chi l'ha caricato o chi gestisce i DDT del
   cantiere). Gli id sono UUID v7 generati sul dispositivo, non indovinabili.
7. **Amministrativo** (modello versione 3): DDT ed elenco materiali in sola lettura, con le foto.

## Conseguenze
- Le righe non sono interrogabili con SQL semplice: per report per materiale si usano i movimenti.
- Lo scarico («Materiale usato», 1.14c) userà la stessa tabella dei movimenti con `kind = out`.
- La lettura automatica della foto (1.14b) scrive le righe nel DDT e usa `ai_status`: vedi sotto.

## Lettura con IA (1.14b)
1. **Immagini nel modulo `ia/`**: `MessaggioIa` porta allegati (tipo MIME e byte) e `RichiestaIa.jsonOutput` chiede
   una risposta solo JSON. Gemini li riceve come `inlineData` e `responseMimeType: application/json`; un altro
   provider (Claude) implementa le stesse due cose. I byte arrivano dall'archivio S3 con `FileAllegatiService`
   (solo allegati confermati, al massimo 14 MB per stare sotto i 20 MB di Gemini dopo il base64).
2. **Quando parte**: da sola, **una volta**, quando un DDT da controllare ha la sua prima foto confermata. Due punti
   di partenza, perché offline la foto può arrivare prima o dopo il DDT: l'evento `AllegatoConfermato` (pubblicato da
   `allegati/` dopo il commit, così `allegati/` non conosce i DDT) e il salvataggio del DDT. Un `UPDATE ... WHERE
   ai_status = 'none'` prenota la lettura, così due foto insieme non avviano due letture. Gira in un esecutore
   dedicato (2 alla volta, coda di 200) nel contesto del tenant di chi ha caricato: niente `ContestoWorker`, niente
   policy RLS nuove. Il capocantiere la rilancia con «Leggi con IA» (`POST /api/delivery-notes/{id}/read`,
   sincrona, `materiali-ddt:edit`).
3. **Cosa scrive**: solo i campi ancora vuoti (fornitore, numero, data) e le righe se non ce ne sono, così non
   sovrascrive il capocantiere; materiale abbinato per nome esatto all'elenco, riga `uncertain` se l'IA non è sicura
   o la quantità non si legge. Su un DDT già confermato non scrive nulla. Stato `pending` e `failed` si scrivono senza
   toccare `version` (non sono modifiche del DDT); il risultato sì, così una modifica partita prima riceve 409.
4. **Limiti**: serve la funzionalità di piano `aiAssistant` e un provider configurato (`AI_PROVIDER`); ogni lettura
   conta nella quota mensile e si registra in `ai_usage` (azienda, utente, modello, token). Se manca qualcosa o l'IA
   non risponde, il DDT resta «da controllare» con il motivo in `ai_error`: nessun blocco.
5. **Dati inviati**: le foto della bolla e i nomi dei materiali; nessun nome di persone dall'applicazione
   (`docs/privacy-gdpr.md`).
