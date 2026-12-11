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
| installare in produzione | [docs/deploy-cloud.md](docs/deploy-cloud.md) (guida passo passo) e [docs/deploy-cloud.md](docs/deploy-cloud.md) (riferimento) |
| lavorare con Claude Code | [CLAUDE.md](CLAUDE.md) |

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
