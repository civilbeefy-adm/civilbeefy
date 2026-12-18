# ADR 0068 — Elenco unico con dettaglio nel pannello laterale

- **Stato**: accettata (voce 4.6a della roadmap; revisione UI/UX del 18/12/2026, problemi A3, A4, M4)
- **Data**: 2026-12-18

## Contesto
Le pagine-elenco seguivano due modelli: `mat-table` in 17 file, griglie `role="list"` in 9, con comportamenti diversi
per tastiera, ordinamento, selezione e lettori di schermo (A4). Il dettaglio si apriva in finestre modali grandi
quanto pagine (`attrezzatura.dialog.ts`, `persona.dialog.ts`, `documento.dialog.ts`, `sal.dialog.ts`): per
confrontare due mezzi o correggerne dieci si apriva e chiudeva una finestra ogni volta, e il dettaglio non aveva un
indirizzo da condividere (A3). Tutte le pagine erano larghe al massimo 1200 px, anche le tabelle a 6-8 colonne (M4).
Il prototipo `design-proposals/elenco-attrezzature-v1.html` mostra la forma voluta.

## Decisione
1. **Un componente condiviso**, `app-elenco` (`apps/web/src/app/shared/elenco/elenco.component.ts`): `mat-table` con
   `MatSort`, filtri a chip con i conteggi, ricerca («/» ci porta da qualunque punto della pagina che non sia un campo),
   densità comoda o compatta, selezione multipla (`SelectionModel` del CDK) con le azioni di gruppo che la pagina
   proietta (`[azioniGruppo]`), scheletro di caricamento e stato «nessuna riga corrisponde». Le celle le scrive la pagina
   con `<ng-template appCella="chiave">`: il componente non conosce il dominio.
2. **Tastiera**: una sola riga raggiungibile con Tab (roving tabindex); ↑ ↓ Inizio Fine spostano il focus, Invio apre il
   dettaglio e ci porta il focus, Spazio seleziona. Con il dettaglio aperto le frecce lo fanno seguire alla riga.
3. **Il dettaglio è un pannello laterale con una rotta figlia**, non una finestra: `mat-drawer position="end"` e
   `/<pagina>/:id`. L'indirizzo è la fonte di verità: si copia, si riapre, «Indietro» lo chiude. Mentre il pannello è
   aperto, passare a un'altra riga sostituisce l'indirizzo invece di aggiungerne uno per riga. La rotta figlia non ha
   componente (`children: [{ path: ':id', children: [] }]`): la pagina legge l'id e disegna il pannello, così dati e
   azioni restano in un solo posto. Esc o la ✕ chiudono il pannello e riportano il focus sulla riga.
4. **Spazio**: oltre i 1200 px di finestra il pannello affianca l'elenco, che nasconde le colonne `secondaria` (le
   mostra il dettaglio); sotto i 1200 px lo copre, con lo sfondo. Sul telefono la tabella diventa un elenco di schede
   a due righe, senza etichette di colonna, selezione né densità.
5. **Larghezza**: le pagine-elenco usano `.page.largo`, fluida fino a 1600 px; le pagine di lettura e i moduli restano
   a 1200 px.
6. **La scheda resta una**: il contenuto della vecchia finestra diventa un componente (`AttrezzaturaScheda`) con input
   e output, usato dal pannello e, finché servono, dalla finestra (nuove attrezzature, inventario, noleggi). Le scritture
   restano della pagina, dalla outbox; «Togli dall'inventario» resta immediato con «Annulla» (voce 4.2a).
7. **Migrazione una pagina alla volta**: prima il Parco attrezzature (4.6a); poi personale, materiali e DDT, cantieri
   (4.6b-d). La scheda cantiere resta una pagina: è un'area di lavoro, non un dettaglio. Oltre ~200 righe si valuterà
   `cdk-virtual-scroll-viewport`.

## Conseguenze
- Le pagine nuove non scelgono più da capo come fare un elenco: partono da `app-elenco`.
- La densità scelta non si ricorda tra una visita e l'altra: tenerla richiederebbe un nuovo archivio nel browser, da
  dichiarare nella pagina della privacy. Si deciderà se serve.
- Il contenitore del pannello ha l'altezza della finestra meno la barra superiore (64 + 3 px, 56 + 3 sotto i 600 px):
  se la barra cambia altezza, vanno aggiornati anche `attrezzature.page.ts`, `personale.page.ts` (4.6b) e
  `ddt.page.ts` (4.6c).
- La scheda del DDT (4.6c) si discosta dal punto 6 in due cose: legge da sé DDT, foto e voci WBS e salva con
  `DdtService` (è un'area di lavoro con foto e lettura IA, e la usano anche la finestra di «DDT senza foto» e la
  pagina dei DDT caricati), e non ha un modo «lettura»: è sempre modificabile, e `inModifica()` confronta i campi
  con l'ultima lettura o salvataggio. Il pannello è largo 600 px invece di 460 per foto e righe.
- Transizioni di navigazione (voce 4.10): il router usa `withViewTransitions()` (`app.config.ts`); barra superiore,
  menu laterale/orizzontale e barra in basso hanno un `view-transition-name` in `styles.scss`, così restano ferme e sfuma
  solo il contenuto. Con `prefers-reduced-motion` la transizione si salta (`skipTransition`); dove il browser non le
  supporta si naviga come prima.
- Nessun cambiamento all'API né al database.
