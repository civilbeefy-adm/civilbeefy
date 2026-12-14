# ADR 0061 — Menu «pannello»: terza disposizione del menu

- **Stato**: accettata il 2026-12-14
- **Data**: 2026-12-14

## Contesto
Al committente è stata condivisa una sidebar Angular (`pa-sidebar`, libreria di un'altra applicazione) con tre
stati (aperta, ridotta alle icone, chiusa in un pulsante tondo), sottomenu e una barra chiara sul bordo con il
nome del gruppo attivo. Il committente vuole poterla scegliere come terza disposizione, accanto alla barra
laterale chiara (D) e alla barra orizzontale (B) dell'[ADR 0039](0039-menu-d-chiaro-con-ricerca-rapida.md).

## Decisione
1. **Adattamento, non copia.** La libreria non entra nel progetto: il suo schema di interazione è riscritto
   in `core/layout/menu-pannello.component.ts`, che legge direttamente `MENU` (stessi permessi, piano,
   badge delle notifiche e ricerca Ctrl+K di `PaletteComandiDialog`). Nessun tipo `SidebarItem` da convertire.
2. **Vincoli del progetto.** Solo componenti Material (`mat-icon`, `matTooltip`) e colori dal tema
   (`--mat-sys-*`, sfumature con `color-mix`): lo sfondo segue il colore del marchio del cliente; niente
   esadecimali, font Titillium Web né icone SVG proprie.
3. **Stato.** `LayoutService` ha ora `DisposizioneMenu = 'laterale' | 'superiore' | 'pannello'` e
   `StatoPannello = 'aperto' | 'ridotto' | 'chiuso'` (derivato da `ridotto` e da un nuovo `chiuso`). Stessa chiave
   `civil-beefy.layout`: i valori già salvati restano validi, quelli ignoti tornano a «laterale».
4. **Sul telefono** la disposizione non vale: il menu resta a scomparsa, come per le altre.

## Conseguenze
- Il selettore «Layout» ha tre scelte. La voce attiva è una «goccia» chiara che scorre fino alla voce
  scelta (due bordi con molle diverse, ferma con `prefers-reduced-motion`) e si raccorda alla barra chiara
  sul **bordo sinistro**, che riporta il nome del gruppo. Etichette, sottomenu e larghezza si animano tra i
  tre stati. Il logo (`app-logo` con `soloSimbolo`) chiude il pannello nel pulsante tondo e lo riapre.
- I sottomenu hanno una linea verticale con un puntino per voce; quello della pagina attiva si accende
  (giallo del marchio, come riempimento). La voce cliccata si accende **subito**, senza attendere la fine
  della navigazione (torna all'indirizzo vero a navigazione finita, annullata o fallita), e un gruppo toccato
  richiama la goccia anche prima di scegliere una pagina: l'interfaccia risponde al clic, non al caricamento
  della rotta.
- Non sono stati riportati l'effetto «dock» e il pulsante primario («Nuovo») della libreria.
- Prima di rivendere o distribuire il codice della libreria originale va chiarita la licenza con chi l'ha
  condivisa (non c'è un file di licenza); qui è riusato solo lo schema, il codice è nuovo.
- Nessun dato nuovo: `/privacy` e `docs/privacy-gdpr.md` descrivono la stessa chiave con la nuova scelta.
