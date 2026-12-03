# ADR 0031 — Eliminazione definitiva di un'azienda

- **Stato**: accettata (estesa dall'[ADR 0033](0033-storico-economico-senza-chiavi-esterne.md): resta anche lo storico economico)
- **Data**: 2026-12-03

## Contesto
Alla fine del rapporto la console (voce 1.2, ADR 0010) deve poter archiviare un'azienda e, se serve,
cancellarla per sempre: dati, utenti in Keycloak e file in S3. `platform_audit.tenant_id` ha
`ON DELETE CASCADE`, quindi il registro di un'azienda sparisce con lei; il titolare del prodotto vuole
comunque conservare traccia che l'azienda è esistita e di chi l'ha eliminata. Il backend, inoltre,
non aveva un client S3 (ADR 0016: solo URL firmati).

## Decisione
1. **Stato `archived`** nel CHECK di `tenants.status`. L'accesso dell'azienda è bloccato come per la
   sospensione (qualunque stato diverso da `active`). Elimina definitivamente solo se `archived` e con la
   ragione sociale digitata nel corpo del `DELETE`.
2. **Voce che sopravvive**: tabella `tenant_deletions` (`tenant_id`, `name`, `deleted_at`, `deleted_by`,
   `deleted_by_name`) **senza chiave esterna**, con RLS riservata a `app.worker = 'platform-admin'`. Non si
   cambia la FK di `platform_audit`: il suo registro dettagliato (che può contenere nomi utente ed email)
   si cancella con l'azienda; la voce minima non contiene altri dati personali.
3. **Ordine**: (a) utenti e ruoli personalizzati in Keycloak (`AmministrazioneIdentita.eliminaAzienda`),
   (b) file in S3 con prefisso `<tenant_id>/` (`ArchivioAllegati`), (c) in un'unica transazione database
   scrittura di `tenant_deletions` e `DELETE FROM tenants` (le tabelle del tenant seguono per cascata).
   I passi esterni vengono prima: se uno fallisce, l'azienda esiste ancora e l'operazione si ripete.
4. **Idempotenza**: un `DELETE` ripetuto dopo il successo risponde `204` (l'id è in `tenant_deletions`);
   un id mai esistito risponde `404`.
5. **S3**: `ArchivioAllegatiS3` è l'unico punto in cui il backend scrive sull'archivio, solo per questa
   operazione; i byte degli allegati continuano a non attraversare l'API. Le credenziali degli allegati
   devono includere `s3:ListBucket` e `s3:DeleteObject`.

## Conseguenze
- Finestra di inconsistenza: se il database fallisce dopo i passi (a) e (b), l'azienda resta archiviata
  senza utenti né file; il `DELETE` ripetuto completa l'operazione (i passi esterni sono idempotenti).
- La voce in `tenant_deletions` non si cancella dall'applicazione.
- Le aziende archiviate si vedono dal filtro *Archiviate* dell'elenco; *Riattiva* le riporta ad `active`.
