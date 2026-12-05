# Modulo Dashboard

> Stato: confermato; passo **1.8a** implementato ([ADR 0040](../decisioni/0040-dashboard-a-blocchi-per-permessi.md)). Voce **1.8** di [roadmap.md](../roadmap.md).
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
- Blocchi di oggi (con dati veri): «Da fare» (comunicazioni da confermare, notifiche non lette), «Accessi rapidi»
  filtrati per permesso, «Utenti e piano», «Stato sincronizzazione».
- Blocchi segnaposto: costi e margine, semaforo cantieri, scadenze, rapportino di oggi, ore squadra, segnalazioni.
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
- **1.8b** Personalizzazione sul server (V9, RLS, offline, test di isolamento tra tenant e `DELETE` ripetuto). **Backend fatto** (pacchetto `preferenzedashboard/`, `GET /api/dashboard/preferences`, `PUT`/`DELETE …/{id}`; `204` se non ci sono preferenze; id di un altro utente → `404` al `PUT`); **resta il frontend** (Dexie, outbox, modalità «Personalizza»).
- **1.8c** Barra «Chiedi» con l'assistente (🔐).
- **1.8d…** Un blocco vero per ogni modulo di dominio, nella PR del modulo.

## Fatto quando
Per 1.8a: pagina e blocchi con test, segnaposto verificati, menu e permessi aggiornati, README e
`docs/architettura.md`; per 1.8b: migrazione con RLS, backend con test (isolamento tra tenant, `DELETE` ripetuto),
Dexie, `DatiLocaliService.clear()`, pagina `/privacy` se serve un nuovo archivio nel browser.
