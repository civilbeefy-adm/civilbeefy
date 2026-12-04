# ADR 0037 — Log e metriche in produzione: Loki, Prometheus e Grafana

- **Stato**: proposta (da accettare prima della voce 3.4 della roadmap)
- **Data**: 2026-12-04

## Contesto
L'[ADR 0022](0022-osservabilita.md) ha preparato l'applicazione (log JSON con `tenant_id` e `request_id`,
`GET /actuator/prometheus`, avviso email sulla salute) ma ha lasciato fuori chi raccoglie e mostra i dati:
oggi i log si leggono con `docker compose logs` sulla macchina, con la rotazione a 3 file da 10 MB, quindi
senza storico né ricerca, e le metriche non le legge nessuno. La console di piattaforma mostra solo gli errori
dell'API ([ADR 0034](0034-errori-console-piattaforma.md)).
Il rilascio senza interruzioni ([ADR 0036](0036-rilascio-senza-interruzioni.md)) rende questa lacuna più
sentita: durante un rilascio girano due repliche dell'API e serve vedere cosa fa ciascuna.
La macchina è una sola, con 4 vCPU, 8 GB di RAM e 80 GB di disco: il consumo e lo spazio sono il vincolo.

## Decisione
1. **Pila**: Loki (log), Prometheus (metriche), Grafana (dashboard, ricerca e allarmi) e Alloy (raccoglie i
   log dei container e li invia a Loki), tutti nel `compose.yml` di produzione, con immagini a versione fissa,
   limite di memoria e riavvio automatico. Nessun Alertmanager: gli allarmi sono quelli di Grafana.
2. **Raccolta dei log**: Alloy legge i container dal socket Docker in sola lettura e usa come etichette il
   servizio e la replica. I campi JSON dell'API (`level`, `tenant_id`, `request_id`) si interrogano con i
   filtri di Loki; **`tenant_id` e `request_id` non diventano etichette** (cardinalità alta), restano nel
   testo. Il `json-file` di Docker resta com'è: serve ancora per `docker compose logs`.
3. **Raccolta delle metriche**: Prometheus legge `/actuator/prometheus` dalla rete interna, non da Caddy, con
   scoperta dei bersagli via DNS sul nome del servizio `api`, così durante un rilascio vede **entrambe** le
   repliche. Legge anche le metriche di PostgreSQL e dei container solo se servono a un allarme della decisione
   6 (nessun esportatore in più per principio).
4. **Conservazione**: log 14 giorni, metriche 30 giorni, con un limite di dimensione su disco per Loki e
   Prometheus. I valori stanno nel compose e sono modificabili da variabili d'ambiente facoltative.
   Gli archivi stanno su volumi propri, **fuori da `db-data`**, e non si fanno backup (si possono perdere).
5. **Accesso**: Grafana sotto `https://<dominio>/grafana`, **solo dalla rete amministrativa** (stesso
   `solo_reti_amministrative` della console, `ADMIN_ALLOWED_IPS`), più login proprio. Loki e Prometheus non
   sono esposti: stanno solo sulla rete interna del compose. L'accesso a Grafana con il realm `piattaforma` di
   Keycloak (OIDC generico, senza codice specifico di Keycloak) è un'opzione da valutare nella 3.4 se la
   configurazione resta semplice; altrimenti si parte con un amministratore locale e password nel `.env`.
6. **Allarmi iniziali** (Grafana, con invio email allo stesso SMTP delle notifiche): servizio non sano oltre
   2 minuti; tasso di errori 5xx dell'API sopra una soglia per 5 minuti; disco sopra l'80%. Altri si
   aggiungono solo dopo averne visto la necessità. L'avviso interno sulla salute (ADR 0022) resta.
7. **Dati personali nei log**: prima di raccogliere i log in un archivio con ricerca, la 3.4 verifica che
   non contengano email, nomi o contenuti inseriti dagli utenti, e li toglie dal punto in cui nascono. La
   conservazione a 14 giorni e la base giuridica vanno in `docs/privacy-gdpr.md`.
8. **Licenze (da verificare prima di adottare, come richiede il CLAUDE.md)**: Grafana e Loki sono rilasciati
   con licenza AGPL v3, Prometheus e Alloy con Apache 2.0. Vengono usati come servizi interni **non modificati
   e non distribuiti ai clienti** insieme al prodotto: in questo uso l'AGPL non obbliga a pubblicare il codice
   del prodotto, ma il punto va confermato (anche per le installazioni presso i clienti, se mai ce ne
   saranno) prima di accettare questo ADR.

## Conseguenze
- Costo stimato **1–1,5 GB di RAM** e qualche GB di disco in più: da misurare nella 3.4 su un'installazione
  di test, con i limiti di memoria dei quattro servizi sommati a quello dell'API (due repliche nel rilascio).
- Un servizio in più da tenere aggiornato (quattro immagini a versione fissa); Grafana in particolare ha
  rilasci di sicurezza frequenti.
- Una macchina sola resta un punto unico di guasto anche per i log: se cade, cadono insieme all'applicazione.
  Il valore è nella diagnosi di problemi parziali, non in un'osservabilità indipendente dalla macchina.
- L'ADR 0022 resta valido per il lato applicativo; la sua frase «nessuna dashboard» è superata da questo ADR.

## Alternative scartate
- **Solo Dozzle (o Portainer)**: log in tempo reale con ~20 MB di RAM, ma senza storico, ricerca per campo,
  metriche né allarmi. Resta una scorciatoia valida se la pila completa si rivela troppo costosa nella 3.4.
- **Servizio esterno gestito (Grafana Cloud, Datadog, ...)**: invia i log fuori dall'infrastruttura, con
  implicazioni sui dati personali dei clienti da chiarire con un contratto di trattamento.
- **ELK/OpenSearch**: più pesante in RAM e disco di Loki per lo stesso uso.
- **Metriche solo da `docker stats`**: non vedono latenze, errori e uso della JVM.
