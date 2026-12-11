# ADR 0043 — Rapportino del giorno: presenti calcolati dalle ore, fotografia alla chiusura

- **Stato**: accettata l'11/12/2026, voce costruita (voce 1.13a della roadmap; la conferma di Jorge non risulta nel repository)
- **Data**: 2026-12-08

## Contesto
Il rapportino del giorno (Beta di Alex, modulo `rap`) prende i presenti da Maestranze, ha il meteo e le lavorazioni
per squadra o ditta, e si chiude a fine giornata. Le ore però si correggono anche dopo (il capocantiere conferma il
giorno seguente), e il capocantiere scrive spesso senza rete. La outbox del client sa fare solo `PUT` e `DELETE` su
`/{entità}/{id}`.

## Decisione
1. **I presenti non si salvano finché il rapportino è aperto**: `GET /api/daily-reports/day` li calcola da
   `work_hours` (ore effettive e cassa integrazione, nessun costo) e li raggruppa per squadra (caposquadra), persona
   della ditta senza squadra e ditta in subappalto o cottimo. Il pacchetto `rapportini/` legge ore e persone con query
   proprie, senza dipendere da `maestranze/` (ADR 0023).
2. **Alla chiusura il server fotografa i presenti** in `daily_reports.snapshot` (JSONB): il rapportino chiuso resta
   uguale anche se le ore cambiano o una persona esce dall'elenco. Un rapportino chiuso risponde 409 a ogni modifica;
   per aggiornarlo si riapre (la fotografia si scarta) e si richiude.
3. **Chiusura e riapertura sono un campo `status` nel `PUT /api/daily-reports/{id}`**, non endpoint `POST` separati:
   così passano dalla outbox come le altre scritture. Il reinvio identico di una chiusura è idempotente.
4. **Lavorazioni in righe proprie** (`daily_report_works`, una per gruppo, chiave naturale rapportino + tipo + chiave
   del gruppo): due persone che scrivono su gruppi diversi non si sovrascrivono. La prima lavorazione scritta offline
   porta cantiere, giorno e id del rapportino e lo crea se manca.
5. **Id calcolati sul dispositivo dal contenuto** (UUID versione 8 da SHA-256, come per le ore, ADR 0042): stesso
   rapportino per cantiere e giorno, stessa lavorazione per rapportino e gruppo, anche da due dispositivi offline.
6. **Chi lo vede**: la voce `rapportini-giorno` passa dall'area CANTIERE all'area COORDINAMENTO di `VociMenu`, quindi
   Operaio e Caposquadra (modelli versione 4) non lo vedono più, come nella Beta: scrivono le lavorazioni nelle ore.
   Capocantiere, Responsabile, Manager e Proprietà lo modificano; l'Amministrativo non lo vede.

## Conseguenze
- Nessun permesso nuovo; i ruoli non personalizzati si aggiornano con il riconciliatore (ADR 0035).
- La fotografia occupa qualche KB per rapportino; l'archivio legge i totali dalla fotografia per i chiusi e dalle ore
  per gli aperti e per i giorni con ore ma senza rapportino («Da fare»).
- Mezzi e ore delle attrezzature entreranno nei presenti con il modulo Attrezzature; la registrazione vocale e lo
  smistamento con l'IA con la voce 1.13b.
