# ADR 0032 — Contratti: bucket S3 dell'amministrazione

- **Stato**: accettata
- **Data**: 2026-12-03

## Contesto
La voce 1.3 ([modulo](../moduli/contratto.md)) conserva per ogni azienda il contratto firmato, anche in più
versioni. Sono documenti riservati, visibili solo agli amministratori della piattaforma (ADR 0010), con tipo
di file libero fino a 50 MB. Gli allegati (ADR 0016) sono per azienda e i rilasci (ADR 0024) pubblici: nessuno dei
due bucket è adatto, né come permessi né come ciclo di vita.

## Decisione
1. **Bucket dedicato** all'amministrazione (contratti ora, altri documenti amministrativi in futuro), stesso
   account S3 delle altre `S3_*`, con chiavi proprie valide solo per quel bucket:
   `S3_AMMINISTRAZIONE_BUCKET`, `S3_AMMINISTRAZIONE_ACCESS_KEY`, `S3_AMMINISTRAZIONE_SECRET_KEY`. Facoltativo:
   senza bucket gli endpoint dei contratti rispondono 503.
2. **Metadati nel database** (V3: `tenant_contracts`, `tenant_contract_files`), con RLS riservata a
   `app.worker = 'platform-admin'` e nessuna policy per le aziende. **File in S3**, chiave
   `contratti/<tenant_id>/<id-contratto>/<id-versione>`. Le versioni non si modificano né si cancellano.
3. **Caricamento in due passi, senza byte dall'API.** L'API firma un `PUT` con `Content-Length` e checksum
   SHA-256 firmati (S3 rifiuta un corpo diverso); la conferma legge con `HeadObject` dimensione e checksum e li
   confronta con quelli dichiarati. Se non coincidono scarta l'oggetto. La conferma è idempotente.
   L'ID della versione lo sceglie il client (UUID v7), come per ogni entità.
4. **Download sempre `attachment`** e `application/octet-stream`, imposti dalla firma dell'URL: il tipo
   dichiarato dal client non è attendibile e il file non si apre mai nel browser sul dominio dell'app. URL a
   10 minuti, `Cache-Control: no-store`, mai nei log né in `platform_audit`.
5. **Eliminazione definitiva dell'azienda** (ADR 0031): passo dedicato `ContrattoService.eliminaFile`, prima di
   utenti e database, che cancella il prefisso `contratti/<tenant_id>/` con le chiavi dell'amministrazione.
   `ArchivioAllegati` non lo tocca. Se S3 fallisce o l'archivio è spento ma ci sono file registrati, l'operazione
   si ferma e si ripete. Con l'azienda sospesa o archiviata i contratti si conservano.
6. **Moduli.** `contratti/` è nel livello trasversale (metadati e archivio); transazione, worker e
   `platform_audit` stanno in `piattaforma/`. L'archivio non è un bean `S3Presigner`, per non confondersi con
   quello degli allegati.

## Conseguenze
- Il bucket serve la regola CORS per l'origine del server (`PUT`/`GET`, intestazione `x-amz-checksum-sha256`) e
  rientra nel piano di backup.
- Nessun antivirus (limite noto, ADR 0016): per questo il download è sempre in `attachment`.
- Il checksum firmato richiede un archivio compatibile S3 che lo supporti (AWS S3, MinIO recenti).
