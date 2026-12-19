# Modulo Dashboard

> Stato: confermato; passi **1.8a**, **1.8b** e **1.8d** implementati, più la coda «Da fare adesso» (voce **4.8**) ([ADR 0040](../decisioni/0040-dashboard-a-blocchi-per-permessi.md), [ADR 0048](../decisioni/0048-numeri-della-dashboard.md)). Voce **1.8** di [roadmap.md](../roadmap.md).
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
- **1.8d** Numeri veri dai moduli fatti (sezione «Numeri veri» sotto) ✅.
- **1.8e** Numeri e semaforo dalla Contabilità ✅ (scelte di Alex del 19/12/2026): nel blocco **Numeri** il fatturato
  è la somma delle **fatture emesse** della Contabilità attiva (`active_documents`, `kind = invoice`, senza IVA; i SAL
  non contano), con **Incassato** e **Da incassare** («di cui scaduto»: fatture non incassate con scadenza passata),
  totali e per cantiere; un cantiere senza fatture registrate usa il fatturato a mano della scheda (segnato «a
  mano», `invoicedSource: mixed`) e non ha incassi. Nel **semaforo** i costi sono i **costi industriali** della
  Contabilità (lo stesso totale della pagina Costi industriali, senza spese generali né utile); un cantiere senza
  costi registrati usa il costo a mano della scheda (`costSource` per cantiere e `mixed` per l'elenco).
- **1.8f** Costi operativi completi: mezzi di proprietà (ore × costo orario), gasolio, SAL dei subappaltatori e
  costi vari della Contabilità al posto di «in arrivo» ⬜.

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
| **Semaforo cantieri** | `cantieri-elenco:view` e `home-oggi:view` | ogni cantiere con livello (parola e icona), avanzamento, ritardo; scostamento dei costi solo con `home-costi:view` | costi industriali della Contabilità (1.8e); costo a mano della scheda per i cantieri senza costi registrati |
| **Scadenze dei mezzi** | `attrezzature-inventario:view` (il blocco web; l'endpoint accetta anche `attrezzature-parco:view` o `attrezzature-noleggi:view`) | revisioni, assicurazioni, manutenzioni e fine noleggio entro 30 giorni, scadute in evidenza; contratti e documenti «in arrivo con l'Archivio» | attrezzature |
| **Segnalazioni aperte** | `attrezzature-segnalazioni:edit` | quante aperte e quanti guasti, le ultime cinque | attrezzature |
| **Numeri** | `home-numeri:view` | importo lavori, fatturato ad oggi, portafoglio, avanzamento pesato sugli importi, personale impegnato oggi e per settimana, tabella per cantiere | fatture emesse della Contabilità attiva con incassato, da incassare e scaduto (1.8e); fatturato a mano per i cantieri senza fatture |
| **Costi operativi** | `home-costi:view` | anno in corso o mese scelto: personale, subappalto e cottimo (da ore), materiali dai DDT, noleggi e acquisti; mezzi di proprietà e costi vari «in arrivo»; ultimi 12 mesi; cantieri che costano di più | ore × costo orario, carichi dei DDT, noleggi maturati, acquisti |

Composizione per ruolo (D5), con i modelli standard: Proprietà e Manager vedono tutti i blocchi; capocantiere
Operativa, Rapportino, Ore e presenze, Segnalazioni e Scadenze; operaio e caposquadra solo l'Operativa (i loro compiti
e le ore da inviare). L'Amministrativo (area direzione, più inventario in lettura) vede Numeri, Costi operativi e Scadenze ma non il semaforo, perché non ha `cantieri-elenco:view`. Il semaforo chiede anche `home-numeri:view` (area direzione) perché `cantieri-elenco:view` lo hanno
in consultazione anche operai e caposquadra (`home-oggi:view` non basta: dalla 4.7c ce l'ha anche il caposquadra, per la barra in basso). Il capocantiere ha anche `users:manage`: vede «Utenti e piano» e gestisce gli utenti, ma solo con ruoli fatti di permessi che ha già (non può dare Manager, Amministrativo né il ruolo di sistema).

### Backend
Pacchetto `cruscotto/` (orchestrazione, [ADR 0048](../decisioni/0048-numeri-della-dashboard.md)): un endpoint di sola
lettura per blocco (`GET /api/dashboard/today`, `/daily-reports-today`, `/attendance`, `/deadlines`,
`/equipment-reports`, `/sites-status`, `/numbers`, `/operating-costs?from=&to=`), con il permesso del blocco e
l'ambito dei cantieri (D4: Proprietà tutta l'azienda; Manager e capocantiere i propri cantieri **se il loro ruolo ha
ambito «assegnati»**: nei modelli standard il capocantiere lo ha dalla voce 1.9i, il Manager no). Nessuna tabella nuova. Periodo dei costi (D3): anno in
corso o un mese, al massimo un anno; andamento degli ultimi 12 mesi.

### Offline
Ogni blocco tiene l'ultima risposta (Dexie `dashboard_views`, `version(12)`, svuotata all'uscita) e senza rete mostra
«Senza rete: dati delle …».

