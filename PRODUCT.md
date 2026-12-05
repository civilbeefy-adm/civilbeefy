# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
Aziende di costruzioni (clienti, multi-tenant). Quattro profili, confermati dal committente:
- ufficio tecnico e amministrativo: cantieri, contratti, contabilità, fornitori, da PC, per molte ore al giorno;
- capocantiere e squadre: rapportini, ore, materiali e segnalazioni compilati in cantiere (app Android, anche offline);
- titolare e direzione: controllo di costi, ricavi e margini, consultazione rapida;
- amministratori di piattaforma: il team che gestisce aziende clienti e licenze dalla console (`/console`).

Priorità di dispositivo dichiarata: **PC (Windows e browser)**. Telefono Android secondario.

## Product Purpose
Applicazione aziendale per la gestione di un'impresa edile: tenant, utenti e ruoli, notifiche con presa visione, allegati, assistente AI, funzionamento offline con sincronizzazione. Il repository è la base senza entità di dominio; i moduli (cantieri, maestranze, attrezzature, rapportini, materiali, fornitori, contabilità, Gantt, archivio) si aggiungono secondo `docs/roadmap.md`.

## Positioning
Un'unica installazione serve più aziende (Row Level Security), con app web, desktop Windows e Android da una sola base di codice; il marchio del cliente (`branding` in config.json) si applica ovunque.

## Operating Context
Sessioni lunghe in ufficio su schermi larghi con tabelle e moduli; uso rapido in cantiere da telefono. Accesso con Keycloak (OIDC). Menu in tre varianti provvisorie (A fisarmonica laterale, B barra con tendine, C icone con pannello): la A è la preferita, conferma definitiva in attesa.

## Capabilities and Constraints
- Frontend Angular + Angular Material, PWA, Dexie offline; desktop e Android con Tauri.
- Interfaccia: solo componenti Angular Material; colori, forme e tipografia solo da `var(--mat-sys-…)`, mai colori fissi; l'accento giallo (`--mat-sys-tertiary`) solo come riempimento, mai come colore del testo; font e icone inclusi nell'app, nessun CDN esterno.
- Il marchio del cliente deve potersi applicare ovunque (tema da config).
- Italiano come lingua dell'interfaccia.
- Solo cookie e archiviazioni tecniche (nuovi archivi vanno in `/privacy`).

## Brand Commitments
Nome mostrato: «Civil Beefy». Marchio con esagono e accento giallo; blu come colore primario della barra laterale.

## Evidence on Hand
Nessuna testimonianza, cliente o metrica da citare: non inventarne.

## Product Principles
- Leggibilità e densità prima dell'effetto: è uno strumento di lavoro quotidiano.
- Coerenza tra le pagine: una pagina nuova riusa lo schema delle esistenti.
- Il tema del cliente prevale sui colori del prodotto.
- Un'interfaccia sola per browser, desktop e Android, adattata con CSS e configurazione.

## Accessibility & Inclusion
Navigazione da tastiera, focus visibile, nomi accessibili sui controlli a icona, contrasto adeguato (già oggetto della revisione PR #59).
