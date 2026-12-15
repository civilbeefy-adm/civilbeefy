# Modulo Dashboard

> Stato: confermato; passi **1.8a**, **1.8b** e **1.8d** implementati ([ADR 0040](../decisioni/0040-dashboard-a-blocchi-per-permessi.md), [ADR 0048](../decisioni/0048-numeri-della-dashboard.md)). Voce **1.8** di [roadmap.md](../roadmap.md).
> Da non confondere con [Dashboard clienti](dashboard-clienti.md), che è della console di piattaforma.

**Scopo.** La pagina che si vede all'accesso: mostra a ciascun utente, in base ai suoi permessi, ciò che gli serve
oggi (cosa fare, cosa è in scadenza, come vanno i cantieri e i conti) con collegamenti alle pagine di lavoro, e
può essere personalizzata. Sostituisce la voce «Home» del menu e la pagina iniziale attuale.

## Decisioni (confermate dal committente)
1. Una sola pagina, **Dashboard**, al posto di «Home / Operativa di oggi»; «Numeri» e «Costi operativi» diventano blocchi.
2. Composizione per **permessi**, non per nome del ruolo (come nel resto dell'app). Profili di riferimento:
   direzione (ricavi, costi, margine, semaforo cantieri, scadenze), ufficio tecnico/amministrativo («Da fare», scadenze,
   cantieri attivi), capocantiere (rapportino di oggi, ore della squadra, segnalazioni; pensata per il telefono),
   amministratore azienda (utenti e piano, inviti, comunicazioni da confermare).
3. I blocchi di moduli non ancora esistenti compaiono come **segnaposto** con la nota «Da valorizzare dopo
   l'implementazione di <modulo>».
4. L'utente può **personalizzarla**; la personalizzazione sta **sul server, per utente**, così è la stessa su PC,
   telefono e app Android.
5. Parti innovative della prima versione: barra **«Chiedi o cerca»** (ricerca rapida + assistente AI) e
   **indicatori animati** con **semaforo dei cantieri**. Fuori dalla prima versione: briefing del giorno.

## Entità e campi
Registro dei blocchi (in codice, non in database): `id`, titolo, permesso richiesto, funzionalità di piano
(opzionale), dimensione predefinita, componente, stato (`attivo` | `segnaposto` con il modulo atteso).

Tabella `dashboard_preferences` (passo 1.8b, migrazione V9, già presente nel backend; UUID v7 dal client, `add_sync_columns`,
RLS per tenant, indice parziale `WHERE deleted_at IS NULL`):
- `id`, `tenant_id`, `user_id` (`sub` del JWT), `layout` JSONB: versione e, per ogni blocco, `id`, `visibile`,
  `ordine`, `dimensione`; unicità parziale `(tenant_id, user_id)`.

## Ruoli e permessi
Nessun permesso nuovo per vedere la pagina (resta `home-oggi:view`, nome invariato: è il contratto con i client
installati). Ogni blocco dichiara il permesso del proprio modulo; la barra «Chiedi» richiede `assistant:use` e la
funzionalità di piano `aiAssistant`, altrimenti resta la sola ricerca. Le preferenze sono leggibili e scrivibili
solo dal proprietario. I blocchi richiedono i permessi `<voce>:view` già definiti per il menu.

## Schermate
- **Dashboard** (`/`): barra «Chiedi o cerca» (Ctrl+K), saluto con data, griglia di blocchi responsive.
- Blocchi con dati veri (1.8a): «Operativa di oggi» (prima «Da fare»), «Accessi rapidi»
  filtrati per permesso, «Utenti e piano» (`users:manage`), «Sincronizzazione».
- Blocchi dei moduli (1.8d): vedi «Numeri veri» sotto. I segnaposto restano per i moduli futuri.
- Indicatori: numeri che si aggiornano in modo fluido (rispetta `prefers-reduced-motion`); semaforo verde/giallo/rosso
  con etichetta di testo, non solo colore.
- Passo 1.8b: modalità «Personalizza» (trascina, nascondi, ridimensiona con `@angular/cdk`) e «Ripristina».

## Offline
La dashboard mostra l'ultima copia dei dati disponibili (come le altre pagine). Le preferenze si scrivono solo con
`SincronizzazioneService.enqueue()` e hanno la tabella Dexie con una **nuova** `version()`, inclusa in
`DatiLocaliService.clear()` (privacy, ADR 0008). Conflitti: vince l'ultima modifica dell'utente (è un suo dato).

## Fuori scopo (per ora)
Briefing del giorno; grafici con dati inseriti a mano o d'esempio; condivisione di una disposizione tra utenti;
preset modificabili dall'amministratore azienda.

## Note e dipendenze
- Dipende da: menu (1.7), assistente AI (`ia/`), notifiche; i blocchi di dominio dipendono dai moduli cantieri,
  rapportini, contabilità, che non esistono ancora.
- AI: dati personali verso il provider solo se il tenant ha il contratto di elaborazione e la configurazione lo
  consente; le operazioni di scrittura chiedono conferma (regole di CLAUDE.md). La barra «Chiedi» è nuova superficie
  verso l'AI: `/security-review` sul passo 1.8c.
- Interfaccia: titoli in Archivo ([ADR 0038](../decisioni/0038-titoli-archivo-e-motivi-del-marchio.md)), colori solo
  da `--mat-sys-*`; per i blocchi, CSS proprio e `@angular/cdk` come per il menu D ([ADR 0039](../decisioni/0039-menu-d-chiaro-con-ricerca-rapida.md)).

## Passi (una PR ciascuno)
- **1.8a** Struttura: voce «Dashboard» al posto di «Home», registro dei blocchi per permesso, blocchi con dati veri
  e segnaposto, indicatori animati e semaforo (componenti pronti, in stato segnaposto), barra di ricerca.
- **1.8b** Personalizzazione sul server (V9, RLS, offline, test di isolamento tra tenant e `DELETE` ripetuto). Backend nel pacchetto `preferenzedashboard/` (`GET /api/dashboard/preferences`, `PUT`/`DELETE …/{id}`); frontend ✅: «Personalizza» con trascinamento e frecce (alternativa da tastiera), «Stretto / Medio / Largo», «Mostrato / Nascosto», «Ripristina» con «Annulla»; tabella Dexie `dashboard_preferences`, scritture solo dalla outbox.
- **1.8c** Barra «Chiedi» con l'assistente (🔐).
- **1.8d** Numeri veri dai moduli fatti (sezione «Numeri veri» sotto) ✅. Poi, nella PR del modulo: fatturato e incassi dalla Contabilità attiva (1.17c), costi industriali nel semaforo e nei costi operativi (1.17a), gasolio e ore dei mezzi (1.16c-d).
- **1.8e** Numeri dalla Contabilità e dai mezzi (sezione «Numeri dalla Contabilità» sotto): SAL, fatturato, incassato e scaduto nel blocco Numeri; costi industriali più spese generali nel semaforo; Costi operativi con le stesse regole dei costi industriali.

## Fatto quando
Per 1.8a: pagina e blocchi con test, segnaposto verificati, menu e permessi aggiornati, README e
`docs/architettura.md`; per 1.8b: migrazione con RLS, backend con test (isolamento tra tenant, `DELETE` ripetuto),
Dexie, `DatiLocaliService.clear()`, pagina `/privacy` se serve un nuovo archivio nel browser.

## Numeri veri (voce 1.8d)

> Confermata da Alex l'11/12/2026 (risposte proposte D1–D8 accettate). Fonte: Beta (modulo `home`: «Operativa di oggi»,
> «Numeri», «Costi operativi»), Jorge.md §5.1 e §15.2.