### Fuori scopo
Barra «Chiedi» con l'assistente IA (1.8c), procedura guidata di primo accesso della Beta, avvisi cisterne gasolio,
piano pagamenti e piano finanziario (dopo 1.17b-c).

## Coda «Da fare adesso» (voce 4.8)

In testa alla dashboard, sopra i blocchi e fuori dalla personalizzazione (in «Personalizza» si nasconde), la coda
delle cose che aspettano l'utente, dal prototipo `design-proposals/shell-dashboard-v1.html`. Componente
`features/dashboard/da-fare-adesso.component.ts`; la logica sta nella funzione pura `codaDaFare` (test nello spec).

| Elemento | Compare con | Numero da | Porta a |
|---|---|---|---|
| Scadenze dei mezzi (critico se ce n'è una superata, altrimenti attenzione) | `attrezzature-inventario:view` | `GET /api/dashboard/deadlines` (entro 30 giorni) | `/attrezzature/inventario?filtro=scadenze` |
| Giornate di ore da verificare (subappalto e cottimo) | `maestranze-subappalto:view` | `OreDaVerificareService` (`/api/work-hours/to-verify/count`) | `/maestranze/subappalto?filtro=daVerificare&giorno=…&cantiere=…`, sulla riga più vecchia |
| Righe di ore dei mezzi da confermare | `equipment-hours:approve` e `attrezzature-ore:view` | `DaGestireAttrezzatureService` | `/attrezzature/ore` (in testa il riquadro «in attesa di conferma») |
| Segnalazioni aperte sui mezzi, da prendere in carico | `attrezzature-segnalazioni:edit` | `DaGestireAttrezzatureService` | `/attrezzature/segnalazioni` (si apre su «Aperte») |
| Rapportini da chiudere dei giorni scorsi | `rapportini-giorno:view` | `GET /api/dashboard/today` (`reportsNotClosed`) | `/rapportini/archivio`, o il rapportino del giorno senza `rapportini-archivio:view` |

- Ogni numero arriva da un endpoint che controlla già permessi e ambito dei cantieri; il frontend nasconde solo gli
  elementi della cui pagina di arrivo l'utente non ha il permesso. Senza nessuno di questi permessi la sezione non c'è.
- Ordine per gravità (critico, attenzione, informazione); la gravità si legge anche nel testo («superata», «da
  verificare»), non solo nel colore dell'icona.
- Coda vuota: «Niente in sospeso», con «Apri il rapportino di oggi» per chi ha il rapportino. Durante il primo
  caricamento tre segnaposto; se una lettura fallisce «Alcuni numeri non sono arrivati dal server» con «Riprova»;
  senza rete i numeri dell'ultimo aggiornamento.
- «Operativa di oggi» non ripete più segnalazioni e rapportini da chiudere, che stanno nella coda.
- `CruscottoService` unisce le letture uguali in corso: coda e blocchi che chiedono lo stesso endpoint fanno una
  chiamata sola.
- Limite noto: l'archivio dei rapportini (voce 4.5, altra sessione) non ha ancora un filtro da indirizzo per i soli
  rapportini aperti; il link apre la settimana, dove gli aperti sono segnati «Da chiudere».
