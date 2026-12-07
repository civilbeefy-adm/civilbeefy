# ADR 0041 — Preventivo dei costi di esercizio nella console

- **Stato**: accettata il 2026-12-07 (voce 1.11 della roadmap)
- **Data**: 2026-12-07

## Contesto
La console ha già «Costi» (ADR 0033, voce 1.4): le spese **sostenute**, inserite a mano. Mancava il
quadro delle spese **previste** per far funzionare la piattaforma, per scegliere tra soluzioni
(server con Docker o Kubernetes, database in Docker o gestito) e per fissare la quota mensile per azienda.

## Decisione
1. Nuova voce «Preventivo» nella console (`/console/preventivo`), accanto a «Costi»: solo per gli
   amministratori della piattaforma. Nell'app delle aziende non compare, perché i costi del fornitore
   non vanno mostrati ai clienti.
2. Catalogo e calcolo in `features/console/preventivo-costi.ts`, senza Angular e con test. Otto
   categorie: server e rete, database, dominio e certificati, archiviazione S3, posta in uscita,
   assistente AI (testo, voce, foto e documenti), WhatsApp, strumenti e distribuzione. Più il 10% di imprevisti.
3. I prezzi sono **stime in EUR, IVA esclusa**, con la data dell'ultima verifica (`VERIFICA_PREZZI`) e il link
   al listino. Si correggono dalla pagina; **non si salvano** (nessun backend, nessuna migrazione,
   nessun archivio nel browser: nulla da aggiungere a `/privacy`).
4. I listini cambiano spesso (Hetzner ha rincarato due volte nel 2026, WhatsApp e SES hanno cambiato modello
   di prezzo): al rilascio di ogni modifica ai fornitori si aggiorna il catalogo e la data.

## Conseguenze
- Per confrontare i preventivi nel tempo con i costi reali, un passo successivo può salvare gli scenari
  sul server (tabella tecnica con la policy della console) e affiancarli ai costi di «Costi».
