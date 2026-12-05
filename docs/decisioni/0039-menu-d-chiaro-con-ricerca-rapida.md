# ADR 0039 — Menu D: barra chiara con ricerca rapida (eccezione a «solo Material»)

- **Stato**: accettata il 2026-12-05
- **Data**: 2026-12-05

## Contesto
Le tre varianti provvisorie del menu (A fisarmonica, B barra con tendine, C icone con pannello) sono tutte
di aspetto «Material di fabbrica». La critique del design ha indicato anche la mancanza di una ricerca
(con ~50 voci previste). Il committente ha chiesto una quarta variante, D, più professionale e moderna,
autorizzando per questa parte l'uso di un framework diverso da Angular Material, purché gratuito.

## Decisione
1. **Nessuna libreria nuova.** Sono state valutate Tailwind CSS e simili (gli stili di base globali
   rischiano di alterare tutta l'app Material), PrimeNG (commerciale oltre certe soglie, ADR 0006) e
   librerie che caricano font o file da CDN (vietati). La variante D usa `@angular/cdk` (MIT, già nel
   progetto) per finestre e accessibilità, più CSS proprio del componente.
2. **Colori solo dal tema** (`var(--mat-sys-…)`), quindi il marchio del cliente si applica come altrove;
   il giallo resta un riempimento (punto della voce attiva, contatore).
3. **Ricerca rapida (Ctrl+K)**: `PaletteComandiDialog`, pattern combobox con listbox (`aria-activedescendant`),
   filtra le voci del menu senza accenti né maiuscole; frecce, Invio ed Esc. Funzioni pure in `menu.filter.ts`
   (`vociNavigabili`, `normalizzaRicerca`), con test.
4. **Menu completo**: le voci «In arrivo» tornano visibili in tutte le varianti (scelta del committente);
   l'opzione `nascondiSegnaposto` di `filtraMenu` resta disponibile.

## Conseguenze
- L'eccezione a «solo componenti Material» vale per `menu-comandi.component.ts` e la sua finestra di ricerca.
- Se D viene scelta, A, B e C e il selettore provvisorio si tolgono in una PR successiva.
