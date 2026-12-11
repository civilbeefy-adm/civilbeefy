---
paths:
  - "infra/deploy/**"
  - "infra/docker/**"
  - ".github/workflows/**"
  - "docs/deploy-*.md"
---

# Infrastruttura, CI e deploy

_Regole caricate solo quando lavori su questi file; le regole generali sono in CLAUDE.md._

- La CI deve passare prima di proporre la merge. Nessuna installazione in produzione senza approvazione umana: `release-images.yml` (solo da `main`, amd64 e arm64) pubblica le immagini (non l'app: vedi sopra), poi il job `approvazione` apre un'issue e aspetta `/deploy` da chi ha accesso in scrittura (`.github/scripts/attendi-approvazione.sh`, al massimo 30 minuti) prima del job `deploy`; Deploy si può sempre avviare a mano (repository privato: i Required reviewers degli environment richiedono GitHub Enterprise). La variabile `AUTO_DEPLOY` (deploy automatico in attesa di approvazione) si attiva solo se l'environment `production` ha i Required reviewers. Produzione su un server Linux via SSH (VPS o macchina cloud; file in `infra/deploy/cloud`, guide `docs/deploy-cloud.md` e `docs/deploy-cloud.md`, ADR 0002 e 0009). Il server si prepara con il workflow Prepara server (`infra/deploy/cloud/prepare-server.sh`, idempotente).
- Ogni modifica che richiede nuove variabili di produzione aggiorna `infra/deploy/cloud/.env.example`, `infra/deploy/cloud/compose.yml` e `docs/deploy-cloud.md`. I segreti di produzione stanno solo nel `.env` della macchina e negli environment GitHub.
