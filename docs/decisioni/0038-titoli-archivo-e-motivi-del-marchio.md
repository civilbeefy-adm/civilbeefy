# ADR 0038 — Titoli in Archivo e motivi del marchio (esagono, griglia tecnica)

- **Stato**: accettata il 2026-12-05
- **Data**: 2026-12-05

## Contesto
La critique del design (Impeccable) ha giudicato l'interfaccia corretta ma generica: Material di serie, poco
riconoscibile come strumento per imprese edili. Il committente ha scelto la direzione «più caratterizzata»,
sul blu e giallo del marchio, entro i vincoli di `CLAUDE.md` (solo componenti Material, solo variabili
`--mat-sys-*`, font e icone inclusi nell'app, nessun CDN).

## Decisione
1. **Font dei titoli**: Archivo (`@fontsource-variable/archivo`, licenza OFL 1.1, incluso nell'app come
   Inter) come `brand-family` del tema Material; il testo resta in Inter. I titoli di pagina usano l'asse di
   larghezza (`font-stretch: 88%`, peso 650): tratto compatto, da cartello di cantiere.
2. **Esagono**: le icone degli accessi della home stanno in un esagono (`.esagono`, `clip-path`), lo stesso
   disegno del logo.
3. **Griglia tecnica**: la fascia di benvenuto della home ha una griglia da carta millimetrata fatta con
   `color-mix` sul colore primario del tema, quindi segue il marchio del cliente.

## Conseguenze
- Un cliente che cambia il colore principale da `config.json` cambia anche la griglia; il font dei titoli
  è uguale per tutti.
- Il peso in più è un file font variabile (`wdth.css`) caricato con l'app.
