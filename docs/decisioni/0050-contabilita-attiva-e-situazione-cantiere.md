# ADR 0050 — Contabilità attiva e situazione cantiere «a tutto il…» con fotografia dei numeri

- **Stato**: accettata l'11/12/2026, voce costruita (voci 1.17c e 1.17d della roadmap, scheda confermata da Alex l'11/12/2026, da rivedere con Jorge)
- **Data**: 2026-12-11

## Contesto
La [scheda Contabilità](../moduli/contabilita.md) chiede di registrare cosa l'impresa ha contabilizzato, fatturato e
incassato dal committente (SAL, fatture, liste in economia, riserve e accordi bonari) e di fare a fine trimestre la
situazione del cantiere «a tutto il…»: ricavi A1–A5, costi P1–P4, spese generali e risultato, in due colonne
(contabile e rettificata con le rettifiche p1e1 e p1e2), con un lucchetto che fissa i numeri (regola 8 di Jorge.md).
Il calcolo dei costi esiste già (ADR 0049) e non va duplicato.

## Decisione
1. **Un'unica tabella per i documenti attivi** (`active_documents`, migrazione V26) con `kind` = `sal`, `invoice`,
   `economy_list`, `reserve`, `settlement`. I vincoli stanno nel database (lista ⇒ SAL collegato, incasso solo per
   SAL, fattura e accordo, `collected` coerente con `collected_on`) e nel servizio (lista e SAL dello stesso cantiere,
   una riserva chiusa da un solo accordo — 409 —, tipo e cantiere immutabili — 422 —, SAL con liste non cancellabile,
   riserva chiusa non cancellabile). L'importo chiuso dell'accordo (`settled_amount`) lo calcola il server dalle
   riserve.
2. **Chi fa cosa**: il Capocantiere (modello v6) prepara SAL e liste in economia dei suoi cantieri
   (`contabilita-attiva:view/edit`), non vede fatture, riserve e accordi (404) e non segna incassi (403). Segnare o
   togliere un incasso richiede `accounting:approve`. La «Situazione cantiere» è una voce nuova dell'area Direzione
   (`contabilita-situazione`, Proprietà v4, Manager v6, Amministrativo v6).
3. **Numeri automatici calcolati, non salvati**: `GET /api/accounting/statement-figures?siteId=&asOf=&years=` dà A1
   (SAL fino alla data più le loro liste in economia fino alla data, ciascuna una volta), A4 (accordi bonari fino alla
   data), le riserve aperte solo come informazione, P1 per categoria dal calcolo dei costi industriali (stesse regole
   contro il doppio conteggio) e P1 fino al 31/12 degli anni di confine dei periodi di spese generali.
4. **Situazione con lucchetto e fotografia** (`site_statements` + righe a mano `site_statement_rows`): come i SAL
   passivi, conferma e sblocco viaggiano nello stesso `PUT` idempotente (outbox) e richiedono `accounting:approve`;
   alla conferma il server salva in `snapshot` (JSONB) i numeri automatici di quel momento, così una situazione
   confermata mostra sempre gli stessi numeri anche se dopo arrivano SAL o costi con date passate. Confermata, ogni
   modifica risponde 409 e la cancellazione pure; lo sblocco toglie la fotografia. Registro `log` come i SAL.
5. **Il calcolo del risultato è nel client** (`situazione.model.ts`, funzione pura con test): quota impresa,
   avanzamento, rettifiche e2 = Σp1e2 × avanzamento ed e1 = Σp1e1 × (avanzamento − 1), spese generali con periodi,
   utile e margine. Il server conserva i dati e la fotografia; Excel e PDF usano lo stesso calcolo della pagina.
6. **Excel vero** (domanda C12) con `write-excel-file` (MIT, dipendenze `fflate` e `archiver-node` MIT): esportazione
   delle riserve e della sintesi della situazione, caricata solo quando serve. Il PDF è la stampa del browser.
7. **Allegati** con `entityType` `active_documents` (per documento) e `site_statement_items` (per riga a mano o per
   voce automatica della situazione, tramite gli id in `item_ids`), con i permessi del rispettivo modulo e l'ambito
   dell'utente.

## Conseguenze
- La Dashboard (1.8d) potrà prendere il fatturato da A1 invece che a mano (domanda C11) in una voce successiva.
- Sezione gara e confronto gara/reale, fatturazione elettronica e lettura IA (1.17e) restano fuori.
- Il budget degli stili della pagina ha richiesto di separare lo storico in `storico-situazioni.component.ts`.
