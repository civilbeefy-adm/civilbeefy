# ADR 0058 — Restyling dell'interfaccia: Material denso, non una nuova libreria

- **Stato**: accettata
- **Data**: 2026-12-13
- **Conferma**: ADR 0006 (Angular Material come unica libreria di componenti)

## Contesto

L'interfaccia sembrava generica, troppo spaziosa e con tabelle povere. Sono state provate, su una copia
dell'elenco Cantieri, tre alternative a Material: PrimeNG 22, TanStack Table 9 e AG Grid Community 37.

## Decisione

1. Si resta su **Angular Material** e si cambia il design: nessuna libreria nuova.
2. Il restyling sta nei **token globali** (`apps/web/src/styles.scss`): un'unica altezza di 40 px per campi,
   pulsanti e bottoni dei filtri; pulsanti e campi con angoli da 8 px; scala degli angoli stretta di un gradino
   (`--mat-sys-corner-medium/large/extra-large`); campi con solo il contorno (`app.config.ts`); paginatore
   compatto; tab con indicatore da 3 px; intestazioni di tabella in tono. Su telefono i bersagli per le dita
   restano da 44 px. La console tiene le sue misure compatte.
3. L'elenco Cantieri è la pagina di riferimento: filtri fuori dalla tabella con conteggi per semaforo,
   righe da 56 px, etichette «Da completare» e «Sospeso» accanto al committente, scheda a pannelli.
4. Le liste con righe da 64-72 px sono passate a 56 px.

## Alternative valutate

- **PrimeNG 22**: licenza commerciale con chiave (gratuita solo sotto 1 M$ di fatturato, 5 sviluppatori,
  10 dipendenti): per un prodotto da rivendere è un vincolo, come già deciso nell'ADR 0006.
- **TanStack Table 9** (MIT): senza stile, dà ordinamento e pagine ma il markup resta nostro: nessun vantaggio
  rispetto alla tabella attuale.
- **AG Grid Community 37** (MIT): ridimensionamento colonne e filtri per colonna, ma raggruppamenti, esportazione
  Excel e righe espandibili sono a pagamento; per liste di poche centinaia di righe, cliccabili e con vista a
  schede su telefono non porta un beneficio sufficiente. Resta un'opzione per singole pagine con molti dati.

## Conseguenze

- Nessuna dipendenza nuova; nessuna migrazione delle pagine.
- Le pagine con stili propri possono richiedere ritocchi mirati.