### Blocchi
| Blocco | Chi lo vede (permesso) | Cosa mostra | Da dove |
|---|---|---|---|
| **Operativa di oggi** (al posto di «Da fare») | tutti, ogni riga solo con il permesso della sua pagina | conteggi con link: ore inviate da confermare (ultimi 7 giorni), DDT da controllare, segnalazioni aperte, compiti aperti di oggi o in ritardo, rapportini dei giorni scorsi non chiusi, comunicazioni da confermare, notifiche non lette; per chi lavora: i suoi compiti e «le ore di oggi non sono ancora inviate» (giorni feriali) | ore, DDT, segnalazioni, compiti, rapportini, notifiche |
| **Rapportino di oggi** | `rapportini-giorno:view` | per ogni cantiere in corso: presenti, ore, stato (da scrivere, aperto, chiuso), «Apri» | rapportini, ore |
| **Ore e presenze** | `maestranze-personale:view` | presenti e ore di oggi, ore delle ultime 8 settimane | ore |
| **Semaforo cantieri** | `cantieri-elenco:view` e `home-oggi:view` | ogni cantiere con livello (parola e icona), avanzamento, ritardo; scostamento dei costi solo con `home-costi:view` | cantieri; costo a mano della scheda finché non c'è 1.17a |
| **Scadenze dei mezzi** | `attrezzature-inventario:view` (il blocco web; l'endpoint accetta anche `attrezzature-parco:view` o `attrezzature-noleggi:view`) | revisioni, assicurazioni, manutenzioni e fine noleggio entro 30 giorni, scadute in evidenza; contratti e documenti «in arrivo con l'Archivio» | attrezzature |
| **Segnalazioni aperte** | `attrezzature-segnalazioni:edit` | quante aperte e quanti guasti, le ultime cinque | attrezzature |
| **Numeri** | `home-numeri:view` | importo lavori, fatturato ad oggi, portafoglio, avanzamento pesato sugli importi, personale impegnato oggi e per settimana, tabella per cantiere | cantieri; fatturato a mano finché non c'è 1.17c |
| **Costi operativi** | `home-costi:view` | anno in corso o mese scelto: personale, subappalto e cottimo (da ore), materiali dai DDT, noleggi e acquisti; mezzi di proprietà e costi vari «in arrivo»; ultimi 12 mesi; cantieri che costano di più | ore × costo orario, carichi dei DDT, noleggi maturati, acquisti |

Composizione per ruolo (D5), con i modelli standard: Proprietà e Manager vedono tutti i blocchi; capocantiere
Operativa, Rapportino, Ore e presenze, Segnalazioni e Scadenze; operaio e caposquadra solo l'Operativa (i loro compiti
e le ore da inviare). L'Amministrativo (area direzione, più inventario in lettura) vede Numeri, Costi operativi e Scadenze ma non il semaforo, perché non ha `cantieri-elenco:view`. Il semaforo chiede anche `home-oggi:view` (area direzione) perché `cantieri-elenco:view` lo hanno
in consultazione anche operai e caposquadra. Il capocantiere ha anche `users:manage`: vede «Utenti e piano» e gestisce gli utenti, ma solo con ruoli fatti di permessi che ha già (non può dare Manager, Amministrativo né il ruolo di sistema).

