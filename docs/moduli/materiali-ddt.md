# Modulo Materiali e DDT

> Stato: **confermato da Alex** l'8/12/2026 (risposte alle 9 domande in fondo), da rivedere con Jorge.
> 1.14a, 1.14b (ADR 0044) e 1.14c (ADR 0046) fatte. Voce **1.14** di [roadmap.md](../roadmap.md), divisa in tre parti: **1.14a** elenco materiali e
> DDT (caricamento, controllo e conferma, voce WBS per riga con Duplica, Apri e Modifica), **1.14b** lettura della
> foto con IA, **1.14c** materiale usato e giacenza. 1.14a e 1.14b sono il minimo per le prove di fine dicembre 2026.
> Fonte: Beta di Alex (modulo `mat`) e `Jorge.md` §5.7, §6 (`materiali`, `movmat`, `ddt`), §7 riga 1, §8 punto 7,
> §15.2 righe 17-19, §15.3 punti 2 e 4, Appendice A «Materiali». Priorità n. 3 per le prove, dopo
> [Maestranze](maestranze.md) e [Rapportini](rapportini.md).

**Scopo.** Quando arriva il materiale in cantiere, l'operaio o il caposquadra fotografa il DDT dal telefono (anche
senza rete) e lo invia. L'IA legge fornitore, numero, data e righe. Il capocantiere controlla, sistema le righe,
assegna a ogni riga la voce WBS e conferma: il materiale entra nel cantiere come movimento di carico, con il suo
costo. L'ufficio vede dal PC tutti i DDT e l'elenco dei materiali.

## Entità e campi
Migrazione **V18**, tutte le tabelle con `tenant_id`, RLS e colonne di sincronizzazione (`add_sync_columns`).

`materials` (elenco materiali, **unico per azienda**, vedi decisione 1): `name`, `unit` (pz, kg, t, m, m², m³, l,
sacchi, bancali, altro), `category`, `unit_cost` (NUMERIC, facoltativo: vuoto = «costo da completare»),
`supplier_name`, `min_stock` (scorta minima, facoltativa), `notes`, `active`. Unicità del nome tra i non cancellati
(indice parziale, senza distinzione di maiuscole).

