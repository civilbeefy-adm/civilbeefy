# Civil Beefy

**Civil Beefy** è un'applicazione aziendale per le imprese di costruzione: cantieri, maestranze e ore, rapportini, materiali,
attrezzature, contabilità e Gantt. Un'unica base di codice per **web** (PWA), **desktop** (Tauri, Windows) e **Android** (Tauri, APK),
con funzionamento **offline** e sincronizzazione verso un backend **Spring Boot** su **PostgreSQL**; accesso con **Keycloak** (OIDC);
un'unica installazione serve più aziende (multi-tenant, Row Level Security).

`civil-beefy` è il nome tecnico (repository, realm e client Keycloak, immagini), `civil_beefy` quello del database e `it.civilbeefy`
quello dei pacchetti Java: non vanno cambiati, perché li usano configurazioni e token.

## Da dove cominciare

| Voglio… | Vado a… |
|---------|---------|
| capire cosa c'è nella documentazione e come si lavora | [docs/README.md](docs/README.md) |
| far partire il progetto sul mio PC | [docs/avvio-locale.md](docs/avvio-locale.md) |
| sapere cosa si sta facendo e cosa resta | [docs/roadmap.md](docs/roadmap.md) (piano) e la lavagna dei task (`.github/scripts/task.sh stato`) |
| capire come è fatto il sistema | [docs/architettura.md](docs/architettura.md) e [docs/mappa-moduli.md](docs/mappa-moduli.md) |
| installare in produzione | [docs/deploy-cloud.md](docs/deploy-cloud.md) (installazione passo passo e gestione) |
| lavorare con Claude Code | [CLAUDE.md](CLAUDE.md) |

## Come si lavora con Claude Code

Una sessione = una voce della roadmap. Gli agenti si chiedono a parole («analizza la voce 1.5», «allinea la documentazione», «fai la revisione»);
quelli tratteggiati sono facoltativi: si usano dove isolano rumore o danno un parere indipendente.

```mermaid
flowchart TD
    A["Apri una sessione nuova<br/>l'hook mostra branch, PR e lavagna"] --> B["/coordina<br/>task.sh prendi: un task libero, uno alla volta"]
    B --> C{"Voce nuova<br/>senza scheda confermata?"}
    C -- sì --> D(["analista-progettista<br/>scheda modulo e domande aperte"])
    D --> E["Alex o l'utente conferma la scheda"]
    E --> F(["analista-progettista<br/>piano con i contratti per area"])
    C -- no --> G
    F --> G["Sviluppo nella sessione principale<br/>regole per area in .claude/rules"]
    G --> H["Test mirati<br/>+ controlla-regole.sh"]
    H --> I(["doc-allineatore<br/>aggiorna docs/ secondo la diff<br/>+ controlla-doc.sh"])
    I --> J(["revisore<br/>sola lettura; modalità sicurezza per le voci 🔐"])
    J --> K["Commit, push e pull request<br/>solo su richiesta; task.sh revisione"]
    K --> L{"CI verde?"}
    L -- no --> M(["ricercatore-ci<br/>causa in poche righe"])
    M --> G
    L -- sì --> N["Merge su richiesta dell'utente<br/>task.sh chiudi"]
    classDef agente stroke-dasharray: 4 3;
    class D,F,I,J,M agente;
```

| Passo | Strumento | Dove è descritto |
|-------|-----------|------------------|
| task e coordinamento tra le sessioni | lavagna (issue GitHub), `task.sh` | [ADR 0051](docs/decisioni/0051-lavagna-dei-task.md) |
| regole per area | `.claude/rules/` | [ADR 0052](docs/decisioni/0052-regole-per-area-e-controlli-meccanici.md) |
| controlli a costo zero | `controlla-regole.sh`, `controlla-doc.sh`, `indice-adr.sh` | `.github/scripts/` |
| agenti | `analista-progettista`, `doc-allineatore`, `revisore`, `ricercatore-ci` | [ADR 0053](docs/decisioni/0053-agenti-di-progetto.md) |

## Struttura del repository

```
civil-beefy/
├── apps/
│   ├── api/       # Spring Boot (Java 21, Maven): monolite modulare, un pacchetto per modulo
│   ├── web/       # Angular + Angular Material, PWA, Dexie (offline), oidc-client-ts
│   └── desktop/   # Tauri 2: app Windows e Android che incapsulano la build web
├── infra/
│   ├── docker/    # compose per lo sviluppo locale, Dockerfile web, nginx
│   ├── keycloak/  # realm «civil-beefy» e «piattaforma» come codice, utenti demo
│   └── deploy/    # produzione: compose, Caddy, prepare-server.sh
├── docs/          # documentazione (indice in docs/README.md)
├── .github/       # CI, deploy e script (lavagna dei task, controlli delle regole)
├── .claude/       # regole per area, agenti, skill e hook per Claude Code
└── CLAUDE.md      # regole per le sessioni di Claude Code
```

## Comandi essenziali

```bash
cd apps/api && ./mvnw -B verify                    # build e test dell'API (i test di integrazione richiedono Docker o Podman)
cd apps/web && npm ci && npm test -- --watch=false # test del web
cd apps/web && npm run build                       # build di produzione
```

Prerequisiti (Java 21, Node 22, Podman o Docker), avvio dei servizi e problemi frequenti: [docs/avvio-locale.md](docs/avvio-locale.md).
Build di tutte le piattaforme, configurazione dell'immagine web e CI: [docs/sviluppo.md](docs/sviluppo.md).
