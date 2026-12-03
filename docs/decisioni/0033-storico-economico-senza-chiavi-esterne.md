# ADR 0033 — Storico economico delle aziende: senza chiavi esterne, conservato dopo l'eliminazione

- **Stato**: accettata
- **Data**: 2026-12-03

## Contesto
La voce 1.5 ([modulo](../moduli/condizioni-economiche.md)) registra nella console, per ogni azienda cliente,
le condizioni economiche, le scadenze mensili e gli incassi. Sono dati contabili del venditore, riservati agli
amministratori della piattaforma (ADR 0010). Il titolare ha deciso che si **conservano anche dopo
l'eliminazione definitiva** dell'azienda ([ADR 0031](0031-eliminazione-definitiva-azienda.md)), perché
servono a ricavi, incassi e storico contabile della dashboard. Tutte le altre tabelle della console hanno
`tenant_id` con chiave esterna verso `tenants` e `ON DELETE CASCADE`: con quella regola lo storico sparirebbe.

## Decisione
1. **Deroga alla regola «chiavi esterne solo verso `tenants`»**: `tenant_pricing`, `tenant_payment_dues`,
   `tenant_payment_receipts`, `tenant_billing_state` e `tenant_economic_holders` hanno `tenant_id` come UUID
   **senza vincolo** (come `tenant_deletions`). L'integrità la garantisce il servizio: ogni endpoint verifica che
   l'azienda esista, e ogni query filtra per azienda. Restano le chiavi tra le tabelle del modulo
   (`receipts.due_id`, `receipts.reverses_id`).
2. **RLS riservata alla piattaforma**: una sola policy `platform_admin` (`app.worker = 'platform-admin'`) con
   `FORCE ROW LEVEL SECURITY`; nessuna policy per le aziende.
3. **Storico immutabile**: condizioni e incassi non hanno `UPDATE` né `DELETE` nell'applicazione, e un
   trigger del database li rifiuta. Una variazione di prezzo è una nuova riga con la sua decorrenza; un
   incasso sbagliato si annulla con uno **storno** (riga di segno opposto, con `reverses_id` e motivo). Le
   scadenze si correggono (importo, data, annullamento) con registro in `platform_audit`.
4. **Stato calcolato, non memorizzato**: gratuita, da incassare, parziale, incassata, in ritardo, annullata
   derivano da importo, incassi e data. La somma degli incassi non supera il lordo (righe bloccate con
   `FOR UPDATE`).
5. **Eliminazione definitiva**: nella stessa transazione di `tenant_deletions`, se l'azienda ha dati economici,
   si scrive `tenant_economic_holders` (ragione sociale e P.IVA) perché lo storico resti leggibile. Questo
   **estende l'ADR 0031**: oltre alla voce minima resta lo storico economico. Il registro `platform_audit`
   dell'azienda sparisce comunque; ogni riga economica porta `created_by`/`created_by_name`.
6. **Moduli**: `economia/` è nel livello trasversale (regole, calcoli, SQL); transazione, worker e
   `platform_audit` stanno in `piattaforma/` (`EconomiaPiattaformaService`, `EconomiaController`).

## Conseguenze
- Dopo l'eliminazione, nome e P.IVA dell'azienda restano in `tenant_economic_holders`: sono dati del venditore
  per obbligo contabile, da indicare in `docs/privacy-gdpr.md` (tempi di conservazione da decidere con il
  consulente). Nessun altro dato dell'azienda sopravvive.
- Un `tenant_id` senza azienda non è un errore: è lo storico di un'azienda eliminata.
- Il processo giornaliero (generazione, sospensione, email) e il canale email arrivano con la voce 1.5b, con
  i loro ADR.
