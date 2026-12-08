# Modulo Materiali e DDT

> Stato: **bozza** dell'8/12/2026, domande aperte per Alex in fondo (le proposte valgono se non risponde entro
> le 02:00 del 9/12). Voce **1.14** di [roadmap.md](../roadmap.md), divisa in tre parti: **1.14a** elenco materiali e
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

`materials` (elenco materiali, **unico per azienda**, vedi domanda 1): `name`, `unit` (pz, kg, t, m, m², m³, l,
sacchi, bancali, altro), `category`, `unit_cost` (NUMERIC, facoltativo: vuoto = «costo da completare»),
`supplier_name`, `min_stock` (scorta minima, facoltativa), `notes`, `active`. Unicità del nome tra i non cancellati
(indice parziale, senza distinzione di maiuscole).

`delivery_notes` (DDT): `site_id`, `supplier_name`, `number`, `note_date`, `wbs_task_id` (voce WBS del DDT intero,
facoltativa), `status` (`to_review` da controllare, `confirmed` confermato), `ai_status` (`none`, `pending`,
`done`, `failed`), `uploaded_by`, `confirmed_by`, `confirmed_at`, `modified_by`, `modified_at`, `notes`.
Le foto (o il PDF) sono **allegati** già esistenti (modulo `allegati/`, controllo di riga dell'ADR 0042) legati
al DDT, fino a 5 per DDT (DDT di più pagine). Stesso fornitore + numero già presente: **avviso**, non blocco.

`delivery_note_lines` (righe): `delivery_note_id`, `position`, `description` (come scritta sul DDT), `quantity`,
`unit`, `material_id` (abbinamento all'elenco, vuoto = materiale nuovo), `uncertain` (la IA non è sicura: riga in
giallo), `wbs_task_id`, `split_group` e `original_quantity` per **Duplica** (la quantità che «il DDT dice»).

`material_movements` (movimenti): `site_id`, `material_id`, `kind` (`in` carico, `out` scarico dalla 1.14c),
`quantity`, `wbs_task_id`, `delivery_note_id` (vuoto per i movimenti a mano), `movement_date`, `note`.
Li scrive **solo il server** alla conferma del DDT: modificare un DDT confermato li **cancella e ricrea**, non li
somma (regola di Alex, Jorge.md §8 punto 7).

**Voce WBS** = un'attività o un raggruppamento del [Gantt](gantt.md) del cantiere (`site_tasks`, la stessa che la
pagina «WBS» mostra con il codice 1, 1.1, 1.2…). Ordine di scelta, come nella Beta: WBS della riga → WBS del DDT →
ultima WBS usata per quel materiale nello stesso cantiere (sostituisce la «WBS della scheda materiale», perché
l'elenco è unico per azienda e le WBS sono di ogni cantiere, vedi domanda 1).

**Costo** di una riga = quantità × costo unitario della scheda materiale (i prezzi non si leggono dal DDT, vedi
domanda 6). I costi si vedono solo con i ruoli che vedono i costi, come per il personale.

## Ruoli e permessi
Nessuna voce di menu nuova: esistono già in `VociMenu` (`materiali-elenco`, `materiali-ddt`,
`materiali-carica-ddt`, `materiali-usato`).
- **Carica DDT** (`materiali-carica-ddt`, area Lavoro): Operaio e Caposquadra fotografano, scelgono il cantiere e
  inviano; vedono i DDT che hanno caricato (**Apri** in sola lettura).
- **DDT** (`materiali-ddt`, area Coordinamento): Capocantiere, Responsabile, Manager e Proprietà controllano,
  confermano, aprono e modificano; «Tocca di nuovo per scartare» cancella un DDT (e i suoi movimenti).
  L'Amministrativo, che oggi ha solo l'area Direzione, li vede in sola lettura (domanda 4).
- **Elenco materiali** (`materiali-elenco`): consultazione per chi ha i DDT, modifica per Capocantiere, Manager,
  Proprietà; costi solo per chi vede i costi.
- API: `PUT/DELETE /api/materials/{id}`, `PUT/DELETE /api/delivery-notes/{id}` (DDT con le sue righe in un'unica
  scrittura idempotente dalla outbox; `status: confirmed` conferma e scrive i movimenti), `POST
  /api/delivery-notes/{id}/read` (1.14b, avvia la lettura con IA), `GET` con filtri per cantiere, stato, fornitore,
  periodo. Ambito come per i cantieri (`AmbitiDati`): ognuno vede solo i DDT dei cantieri dove lavora.

## Schermate
- **Carica DDT** (telefono prima di tutto): pulsante grande «Fotografa il DDT» (fotocamera del telefono, si possono
  aggiungere altre pagine), cantiere già scelto se la persona lavora in un solo cantiere, nota facoltativa, «Invia».
  Sotto, «I DDT che ho caricato» con stato (in attesa di rete / da controllare / confermato).
- **DDT** (PC e telefono): elenco con filtri (cantiere, stato, fornitore, periodo) e ordinamento, «Da controllare»
  in evidenza; «DDT senza foto» per inserirlo a mano. Scheda del DDT:
  - foto a sinistra (su telefono in alto) con «Ingrandisci»; a destra fornitore, numero, data, WBS del DDT;
  - righe: descrizione, quantità (si possono scrivere operazioni, es. `12*3+4`), unità, materiale abbinato
    (o «nuovo materiale»), WBS; righe incerte in giallo con testo «da verificare»; «+ Aggiungi riga», «Togli riga»;
  - **Duplica**: crea una riga uguale e propone la differenza ancora da assegnare (100 → 60 + 40 → 60 + 25 + 15).
    Riquadro «Quantità totale sul DDT» con etichetta: verde *Tutto assegnato*, gialla *Mancano X*, rossa *Hai
    assegnato X in più* (sempre con testo, non solo colore);
  - «Controlla e conferma» (stato → confermato, scrive i movimenti), «Salva le modifiche» su un DDT già confermato
    (sostituisce i movimenti), con «confermato da… il…» e «modificato da… il…» in vista.
- **Elenco materiali**: tabella con ricerca e filtri (categoria, fornitore, «costo da completare»), quantità
  caricata per cantiere, scheda con «Modifica dati», «Nuovo a mano», «Esporta in Excel».
- Stati vuoti e di caricamento con testo, tema chiaro e scuro, marchio del cliente (regole di CLAUDE.md).

## Offline
Tabelle Dexie `materials`, `delivery_notes`, `delivery_note_lines` in una **nuova** `version()` e in
`DatiLocaliService.clear()`. La foto resta sul dispositivo e parte con la coda degli allegati quando torna la rete;
il DDT si crea subito sul telefono con un codice generato lì (niente doppioni se l'invio si ripete). La lettura con
IA parte **sul server** appena la foto è arrivata: il capocantiere trova il DDT già letto. Il capocantiere può
controllare e confermare anche offline: la conferma si accoda e i movimenti li scrive il server quando arriva.
Conflitti: DDT e righe si salvano insieme; sullo stesso DDT vince l'ultima modifica, con avviso a chi perde.

## Lettura con IA (1.14b)
Il modulo `ia/` oggi gestisce solo testo: si aggiunge la possibilità di mandare immagini e PDF al provider (Gemini,
già presente; il provider resta sostituibile, così si può provare anche Claude, vedi domanda 7). Si inviano solo la
foto del DDT e i nomi dei materiali dell'elenco (per l'abbinamento), nessun dato di persone. Risposta JSON con
fornitore, numero, data e righe (descrizione, quantità, unità, materiale abbinato, `certo`). Ogni lettura registra
azienda, utente, modello, token e costo, e conta nella quota IA dell'azienda. Se l'IA non è configurata o non
risponde, il DDT resta «da controllare» e si compila a mano: nessun blocco.

## Domande aperte per Alex (con la proposta che vale se non risponde)
1. **Elenco materiali unico per azienda o per cantiere?** → **Proposta: unico per azienda** (lo stesso cemento si usa
   in tutti i cantieri), con le quantità caricate mostrate per cantiere. Al posto della «WBS della scheda materiale»
   si propone l'ultima WBS usata per quel materiale nello stesso cantiere.
2. **Cosa fa l'operaio quando carica il DDT?** → **Proposta: solo foto, cantiere e invio** (al massimo una nota). Le
   righe lette dall'IA le controlla il capocantiere. Meno lavoro sul telefono per chi sta scaricando il camion.
3. **Il capocantiere che carica lui stesso un DDT** → **Proposta: carica e conferma in un passo solo** (nessuno deve
   riconfermarlo).
4. **Amministrativo** → **Proposta: vede DDT ed elenco materiali in sola lettura** (gli servono per controllare le
   fatture), senza confermare né modificare.
5. **Materiale letto dal DDT che non è nell'elenco** → **Proposta: alla conferma si crea da solo** nell'elenco
   materiali, con il costo vuoto e il segno «costo da completare» per l'ufficio.
6. **Prezzi sul DDT** → **Proposta: non si leggono**; il costo viene dalla scheda materiale (come nella Beta). Le
   fatture con i prezzi arriveranno con Fornitori e Contabilità.
7. **Fornitore IA per leggere i DDT** → **Proposta: si parte con Gemini** (è già nel progetto di Jorge), scritto in
   modo che si possa provare anche Claude sugli stessi DDT veri e poi scegliere. Serve che la chiave IA sia attiva
   sul server: se non lo è, nelle prove il DDT si compila a mano finché Jorge non la imposta.
8. **WBS obbligatoria per confermare?** → **Proposta: no**, facoltativa, ma con l'avviso «N righe senza voce WBS»
   prima della conferma (molti cantieri non avranno ancora il Gantt pronto per le prove).
9. **DDT in PDF** (quelli che arrivano per email) → **Proposta: sì**, si possono caricare anche PDF, non solo foto.

## Fuori scopo (per ora)
Materiale usato (scarico) e giacenza (1.14c, dopo le prove), magazzino centrale (rimandato anche nella Beta), prezzi
dal DDT, abbinamento alle fatture e ai SAL di «fornitura e posa» (arriva con Contabilità, Jorge.md §15.3 punto 2),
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
