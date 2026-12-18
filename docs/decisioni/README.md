# Decisioni di architettura (ADR)

Una decisione per file, numerata. Si legge quella pertinente prima di cambiare una scelta; non si riscrive la storia: una decisione superata resta, con lo stato «superata».
Il numero si prenota con `.github/scripts/task.sh prendi <id> --adr`. L'indice si rigenera con `.github/scripts/indice-adr.sh` (non si modifica a mano).

| N. | Decisione | Stato |
|----|-----------|-------|
| 0001 | [Stack tecnologico](0001-stack.md) | accettata |
| 0002 | [Target di deploy: Oracle Cloud Always Free](0002-deploy-target.md) | accettata |
| 0003 | [Identità e profilazione con Keycloak, pensate per la rivendita](0003-identita-keycloak.md) | accettata |
| 0004 | [App desktop con Tauri: un installer per tutti i clienti](0004-app-desktop.md) | accettata |
| 0005 | [Notifiche e comunicazioni ai dipendenti](0005-notifiche.md) | accettata |
| 0006 | [Interfaccia con Angular Material e marchio configurabile](0006-interfaccia-angular-material.md) | accettata |
| 0007 | [Infrastruttura Oracle Cloud come codice (Terraform)](0007-infrastruttura-terraform.md) | superata |
| 0008 | [Privacy: cookie tecnici, dati sul dispositivo e registro degli accessi](0008-privacy-dati-sul-dispositivo.md) | accettata |
| 0009 | [Rilascio continuo con approvazione e preparazione del server](0009-rilascio-continuo-con-approvazione.md) | accettata |
| 0010 | [Console di amministrazione della piattaforma](0010-console-piattaforma.md) | accettata |
| 0011 | [App Android con Tauri, al posto di Capacitor](0011-app-android.md) | accettata |
| 0013 | [Numerazione delle migrazioni Flyway con più branch aperti](0013-numerazione-migrazioni.md) | accettata |
| 0014 | [Liste paginate, ordinate e ricercabili lato server](0014-liste-paginate.md) | accettata |
| 0015 | [Generazione dei PDF: HTML e CSS, non codice](0015-generazione-pdf.md) | accettata |
| 0016 | [Allegati: archivio compatibile S3, URL firmati, mai byte attraverso l'API](0016-archivio-allegati.md) | accettata |
| 0018 | [Cancellazione logica, blocco ottimistico e tracciatura delle scritture](0018-cancellazione-logica.md) | accettata |
| 0022 | [Osservabilità: log JSON, metriche Prometheus, avviso sulla salute](0022-osservabilita.md) | accettata |
| 0023 | [Monolite modulare e nomi in italiano](0023-monolite-modulare-nomi-italiani.md) | accettata |
| 0024 | [App Android e Windows nello storage S3, non nell'immagine web](0024-apk-su-storage-s3.md) | accettata |
| 0025 | [Ruoli personalizzati per azienda, gestiti dalla console](0025-ruoli-personalizzati-per-azienda.md) | accettata |
| 0026 | [Passkey facoltativa per i dipendenti delle aziende](0026-passkey-facoltativa.md) | accettata |
| 0027 | [Gestione degli utenti da parte dell'azienda cliente](0027-gestione-utenti-da-parte-dell-azienda.md) | accettata |
| 0028 | [App iOS con Tauri, distribuita con TestFlight](0028-app-ios-testflight.md) | accettata |
| 0029 | [Conflitti di versione: `If-Match`, 409 e scelta dell'utente](0029-conflitti-di-versione.md) | accettata |
| 0030 | [Verticale: imprese edili e di cantiere](0030-verticale-edilizia.md) | accettata |
| 0031 | [Eliminazione definitiva di un'azienda](0031-eliminazione-definitiva-azienda.md) | accettata |
| 0032 | [Contratti: bucket S3 dell'amministrazione](0032-contratti-bucket-amministrazione.md) | accettata |
| 0033 | [Storico economico delle aziende: senza chiavi esterne, conservato dopo l'eliminazione](0033-storico-economico-senza-chiavi-esterne.md) | accettata |
| 0034 | [Errori dell'API nella console: tabella tecnica con worker dedicato](0034-errori-console-piattaforma.md) | accettata |
| 0035 | [Ruoli e permessi configurabili per azienda, definiti nel database](0035-ruoli-e-permessi-dinamici-per-azienda.md) | accettata |
| 0036 | [Rilascio senza interruzioni su Docker Compose](0036-rilascio-senza-interruzioni.md) | accettata |
| 0037 | [Log e metriche in produzione: Loki, Prometheus e Grafana](0037-log-e-metriche-loki-prometheus-grafana.md) | accettata |
| 0038 | [Provider AI: Google Gemini](0038-provider-ia-gemini.md) | accettata |
| 0038 | [Titoli in Archivo e motivi del marchio (esagono, griglia tecnica)](0038-titoli-archivo-e-motivi-del-marchio.md) | accettata |
| 0039 | [Menu D: barra chiara con ricerca rapida (eccezione a «solo Material»)](0039-menu-d-chiaro-con-ricerca-rapida.md) | accettata |
| 0040 | [Dashboard a blocchi composta per permessi](0040-dashboard-a-blocchi-per-permessi.md) | accettata |
| 0041 | [Preventivo dei costi di esercizio nella console](0041-preventivo-costi-console.md) | accettata |
| 0042 | [Ore del giorno: campi per chi scrive, id dal contenuto, controllo di riga degli allegati](0042-ore-del-giorno-e-controllo-di-riga-allegati.md) | accettata l'11/12/2026, voce c |
| 0043 | [Rapportino del giorno: presenti calcolati dalle ore, fotografia alla chiusura](0043-rapportino-del-giorno.md) | accettata l'11/12/2026, voce c |
| 0044 | [Materiali e DDT: righe nel DDT, movimenti sostituiti alla conferma, foto prima del DDT](0044-materiali-e-ddt.md) | accettata l'11/12/2026, voce c |
| 0045 | [L'email è il nome di accesso: nessun conflitto di username tra aziende](0045-email-come-nome-di-accesso.md) | accettata |
| 0046 | [Attrezzature (parco, cantiere, noleggi, segnalazioni) e materiale usato](0046-attrezzature-e-materiale-usato.md) | accettata l'11/12/2026, voce c |
| 0047 | [Lista da fare e racconti a voce del rapportino](0047-lista-da-fare-e-racconti-a-voce.md) | accettata l'11/12/2026, voce c |
| 0048 | [Numeri della Dashboard da query di sola lettura](0048-numeri-della-dashboard.md) | accettata l'11/12/2026, voce c |
| 0049 | [Contabilità: costi industriali calcolati e SAL dei subappaltatori con lucchetto](0049-contabilita-costi-industriali-e-sal-subappaltatori.md) | accettata l'11/12/2026, voce c |
| 0050 | [Contabilità attiva e situazione cantiere «a tutto il…» con fotografia dei numeri](0050-contabilita-attiva-e-situazione-cantiere.md) | accettata l'11/12/2026, voce c |
| 0051 | [Lavagna dei task per sessioni parallele](0051-lavagna-dei-task.md) | accettata |
| 0052 | [Regole per area e controlli meccanici](0052-regole-per-area-e-controlli-meccanici.md) | accettata |
| 0053 | [Agenti di progetto](0053-agenti-di-progetto.md) | accettata |
| 0054 | [Documentazione: ripartenza pulita](0054-documentazione-ripartenza-pulita.md) | accettata |
| 0055 | [PowerSync come motore di sincronizzazione offline](0055-powersync.md) | rifiutata |
| 0056 | [Dati dell'azienda modificabili dalla Proprietà, con avviso alla console](0056-dati-azienda-dalla-proprieta.md) | accettata |
| 0057 | [Il web non è più una PWA offline: l'offline resta alle app](0057-web-senza-service-worker.md) | accettata |
| 0058 | [Processo giornaliero dei pagamenti e coda email della piattaforma](0058-processo-giornaliero-pagamenti.md) | accettata |
| 0059 | [Restyling dell'interfaccia: Material denso, non una nuova libreria](0059-restyling-material-denso.md) | accettata |
| 0060 | [La squadra di cantiere è un'entità](0060-squadra-di-cantiere.md) | superata da 0066 |
| 0061 | [Menu «pannello»: terza disposizione del menu](0061-menu-pannello-terza-disposizione.md) | accettata |
| 0062 | [Rapportino, lista da fare e cantiere della persona seguono la squadra](0062-rapportini-e-lista-su-squadre.md) | accettata |
| 0063 | [Il caposquadra si imposta dopo la creazione della squadra](0063-caposquadra-si-imposta-dopo.md) | superata da 0066 |
| 0064 | [Cantiere corrente nell'intestazione](0064-cantiere-corrente-nell-intestazione.md) | accettata |
| 0066 | [La squadra è il caposquadra con le persone assegnate a lui](0066-squadra-del-caposquadra.md) | accettata |
| 0067 | [Le ore del giorno si segnano in «Gestione squadre»](0067-ore-in-gestione-squadre.md) | accettata |
| 0068 | [Elenco unico con dettaglio nel pannello laterale](0068-elenco-unico-con-dettaglio-laterale.md) | accettata |
