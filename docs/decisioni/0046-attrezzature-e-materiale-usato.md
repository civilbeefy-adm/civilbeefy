# ADR 0046 — Attrezzature (parco, cantiere, noleggi, segnalazioni) e materiale usato

- **Stato**: accettata l'11/12/2026, voce costruita (voci 1.16a, 1.16b e 1.14c della roadmap; la conferma di Jorge non risulta nel repository)
- **Data**: 2026-12-10

## Contesto
La Beta gestisce le attrezzature in quattro viste (parco di proprietà, inventario di cantiere, noleggi e acquisti,
segnalazioni) e lo scarico del materiale usato in cantiere. Le risposte di Alex sono nella
[scheda Attrezzature](../moduli/attrezzature.md): i costi li vede anche il capocantiere; segnalazioni e materiale
usato li gestisce anche il manager; niente magazzino centrale.

## Decisione
1. **Una sola tabella `equipment`** (V21) con `origin` = `owned` | `rented` | `purchased`. Un bene di proprietà sta
   nel parco (`site_id` nullo) e va sui cantieri con righe di **carico** in `equipment_assignments` (quantità per
   cantiere, unica per coppia attrezzatura-cantiere tra le righe non cancellate); un bene noleggiato o acquistato
   per il cantiere ha `site_id` e niente carichi. Un bene «dettagliato» (targa o matricola) ha quantità 1.
2. **Quantità coerenti nel server**: il carico blocca la riga dell'attrezzatura (`SELECT … FOR UPDATE`) e rifiuta con
   409 se supera le quantità libere; la quantità del parco non scende sotto quella caricata; vendere un bene o
   cambiarne l'origine libera i carichi.
3. **Costi**: costo orario, canone e prezzi escono dall'API solo a chi ha un permesso di parco o noleggi (`view` o
   `edit`); per gli altri valgono `null` e `costsVisible = false`.
4. **Segnalazioni** (V22, `equipment_reports`): guasto, manutenzione o richiesta, con foto (allegati
   `equipment_reports` con controllo di riga). Chi non gestisce vede e corregge solo le proprie finché sono aperte.
   Un guasto aperto mette l'attrezzatura in `fault`; la chiusura registra esito, costo e stato dopo l'intervento.
   Le notifiche passano da `NotificaService`: al responsabile del cantiere e a capocantiere/manager collegati al
   cantiere (in mancanza, a tutti i manager); alla chiusura, a chi ha segnalato.
5. **Materiale usato** (1.14c): movimenti `out` in `material_movements`, con API propria `/api/material-movements`
   che non tocca mai i movimenti `in` dei DDT. Giacenza = carichi − scarichi, calcolata nella query dell'elenco.

## Conseguenze
- Le ore macchina (1.16c), il gasolio (1.16d) e l'import da Excel (1.16e) si aggiungono con tabelle nuove senza
  cambiare queste.
- Ruoli standard: amministrativo v4, capocantiere v4, caposquadra v5, operaio v5 (riconciliatore dei modelli).
