# ADR 0023 — Monolite modulare e nomi in italiano

Stato: accettata

## Contesto

Senza una regola, in un backend che cresce un modulo può dipendere da qualsiasi altro e nascono cicli.
Il progetto è in italiano nel dominio, nella documentazione e nei commenti: anche i nomi di pacchetti e
classi lo sono, così chi lavora al codice (anche con Claude) non deve tradurre ogni volta tra due mondi.

## Decisione

1. **Monolite modulare.** Resta un solo servizio e un solo deploy. Ogni sotto-pacchetto diretto di
   `it.civilbeefy.api` è un modulo; `piattaforma.identita` appartiene a `piattaforma` (dall'ADR 0027 è il modulo `identita`, livello sicurezza).
2. **Dipendenze solo verso il basso, senza cicli**, in cinque strati:

   | Strato | Moduli |
   |--------|--------|
   | Orchestrazione | `sincronizzazione`, `piattaforma`, `demo`, `errori`, `configurazione`, `salute` |
   | Dominio | vuoto nella base: i moduli di un verticale (un pacchetto per entità o per gruppo di entità) |
   | Trasversali | `notifiche`, `allegati`, `ia`, `osservabilita` |
   | Sicurezza | `accesso`, `licenze`, `identita` |
   | Fondamenta | `tenant`, `condiviso` |

   Un modulo può usare quelli dei propri strati inferiori (e dello stesso strato, purché senza
   cicli), mai quelli superiori. Lo verifica `ArchitetturaModulareTest` (ArchUnit, licenza Apache 2.0,
   solo in test, nessun database: gira in pochi secondi insieme agli altri test).
3. **Reagire a un modulo superiore = evento.** `accesso` non chiama più `notifiche` al primo accesso
   di un utente: pubblica `UtenteRegistrato` (evento di Spring, sincrono e nella stessa transazione)
   e `NotificaService` lo ascolta. Il comportamento è identico.
4. **Un gruppo di entità con ciclo di vita comune sta in un solo modulo.** Se due entità si
   bloccano a vicenda (una testata che vieta la scrittura delle righe), separarle richiederebbe
   un'interfaccia senza altro scopo.
5. **Nomi in italiano per pacchetti e classi nuovi.** Restano in inglese solo i suffissi di ruolo
   tecnico (`Controller`, `Service`, `Repository`, `Dto`, `Config`, `Properties`, `Converter`,
   `Filter`, `Exception`, `Test`, `Watchdog`), i nomi di framework (`Keycloak`) e il nome tecnico
   `civil-beefy` (`CivilBeefyApiApplication`). `tenant` resta tale: è il termine tecnico già usato
   nei claim, nel database e nella documentazione.
6. **Frontend: stessa regola per cartelle, file e classi** (nomi in italiano, in kebab-case per i file;
   restano i suffissi di ruolo `.page`, `.service`, `.component`, `.guard`, `.directive`, `.spec`).
   Non cambiano rotte (`auth/callback`…), selettori (`*appHasFeature`),
   chiavi di storage, nomi delle tabelle di Dexie (cambiarli cancellerebbe i dati già sui dispositivi),
   né funzioni e costanti (`isPackagedDesktopApp`, `authGuard`, `API_URL`…).
7. **Fuori dal perimetro (contratti invariati):** URL REST, tabelle e colonne, campi JSON, nomi dei
   permessi e dei ruoli, proprietà di configurazione, nomi dei campi e dei metodi Java. Cambiarli
   romperebbe i client installati (desktop, Android, PWA in cache) o le installazioni esistenti.

## Alternative scartate

- **Spring Modulith**: verifica i moduli ma impone la convenzione «solo il pacchetto radice è
  pubblico», che qui significherebbe introdurre una facciata per modulo (oggi i moduli usano
  direttamente servizi e repository degli strati inferiori). Costo alto, beneficio piccolo adesso.
- **Moduli Maven separati**: isolamento più forte, ma build più lente, più file `pom.xml` e un
  refactoring molto più grande. Si può fare più avanti sopra questa stessa divisione, se serve.

## Conseguenze

- Una nuova entità di dominio segue il ricettario in `CLAUDE.md` e va nello strato «Dominio»;
  `ArchitetturaModulareTest` va aggiornato solo se si crea un modulo nuovo.
- Il frontend (Angular) segue la stessa regola dei nomi, ma **non ha un test di architettura**: è
  diviso in `core/`, `features/` e `shared/`. Una regola sulle dipendenze tra feature andrà decisa
  quando le feature saranno più numerose.