`delivery_notes` (DDT): `site_id`, `supplier_name`, `number`, `note_date`, `wbs_task_id` (voce WBS del DDT intero,
facoltativa), `status` (`to_review` da controllare, `confirmed` confermato), `ai_status` (`none`, `pending`,
`done`, `failed`), `ai_error`, `uploaded_by`, `confirmed_by`, `confirmed_at`, `modified_by`, `modified_at`, `notes`.
Le foto (o il PDF) sono **allegati** già esistenti (modulo `allegati/`, controllo di riga dell'ADR 0042) legati
al DDT, fino a 5 per DDT (DDT di più pagine). Stesso fornitore + numero già presente: **avviso**, non blocco.

Righe del DDT: non c'è una tabella a parte, stanno nella colonna JSONB `delivery_notes.lines` (una voce per riga, con `id`): `description` (come scritta sul DDT), `quantity`,
`unit`, `materialId` (abbinamento all'elenco, vuoto = materiale nuovo), `uncertain` (la IA non è sicura: riga in
giallo), `unitPrice` (facoltativo, dalla bolla), `wbsTaskId`, `splitGroup` e `originalQuantity` per **Duplica** (la quantità che «il DDT dice»).

`material_movements` (movimenti): `site_id`, `material_id`, `kind` (`in` carico, `out` scarico dalla 1.14c),
`quantity`, `unit_price`, `wbs_task_id`, `delivery_note_id` (vuoto per i movimenti a mano), `movement_date`, `note`.
Li scrive **solo il server** alla conferma del DDT: modificare un DDT confermato li **cancella e ricrea**, non li
somma (regola di Alex, Jorge.md §8 punto 7).

**Voce WBS** = un'attività o un raggruppamento del [Gantt](gantt.md) del cantiere (`site_tasks`, la stessa che la
pagina «WBS» mostra con il codice 1, 1.1, 1.2…). Ordine di scelta, come nella Beta: WBS della riga → WBS del DDT →
ultima WBS usata per quel materiale nello stesso cantiere (sostituisce la «WBS della scheda materiale», perché
l'elenco è unico per azienda e le WBS sono di ogni cantiere, vedi decisione 1).

**Costo** di una riga = quantità × prezzo unitario: prezzo unitario dell'ordine dell'ufficio (Fornitori 1.18b: ordine più recente dello stesso cantiere, materiale e fornitore, vedi [fornitori.md](fornitori.md)) →
prezzo sulla bolla → costo della scheda materiale (decisioni 5-6). I costi si vedono solo con i ruoli che vedono i costi, come per il personale.

## Ruoli e permessi
Nessuna voce di menu nuova: esistono già in `VociMenu` (`materiali-elenco`, `materiali-ddt`,
`materiali-carica-ddt`, `materiali-usato`).
- **Carica DDT** (`materiali-carica-ddt`, area Lavoro): Operaio e Caposquadra fotografano, scelgono il cantiere e
  inviano; vedono i DDT che hanno caricato (**Apri** in sola lettura).
- **DDT** (`materiali-ddt`, area Coordinamento): Capocantiere, Manager e Proprietà controllano,
  confermano, aprono e modificano; «Tocca di nuovo per scartare» cancella un DDT (e i suoi movimenti).
  L'Amministrativo li vede in sola lettura (decisione 4; nuova versione del suo modello di ruolo).
- **Elenco materiali** (`materiali-elenco`): consultazione per chi ha i DDT, modifica per Capocantiere, Manager,
  Proprietà; costi solo per chi vede i costi.
- API: `PUT/DELETE /api/materials/{id}`, `PUT/DELETE /api/delivery-notes/{id}` (DDT con le sue righe in un'unica
  scrittura idempotente dalla outbox; `status: confirmed` conferma e scrive i movimenti), `POST
  /api/delivery-notes/{id}/read` (1.14b, avvia la lettura con IA), `GET` con filtri per cantiere, stato, fornitore,
  periodo, più `GET /api/delivery-notes/mine` (i DDT caricati da me) e `/wbs?siteId=` (voci WBS del cantiere). Ambito come per i cantieri (`AmbitiDati`): ognuno vede solo i DDT dei cantieri dove lavora.

## Schermate
- **Carica DDT** (telefono prima di tutto): pulsante grande «Fotografa il DDT» (fotocamera del telefono, si possono
  aggiungere altre pagine), cantiere già scelto se la persona lavora in un solo cantiere, nota facoltativa, «Invia».
  Sotto, «I DDT che ho caricato» con stato (in attesa di rete / da controllare / confermato).
- **DDT** (PC e telefono): elenco unico (`app-elenco`, ADR 0068, voce 4.6c) dei DDT del cantiere corrente, con i
  filtri a chip «Da controllare», «Confermati», «Possibili doppioni», ricerca su fornitore, numero, cantiere e chi
  l'ha caricato, e ordinamento; i DDT da controllare stanno in cima. «DDT senza foto» per inserirlo a mano (in una
  finestra). La scheda si apre nel **pannello laterale** con l'indirizzo `/materiali/ddt/:id` (si copia e si
  riapre, ↑ ↓ la fanno seguire alla riga); con modifiche non salvate non si cambia riga né si chiude finché non si
  salva o si sceglie «Annulla le modifiche». Chi ha solo «Carica DDT» apre i suoi a pagina intera
  (`/materiali/carica-ddt/:id`). Scheda del DDT:
  - foto a sinistra (su telefono in alto) con «Ingrandisci»; a destra fornitore, numero, data, WBS del DDT;
  - righe: descrizione, quantità (si possono scrivere operazioni, es. `12*3+4`), unità, materiale abbinato
    (o «nuovo materiale»), WBS; righe incerte in giallo con testo «da verificare»; «+ Aggiungi riga», «Togli riga»;
  - **Duplica**: crea una riga uguale e propone la differenza ancora da assegnare (100 → 60 + 40 → 60 + 25 + 15).
    Riquadro «Quantità totale sul DDT» con etichetta: verde *Tutto assegnato*, gialla *Mancano X*, rossa *Hai
    assegnato X in più* (sempre con testo, non solo colore);
  - «Controlla e conferma» (stato → confermato, scrive i movimenti), «Salva le modifiche» su un DDT già confermato
    (sostituisce i movimenti), con «confermato da… il…» e «modificato da… il…» in vista.
- **Elenco materiali**: elenco unico (`app-elenco`, voce 4.6c) con ricerca (nome, fornitore, categoria) e filtri a
  chip («In uso», «Sotto scorta», «Costo da completare», «Non più in uso»), selezione con «Esporta» ed «Elimina»
  per chi modifica, quantità
  caricata per cantiere, scheda con «Modifica dati», «Nuovo a mano», «Esporta in Excel» (scarica `materiali.csv`, non un file `.xlsx`: separatore «;», numeri con la virgola, si apre in Excel; le colonne dei costi ci sono solo con `materiali-elenco:view`).
- Stati vuoti e di caricamento con testo, tema chiaro e scuro, marchio del cliente (regole di CLAUDE.md).

## Offline
Tabelle Dexie `materials`, `delivery_notes` (con le righe dentro), `delivery_note_views` (cantiere proposto e ultime voci WBS) in una **nuova** `version()` (la 9; la 10 aggiunge `material_movements` per la 1.14c); `DatiLocaliService.clear()` svuota tutte le tabelle. La foto resta sul dispositivo e parte con la coda degli allegati quando torna la rete;
il DDT si crea subito sul telefono con un codice generato lì (niente doppioni se l'invio si ripete). La lettura con
IA parte **sul server** appena la foto è arrivata: il capocantiere trova il DDT già letto. Il capocantiere può
controllare e confermare anche offline: la conferma si accoda e i movimenti li scrive il server quando arriva.
Conflitti: DDT e righe si salvano insieme; sullo stesso DDT vince l'ultima modifica, con avviso a chi perde.

## Lettura con IA (1.14b)
Il modulo `ia/` oggi gestisce solo testo: si aggiunge la possibilità di mandare immagini e PDF al provider (Gemini,
già presente; il provider resta sostituibile, così si può provare anche Claude, vedi decisione 7). Si inviano solo la
foto del DDT e i nomi dei materiali dell'elenco (per l'abbinamento), nessun dato di persone. Risposta JSON con
fornitore, numero, data e righe (descrizione, quantità, unità, prezzo se scritto, materiale abbinato, `certo`). Ogni lettura registra
azienda, utente, modello, token e costo, e conta nella quota IA dell'azienda. Se l'IA non è configurata o non
risponde, il DDT resta «da controllare» e si compila a mano: nessun blocco. **Fatta** (ADR 0044, «Lettura con IA»).

