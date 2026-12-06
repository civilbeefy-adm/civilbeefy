# ADR 0038 — Provider AI: Google Gemini

- **Stato**: accettata il 2026-12-06
- **Data**: 2026-12-06

## Contesto
L'[ADR 0001](0001-stack.md) lascia aperta la scelta del fornitore AI. Il modulo `ia/` è provider-agnostico
(`ProviderIa`), e finora esiste solo `ProviderIaNullo` (risposta 503). Serve un provider reale per l'assistente,
e il primo costo da contenere è zero per sviluppo e demo.

## Decisione
1. Il primo provider reale è **Google Gemini** tramite l'API `generateContent`, implementato in
   `ProviderIaGemini` (selezionato con `AI_PROVIDER=gemini`).
2. Nessuna nuova dipendenza: il client è `java.net.http`, il JSON è Jackson.
3. La chiave va in `AI_API_KEY` e nell'header `x-goog-api-key`, mai nell'URL. Il modello va in `AI_MODEL`
   (predefinito `gemini-2.5-flash`), con validazione del nome prima di costruire l'URL.
4. Gli errori del fornitore diventano `IaNonDisponibileException` (HTTP 503) senza il corpo della risposta
   nel messaggio, per non esporre contenuti dell'utente né la chiave.
5. Costo: il provider registra i token reali; il costo in euro resta a zero finché non si decide una tariffa
   per modello.

## Limiti noti
- I risultati dei tool sono inviati come testo utente (manca il formato `functionResponse`, che richiede il
  nome del tool nel messaggio).
- Il piano gratuito può usare i contenuti per migliorare i prodotti Google e non ha un DPA: **non va usato con
  dati personali reali**. Con dati reali si usa un progetto con fatturazione attiva, dopo aver verificato il
  contratto di elaborazione dati di Google, come richiesto dalle regole di CLAUDE.md.
- Le condizioni, i limiti e i prezzi dei piani Gemini cambiano nel tempo: vanno letti sulle pagine ufficiali
  prima di ogni decisione commerciale.

## Conseguenze
- Per attivarlo servono `AI_PROVIDER=gemini` e `AI_API_KEY`; `AI_MODEL` è facoltativo.
- Il test `ProviderIaGeminiTest` usa un server HTTP locale e non fa chiamate reali.
- Un altro fornitore si aggiunge con una nuova classe `ProviderIa`, senza toccare `AssistenteService`.
