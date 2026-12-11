# Come lavoriamo ora con Claude Code

Recap breve per chi arriva (Alex): dove sta cosa, da dove vengono le schede e cosa dire a Claude.
Il dettaglio è in [docs/sviluppo.md](docs/sviluppo.md); il diagramma del flusso è nel [README](README.md).

## Dove sta cosa

- **Indice di tutta la documentazione**: [docs/README.md](docs/README.md). Guida per chi sviluppa: [docs/sviluppo.md](docs/sviluppo.md). Mappa dei moduli: [docs/mappa-moduli.md](docs/mappa-moduli.md).
- **Le schede dei moduli** sono in [docs/moduli/](docs/moduli/), una per modulo, dal modello [`_modello.md`](docs/moduli/_modello.md): cosa fa il modulo, ruoli e permessi, campi, schermate, «Fatto quando», domande aperte.
- **Da dove vengono le schede**: dal prototipo beta di Alex. Il suo comportamento (moduli, ruoli, regole di calcolo) è riassunto in [docs/riferimenti/prototipo-beta-inventario.md](docs/riferimenti/prototipo-beta-inventario.md). È la fonte delle schede, non un requisito: le schede si confermano con Alex prima del codice.
- **Cosa c'è da fare**: [docs/roadmap.md](docs/roadmap.md) è la fonte di verità. Ogni voce è una pull request e diventa un task sulla lavagna (issue GitHub), così le due sessioni Claude non si sovrappongono.
- **Le scelte architetturali** sono negli ADR in [docs/decisioni/](docs/decisioni/README.md).

## Cosa è cambiato nel modo di lavorare

- La scheda viene prima del codice: nessuno sviluppo senza scheda confermata.
- Ogni sessione prende un solo task (`/coordina`) e lo porta fino alla PR.
- Agenti specializzati fanno il lavoro che isola rumore: `analista-progettista` scrive le schede, `doc-allineatore` allinea la documentazione, `revisore` rilegge la diff, `ricercatore-ci` legge i log di CI.
- La documentazione si aggiorna nella stessa PR del codice; due controlli automatici (`controlla-regole.sh`, `controlla-doc.sh`) girano in CI.

## Cosa dire a Claude

- **Lavorare un task già pronto**: apri una sessione e scrivi `/coordina` (oppure `/coordina prendi <id della voce>`). Poi «apri la PR» e «quando è verde unisci».
- **Creare una funzionalità nuova**:
  1. «Scrivi la scheda di X» (puoi aggiungere come la vuoi).
  2. Rispondi alle domande aperte della scheda; Claude la segna «confermata».
  3. Claude aggiunge la voce in roadmap e crea il task.
  4. `/coordina` e si sviluppa.
- **Cambiare qualcosa prima o dopo lo sviluppo**: «nella scheda X cambia Y». Claude aggiorna scheda e roadmap, poi `/coordina`. Per una funzione già costruita il cambiamento diventa una voce nuova (per esempio 1.9e).

**Regola d'oro**: quello che si decide lo si dice a Claude a parole e prima. `/coordina` non progetta: prende il task e lo segue.