### Backend
Pacchetto `cruscotto/` (orchestrazione, [ADR 0048](../decisioni/0048-numeri-della-dashboard.md)): un endpoint di sola
lettura per blocco (`GET /api/dashboard/today`, `/daily-reports-today`, `/attendance`, `/deadlines`,
`/equipment-reports`, `/sites-status`, `/numbers`, `/operating-costs?from=&to=`), con il permesso del blocco e
l'ambito dei cantieri (D4: Proprietà tutta l'azienda; Manager e capocantiere i propri cantieri **se il loro ruolo ha
ambito «assegnati»**: i modelli standard partono da «tutti»). Nessuna tabella nuova. Periodo dei costi (D3): anno in
corso o un mese, al massimo un anno; andamento degli ultimi 12 mesi.

### Offline
Ogni blocco tiene l'ultima risposta (Dexie `dashboard_views`, `version(12)`, svuotata all'uscita) e senza rete mostra
«Senza rete: dati delle …».

### Fuori scopo
Barra «Chiedi» con l'assistente IA (1.8c), procedura guidata di primo accesso della Beta, avvisi cisterne gasolio,
piano pagamenti e piano finanziario (dopo 1.17b-c).

## Numeri dalla Contabilità (voce 1.8e)

> Decisioni di Alex del 15/12/2026. Prende il posto dei valori a mano della scheda cantiere ora che esistono la
> Contabilità (1.17a-d) e le ore e il gasolio dei mezzi (1.16c-d). Nessuna tabella nuova: solo letture, nel pacchetto
> `cruscotto/`, con gli stessi permessi e lo stesso ambito dei cantieri della 1.8d.

**E1. Blocco «Numeri»: SAL e fatturato affiancati.** Per cantiere e in totale due colonne:
- **SAL**: somma dei SAL della contabilità attiva (`active_documents.kind = 'sal'`) più le liste in economia
  collegate (regola 9), al netto IVA. Il **portafoglio** si calcola sui SAL (importo lavori − SAL).
- **Fatturato**: somma delle fatture (`kind = 'invoice'`) al netto IVA.
- Se un cantiere non ha alcun documento in Contabilità, il fatturato resta il valore a mano della scheda
  (`invoiced_manual`) e la pagina lo dice («a mano»); `invoicedSource` diventa per cantiere.

**E2. Incassi nel blocco «Numeri».** Per cantiere e in totale: **incassato** (documenti segnati incassati) e
**scaduto non incassato** (documenti con scadenza passata e non incassati), con link alla Contabilità attiva del
cantiere. Stessa base del fatturato (netti).

**E3. Semaforo dei costi: costi industriali più spese generali.** Il costo di ogni cantiere è il totale dei costi
industriali (1.17a: manodopera, subappalto/SAL, materiali, attrezzature e noli con mezzi di proprietà e gasolio,
costi a mano) dall'inizio del cantiere a oggi, **più le spese generali %** del cantiere (`overhead_pct`); senza utile.
Si confronta, come oggi, con il costo di gara × avanzamento. Il costo a mano della scheda (`costs_manual`) si usa solo
se il cantiere non ha alcun dato di costo; `costSource` diventa per cantiere (`industrial` / `manual`).

**E4. Blocco «Costi operativi»: stesse regole dei costi industriali**, così Dashboard e Contabilità danno lo stesso
numero sullo stesso periodo: «Mezzi di proprietà» = ore × costo orario (1.16c) più gasolio (1.16d); «Costi vari» dai
costi a mano (`site_costs`); subappalto dai SAL confermati per le ditte che ne hanno uno, dalle ore per le altre;
materiali esclusi i DDT compresi in un SAL di fornitura e posa. Il calcolo si riusa da `contabilita/`
(`CostiIndustrialiService`) invece di duplicarlo.

Fatto quando: test di integrazione del cruscotto con documenti, costi e SAL di prova (stessi totali della
Contabilità, fallback a mano, ambito dei cantieri), test web dei blocchi, documentazione e roadmap aggiornate.
