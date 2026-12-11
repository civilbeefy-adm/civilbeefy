# Documentazione di Civil Beefy

Questa pagina dice cosa c'è in `docs/`, dove sono i task e come si lavora. Per il resto non serve leggere tutto: si apre il file della propria area.

## Cosa c'è

| Area | File | A cosa serve |
|------|------|--------------|
| **Prodotto** (cosa fa) | [roadmap.md](roadmap.md) | il piano: una riga per voce, con stato ⬜ da fare · 🟨 in corso · ✅ fatto |
| | [moduli/](moduli/) | una scheda per modulo: scopo, dati, permessi, schermate, offline. Si conferma **prima** del codice |
| | [riferimenti/prototipo-beta-inventario.md](riferimenti/prototipo-beta-inventario.md) | cosa fa il prototipo di Alex: fonte delle schede, non un requisito |
| **Tecnica** (come è fatto) | [architettura.md](architettura.md) | il quadro d'insieme e le scelte di fondo |
| | [mappa-moduli.md](mappa-moduli.md) | dove sta cosa nel codice, modulo per modulo |
| | [database.md](database.md) | utenti, ruoli e regole del database (le tabelle si leggono dalle migrazioni) |
| | [decisioni/](decisioni/README.md) | le decisioni (ADR), con indice e stato |
| | [sviluppo.md](sviluppo.md) | build e test, configurazione dell'immagine web, aspetto grafico, notifiche, workflow di CI |
| **Operare** (usarlo e installarlo) | [avvio-locale.md](avvio-locale.md) | far partire il progetto sul proprio PC |
| | [deploy-cloud.md](deploy-cloud.md) · [deploy-cloud.md](deploy-cloud.md) | installazione in produzione: guida passo passo su un VPS e riferimento completo |
| | [console-piattaforma.md](console-piattaforma.md) | la console di chi gestisce il servizio, compreso il primo accesso |
| | [gestione-utenti-e-aziende.md](gestione-utenti-e-aziende.md) | utenti, ruoli, aziende e licenze, per chi amministra |
| | [privacy-gdpr.md](privacy-gdpr.md) | cosa si salva, dove, e gli obblighi verso i clienti |

## Dove sono i task

- **Il piano**: [roadmap.md](roadmap.md). Una pull request = una voce = una sessione di lavoro.
- **Chi sta lavorando su cosa adesso**: la lavagna, cioè le issue GitHub con etichetta `task`. Si vede con `.github/scripts/task.sh stato`
  (l'hook lo stampa anche all'avvio di una sessione di Claude Code). Si gestisce con la skill `/coordina`, mai a mano ([ADR 0051](decisioni/0051-lavagna-dei-task.md)).

## Se cambio qualcosa, cosa aggiorno

| Cosa cambia | Cosa si aggiorna, nella stessa pull request |
|-------------|----------------------------------------------|
| completo o avanzo una voce | lo stato in [roadmap.md](roadmap.md) (le issue le chiudono i comandi di `task.sh` o il `Closes #n` della PR) |
| aggiungo righe alla roadmap | `.github/scripts/task.sh semina` crea le issue mancanti |
| cambia il comportamento di un modulo | la sua scheda in [moduli/](moduli/) |
| nasce un modulo o un pacchetto | [mappa-moduli.md](mappa-moduli.md) e la «Mappa del codice» di [CLAUDE.md](../CLAUDE.md) |
| faccio una scelta nuova | un ADR in [decisioni/](decisioni/README.md) (numero con `task.sh prendi <id> --adr`, poi `.github/scripts/indice-adr.sh`) |
| nuova tabella o migrazione | la scheda del modulo e una riga in `database.md` (`controlla-doc.sh` dà errore se manca) |
| nuova variabile di produzione | `infra/deploy/cloud/.env.example`, `compose.yml` e [deploy-cloud.md](deploy-cloud.md) |
| nuovo cookie o archivio nel browser | [privacy-gdpr.md](privacy-gdpr.md) e la pagina `/privacy` |

## Come si lavora con Claude Code

1. Si apre una **sessione nuova per ogni voce**. L'hook mostra branch, pull request e lavagna; con `/coordina` si prende un task libero (uno alla volta per utente).
2. Le regole valide sempre sono in [CLAUDE.md](../CLAUDE.md); quelle di ogni area (db, api, web, keycloak, infra…) in `.claude/rules/` e si caricano da sole quando si toccano quei file.
3. **Gli agenti si chiedono a parole**, non c'è un comando: «analizza la voce X» (`analista-progettista`), «fai la revisione» (`revisore`), «perché è rossa la CI?» (`ricercatore-ci`), «allinea la documentazione» (`doc-allineatore`). Elenco con `/agents` ([ADR 0053](decisioni/0053-agenti-di-progetto.md)).
4. Prima di chiudere si eseguono `.github/scripts/controlla-regole.sh` e `.github/scripts/controlla-doc.sh` (link rotti, tabelle non descritte in `database.md`; girano anche in CI); poi pull request, CI verde, merge.
