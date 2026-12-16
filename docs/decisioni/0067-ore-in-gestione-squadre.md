# ADR 0067 — Le ore del giorno si segnano in «Gestione squadre»

- **Stato**: accettata (voce 1.12r della roadmap; decisioni di Jorge del 16/12/2026 sul prototipo
  `docs/proposte/gestione-squadre-ore.html`)
- **Data**: 2026-12-16

## Contesto
Con 1.12b-c le ore del giorno avevano tre pagine: «Le mie ore» per l'operaio (con i compiti della lista da fare e le
foto della lavorazione), «La mia squadra» per il caposquadra e «Personale della ditta» per il capocantiere. Con 1.12q
la squadra è diventata il caposquadra con le persone assegnate a lui, gestita in «Gestione squadre». In prova Jorge ha
chiesto di vedere le ore lì, persona per persona dentro la squadra, come nella Beta, e di far entrare nella pagina
anche gli operai.

## Decisione
1. **Una pagina sola**: «Gestione squadre» (`/maestranze/squadre`) sostituisce «Le mie ore», «La mia squadra» e
   «Personale della ditta». Le vecchie rotte portano lì. «Subappalto e cottimo» resta una pagina a sé.
2. **Chi vede cosa**, deciso dai permessi che esistono già (nessun permesso nuovo):
   - chi ha `maestranze-elenco:view` (il capocantiere) vede tutte le squadre del cantiere e le persone senza squadra;
     con `maestranze-personale` vede, corregge e conferma le ore della ditta, anche di chi non è in squadra, e le
     esporta in Excel;
   - chi ha `maestranze-squadra` e guida oggi una squadra (il caposquadra) vede la sua squadra e scrive e invia le ore
     di ognuno, come prima in «La mia squadra»;
   - gli altri con `maestranze-ore` (l'operaio) vedono la propria squadra di oggi: la propria riga da compilare e
     inviare, dei compagni solo il nome. Senza squadra vedono solo la propria riga.
   La rotta e la voce di menu ammettono uno qualunque di `maestranze-elenco`, `-ore`, `-squadra`, `-personale`
   (`view`); `permissionGuard` accetta più permessi in alternativa e la voce di menu ha `ancheCon`. Nell'editor dei
   ruoli i tre permessi delle ore si chiamano «Gestione squadre, le mie ore / ore della squadra / ore della ditta».
3. **API**: `GET /api/work-hours/mine` restituisce anche, tra le persone, i compagni della squadra di oggi, senza le
   loro ore (nessun costo, come tutte le letture delle ore). Il resto è invariato: `/team` per il caposquadra,
   `?siteId=` per il capocantiere, `PUT /api/work-hours/{id}` con `role`.
4. **Riga della persona**: ore con − e +, cassa integrazione con il motivo, stato a parole («Non inviate», «Inviate,
   da confermare», «Diverse da quelle inviate», «Confermate») e azione; sotto, a richiesta, lavorazione svolta e foto
   della lavorazione (finestra a parte, perché l'elenco degli allegati è uno per pagina). Il capocantiere parte dalle
   ore inviate; quello che cambia si salva dopo un attimo ed è in giallo se diverso; «Conferma» per la persona,
   «Conferma la squadra» per tutte quelle con ore, «Modifica» riapre una riga confermata.
5. **Compiti**: i compiti del giorno della lista da fare, prima in cima a «Le mie ore», stanno sopra la squadra per
   l'operaio e il caposquadra (componente `compiti-del-giorno`). Il capocantiere li gestisce in «Lista da fare».
6. **Tolti**: il riepilogo degli ultimi sette giorni di «Le mie ore» e la vista della settimana di «Personale della
   ditta». L'esportazione in Excel è del giorno scelto.

## Conseguenze
- Gli operai entrano in una pagina che prima era solo del capocantiere: la protezione resta nel backend (le letture
  dell'operaio non contengono le ore degli altri, le scritture sono quelle di 1.12b-c).
- Le notifiche e la dashboard che portavano a «Le mie ore» o a «Personale della ditta» portano a «Gestione squadre».
- Il caposquadra che non guida una squadra il giorno scelto vede solo la propria riga.
- La vista del capocantiere richiede `maestranze-elenco:view`, perché le squadre si leggono dall'elenco personale: un
  ruolo personalizzato con `maestranze-personale` ma senza `maestranze-elenco` vede solo le proprie ore. I modelli di
  ruolo danno i due permessi insieme (area coordinamento).