## Decisioni di Alex (8/12/2026)
1. **Elenco materiali unico per azienda**; ognuno vede i materiali e i DDT **secondo il suo ruolo**: il
   capocantiere quelli del suo cantiere, il Manager quelli dei suoi cantieri, l'ufficio approvvigionamenti (APV) di
   tutti i cantieri. Nessun ruolo standard nuovo per ora: l'azienda crea il ruolo «Approvvigionamenti» dalla pagina
   Ruoli con ambito «tutti i cantieri» (un modello standard si può aggiungere dopo, d'accordo con Jorge).
2. **L'operaio** fa solo foto, cantiere e invio; le righe le controlla il capocantiere.
3. **Il capocantiere** che carica un DDT lo carica e lo conferma in un passo.
4. **Amministrativo**: DDT ed elenco materiali in sola lettura nel modello standard, modificabile dalla pagina Ruoli.
5-6. **Prezzi**: sulla riga del DDT c'è un prezzo unitario facoltativo (letto dall'IA se scritto sulla bolla, o
   inserito a mano). Il prezzo **che comanda** è quello dell'ordine fatto dall'ufficio APV: gli ordini arriveranno
   con il modulo Fornitori, quindi per ora l'ordine di scelta del costo è prezzo dell'ordine (quando ci sarà) →
   prezzo sulla bolla → costo della scheda materiale. Il materiale non in elenco si crea alla conferma, con il
   prezzo della bolla se c'è, altrimenti con «costo da completare».
7. **IA**: si parte con Gemini, con il provider sostituibile per provare Claude sugli stessi DDT veri. Confronto di
   pro, contro e costi in `/mnt/project-files/per-jorge/confronto-ia-ddt.md` (cartella di progetto di Alex).
8. **WBS facoltativa**, con l'avviso «N righe senza voce WBS» prima della conferma.
9. **Anche PDF**, non solo foto.

## Fuori scopo (per ora)
Magazzino centrale (rimandato anche nella Beta), ordini
dell'ufficio APV (con Fornitori), abbinamento alle fatture e ai SAL di «fornitura e posa» (arriva con Contabilità, Jorge.md §15.3 punto 2),
collegamento con le richieste di offerta e con l'Indagine di mercato dei fornitori (Jorge.md §15.4), costi
nella WBS del Gantt (pagina «WBS» con costi, dopo le prove).

## Note e dipendenze
Dipende da Cantieri (1.9), Gantt (1.10, `site_tasks` per la WBS), Allegati (ADR 0042) e dal modulo `ia/`. Il
pacchetto `materiali/` sta nel livello «dominio» e legge `site_tasks` con query proprie, senza dipendenze Java verso
`gantt` (ADR 0023). Dati economici (costi unitari): 🔐 `/security-review`. Invio di foto al provider IA: va nella
pagina privacy e in `docs/privacy-gdpr.md`.

## Fatto quando
1.14a: migrazione V18 con RLS, backend con test (isolamento tra aziende, `DELETE` ripetuto, conferma che scrive i
movimenti, modifica che li sostituisce e non li somma, priorità della WBS, ambito «assegnati», permessi), pagine
con Dexie e outbox, foto offline, schermate su PC e telefono in tema chiaro e scuro, documentazione.
1.14b: immagini e PDF nel modulo `ia/`, lettura in coda sul server, test con provider finto, registro dei costi.

## 1.14c Materiale usato e giacenza (fatto)

- Pagina «Materiale usato» (`/materiali/usato`, permesso `materiali-usato:view/edit`): cantiere, materiale
  (ricerca), quantità, giorno, voce WBS facoltativa (attività del Gantt del cantiere), nota. Ogni registrazione è
  un movimento `out` in `material_movements` (API `/api/material-movements`, offline con outbox).
- Chi registra corregge e cancella solo i propri scarichi; chi ha `materiali-ddt:edit` corregge quelli dei
  cantieri del suo ambito. I movimenti di carico (`in`) restano dei DDT: dall'API dello scarico → 409.
- Giacenza = caricato − usato, per materiale (colonna «Giacenza» dell'elenco e nell'esportazione CSV). Può andare
  sotto zero: segnala un DDT non ancora caricato, non è un errore. Nessun magazzino centrale (non c'è nella Beta).
