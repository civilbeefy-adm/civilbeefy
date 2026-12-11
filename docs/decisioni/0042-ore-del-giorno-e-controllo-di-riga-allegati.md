# ADR 0042 — Ore del giorno: campi per chi scrive, id dal contenuto, controllo di riga degli allegati

- **Stato**: accettata l'11/12/2026, voce costruita (voci 1.12b-d della roadmap; la conferma di Jorge non risulta nel repository)
- **Data**: 2026-12-08

## Contesto
Le ore di una persona in un giorno le scrivono in tre: l'operaio dal telefono, il caposquadra per la sua squadra e
il capocantiere che corregge e conferma, spesso senza rete. Le foto della lavorazione si appendono alla riga del
giorno con gli allegati (ADR 0016), che finora controllavano solo un permesso per tipo di entità: con quello un
operaio avrebbe potuto aprire le foto dei colleghi.

## Decisione
1. **Una riga per persona, cantiere e giorno** (`work_hours`, V16) con **campi separati per chi scrive**:
   `worker_*` (operaio o caposquadra) e `manager_*`, `cig_hours`, `confirmed_*` (capocantiere). Un solo endpoint
   `PUT /api/work-hours/{id}` con `role` nel corpo: il servizio scrive solo i campi di quel ruolo, dopo aver verificato
   i permessi e la persona (la propria, quella della squadra, o un cantiere dell'ambito del capocantiere). Così le
   scritture dalla outbox non si sovrascrivono a vicenda e non serve `If-Match` (per lo stesso campo vince l'ultima).
2. **L'id della riga lo calcola il dispositivo da persona, cantiere e giorno** (UUID versione 8 da SHA-256), non
   UUID v7: due dispositivi offline creano la stessa riga. Il servizio unisce comunque per chiave naturale (indice
   unico parziale), così anche un id diverso finisce sulla riga esistente.
3. **Dopo la conferma** del capocantiere l'operaio non modifica più (409); il capocantiere può riaprire.
   La cassa integrazione è solo conteggiata, senza costo. Le letture delle ore non contengono il costo orario.
4. **Controllo di riga degli allegati**: `PermessiEntitaDominio.PermessiEntita` accetta più codici (basta uno) e un
   `ControlloRecord` facoltativo registrato dal modulo, consultato da `AllegatoService` (elenco, caricamento,
   scarico, cancellazione) e dal filtro degli allegati in `GET /api/sync/changes`. Le ore registrano
   `work_hours` con `OraLavoroService.puoAccedere`: l'operaio vede le sue foto, il caposquadra quelle della squadra,
   il capocantiere quelle dei suoi cantieri. I moduli già registrati non cambiano comportamento.
5. **Modelli di ruolo**: Operaio, Caposquadra, Capocantiere, Responsabile (versione 3) e Manager (versione 4)
   ricevono `attachments:read` e `attachments:write` per fotografare le lavorazioni. I ruoli non personalizzati si
   aggiornano con il riconciliatore (ADR 0035); quelli personalizzati ricevono la proposta.

## Conseguenze
- Il controllo di riga in `sync/changes` fa una lettura per allegato di tipo `work_hours`: va bene per i volumi
  attuali; se crescono, il modulo potrà fornire un controllo per insiemi di id.
- Una persona sta su un solo cantiere alla volta (scelta di 1.12a): l'operaio scrive solo sul cantiere su cui è
  impegnato. Un trasferimento a metà giornata si gestisce dal capocantiere.
