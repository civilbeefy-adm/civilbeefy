# Modulo Attrezzature

> Stato: **confermata da Alex** ([ADR 0046](../decisioni/0046-attrezzature-e-materiale-usato.md)); da rivedere con Jorge (scritta da Alex con Claude). Voce **1.16** di
> [roadmap.md](../roadmap.md), divisa in parti: **1.16a** parco di proprietà, inventario di cantiere, noleggi e
> acquisti; **1.16b** segnalazioni, manutenzioni e interventi con notifiche; **1.16c** ore delle macchine (registro e rapportino);
> **1.16d** registro gasolio; **1.16f–1.16m** decisioni del 16/12/2026 (punti 19–26, import da Excel compreso; tutte fatte); poi 1.16e fatture di manutenzione (con Fornitori). Fonte: Beta di Alex (modulo
> `att`) e il suo documento di specifica (`Jorge.md`, §5.5, §8, regole 3 e 4).

**Scopo.** L'impresa tiene in un solo elenco tutte le attrezzature e i mezzi: quelli di proprietà (il «parco»),
quelli a noleggio e quelli comprati per un cantiere. Ogni cantiere vede cosa ha in carico; il capocantiere carica e
rilascia i mezzi del parco, registra noleggi e acquisti, e riceve le segnalazioni di guasti e manutenzioni dagli
operai, che chiude con l'esito dell'intervento. Tutto funziona anche senza rete.

## Entità e campi
Tabella `equipment` (**V21**, RLS, colonne di sincronizzazione): `name`, `category` (testo libero, la tendina propone
quelle già usate), `origin` (`owned` proprietà / `rented` noleggio / `purchased` acquisto per un cantiere),
`detailed` (attrezzatura «importante» con scheda completa; altrimenti riga semplice a quantità), `serial` (targa o
matricola), `brand_model`, `quantity` (≥ 1; le righe con scheda hanno quantità 1), `hourly_cost` (servirà alle ore
1.16c), `condition` (`ok` / `fault` guasto / `maintenance` in manutenzione), scadenze `inspection_due` (revisione),
`insurance_due`, `maintenance_due`; per noleggio: `supplier`, `rental_from`, `rental_to` (scadenza), `rental_rate`,
`rental_rate_unit` (`day` / `week` / `month`; `week` dalla voce 1.16f, V42), `returned_on`; per acquisto: `supplier`, `purchase_date`, `purchase_price`;
vendita: `sold_on`, `sale_price`, `sale_note`; `site_id` (cantiere del noleggio o dell'acquisto), `notes`.

Tabella `equipment_assignments` (**V21**): quanto di un'attrezzatura **di proprietà** sta su ogni cantiere
(`equipment_id`, `site_id`, `quantity`, unica per attrezzatura e cantiere). La somma non supera `quantity`: una
quantità caricata su un cantiere non è disponibile per gli altri (es. 25 puntelli qui, 15 altrove). Un mezzo con
scheda sta su un solo cantiere alla volta.

Tabella `equipment_hours` (**V30**, ore delle macchine, 1.16c): `equipment_id`, `site_id`, `work_date`, `hours` (da
più di 0 a 24), `source` (`report` dal rapportino / `register` dal registro), `notes`. **Una sola riga per mezzo e
giorno** (indice unico parziale): rapportino e registro scrivono la stessa riga, quindi le ore non si contano due volte;
un secondo invio per lo stesso mezzo e giorno (anche con un altro id, da un altro dispositivo) sostituisce le ore.

Tabelle del **registro gasolio** (**V35**, 1.16d). `fuel_tanks` (cisterne): `site_id`, `name`, `capacity_liters`
(> 0), `notes`. `fuel_movements`: `tank_id`, `site_id` (della cisterna), `kind` (`load` carico di gasolio comprato /
`refuel` rifornimento di un mezzo dalla cisterna), `movement_date`, `liters` (> 0); per il rifornimento `equipment_id`
(obbligatorio) e `hour_meter` (lettura del contaore, facoltativa); per il carico `supplier` e `unit_price` (prezzo al
litro). La **giacenza** non si salva: è carichi meno rifornimenti. Il server la tiene tra 0 e la capacità (cisterna
bloccata durante il controllo): un rifornimento non supera il gasolio in cisterna, un carico non la fa traboccare, un
carico già dato ai mezzi non si riduce né si cancella, la capacità non scende sotto la giacenza, una cisterna con
movimenti non si toglie. Cisterna e tipo di un movimento non cambiano dopo la creazione.
**Travaso** (**V48**, 1.16i): `kind = 'transfer'` con `target_tank_id`, la cisterna di arrivo (stesso cantiere, diversa
da quella di partenza, non cambia dopo la creazione). Un solo movimento: toglie i litri da `tank_id` e li aggiunge a
`target_tank_id`; il server blocca le due cisterne sempre nello stesso ordine e controlla la giacenza di tutte e due
(partenza non sotto zero, arrivo non oltre la capacità, anche quando si corregge o si cancella il travaso). Niente
mezzo, prezzo né fornitore: il gasolio resta sul cantiere e non entra di nuovo nei costi (contano solo i carichi).
Una cisterna che ha ricevuto un travaso non si toglie; la notifica di riserva vale per tutte e due.

Tabella `equipment_reports` (**V22**, segnalazioni): `equipment_id`, `site_id`, `kind` (`fault` guasto /
`maintenance` manutenzione da fare / `request` intervento da richiedere), `description`, foto (allegati,
`entityType = equipment_reports`), `status` (`open` / `taken` presa in carico / `closed`), `reported_by`,
`taken_by`, `closed_by`, `closed_at`, `outcome` (esito), `cost`, `condition_after`. Aprire una segnalazione di
guasto mette il mezzo in `fault`; chiuderla registra l'intervento nella storia del mezzo e ne aggiorna lo stato.

## Ruoli e permessi
Nessun permesso nuovo: le voci esistono già in `VociMenu` (`attrezzature-parco`, `-inventario`, `-noleggi`,
`-segnalazioni`, più `-ore` e `-gasolio` per le voci successive).
- **Parco di proprietà**: lo modifica solo chi ha `attrezzature-parco:edit` (modelli Manager e Proprietà).
- **Inventario di cantiere**: carica e rilascia dal parco (`attrezzature-inventario:edit`, Capocantiere e superiori),
  ambito «assegnati» come per i cantieri.
- **Noleggi e acquisti**: registra, prolunga, restituisce (`attrezzature-noleggi:edit`). I **costi** (tariffa,
  prezzo, costo orario) li vede chi ha `attrezzature-noleggi:view` (Proprietà, Manager, Amministrativo,
  Capocantiere); Operaio e Caposquadra no.
- **Ore delle macchine** (1.16c): le segna chi ha `attrezzature-ore:edit` (registro: Manager, Capocantiere e, con la
  versione 6 del modello, il Caposquadra) o chi compila il rapportino (`rapportini-giorno:edit`), sui cantieri del suo
  ambito, solo per i mezzi con scheda presenti sul cantiere. Operaio e Caposquadra le consultano. Le ore non mostrano
  costi: il costo lo calcola la Contabilità.
- **Registro gasolio** (1.16d, decisioni di Alex del 14/12/2026): carichi e rifornimenti li registrano **tutti i ruoli di
  cantiere** (`attrezzature-gasolio:edit`: Manager, Capocantiere e, con nuove versioni dei modelli, Caposquadra v7 e
  Operaio v6), sui cantieri del loro ambito, solo verso i mezzi con scheda presenti sul cantiere (stessa regola delle
  ore). Il **prezzo al litro** lo inseriscono solo **Amministrativo e Manager** (permesso nuovo `fuel:price`, modelli
  Manager v7, Amministrativo v7, Proprietà v5): chi non ce l'ha manda i litri e il prezzo che invia viene ignorato;
  l'Amministrativo (che ha `attrezzature-gasolio:view` e `fuel:price`, non `:edit`) corregge litri, prezzo e fornitore
  dei carichi già registrati e può cancellarli, ma non registra carichi nuovi né rifornimenti. Un carico che **ha già il
  prezzo** lo correggono (litri e data) o cancellano solo **Amministrativo, Manager e Capocantiere** (risposta di Alex
  del 15/12/2026): chi ha `fuel:price` oppure il permesso nuovo `fuel:correct` (modello Capocantiere v7), che non
  permette di inserire il prezzo; Caposquadra e Operaio ricevono un rifiuto dal server. Le **cisterne** le aggiunge e toglie chi tiene l'inventario del cantiere
  (`attrezzature-inventario:edit`, Capocantiere e superiori). Prezzi e fornitori li vede chi ha `fuel:price` o vede i
  costi delle attrezzature (anche il Capocantiere). Il costo **litri × prezzo dei carichi** entra nei costi industriali
  del cantiere (categoria «equipment», righe `fuel`); i rifornimenti non costano di nuovo; un carico senza prezzo
  compare negli avvisi.
- **Segnalazioni**: chi ha `attrezzature-segnalazioni:edit` le prende in carico e le chiude. Operaio e Caposquadra
  possono **aprirle** dal telefono: nuova versione dei loro modelli di ruolo con `attrezzature-segnalazioni:view`
  (nel codice non c'è un endpoint separato: `PUT /api/equipment-reports/{id}` è aperto a chi ha `:view`, che può
  aprire e correggere la propria segnalazione finché è aperta; presa in carico e chiusura solo con `:edit`).

## Schermate
- **Parco di proprietà** (PC): filtri Tutte / Disponibili / In questo cantiere / In altri cantieri / Con scadenze /
  Guaste, ricerca, categorie; scheda del mezzo con scadenze, dove si trova, storia degli interventi; «Aggiungi»,
  «Carica su un cantiere» con quantità, «Rilascia», «Segna come venduta», «Togli dall'inventario».
  **Dalla voce 4.6a (ADR 0068)** l'elenco è il componente condiviso `app-elenco`: colonne ordinabili, filtri a chip
  con i conteggi, ricerca con «/», densità comoda o compatta, selezione con «Esporta in Excel» delle righe scelte,
  larghezza fino a 1600 px. La scheda del mezzo si apre nel **pannello laterale** con l'indirizzo
  `/attrezzature/parco/:id` (si copia e si riapre); ↑ ↓ fanno seguire il pannello alla riga, Esc lo chiude.
  «Aggiungi al parco» apre ancora la finestra; Inventario e Noleggi usano lo stesso elenco ma aprono la finestra.
- **Inventario di cantiere** (PC e telefono): cosa c'è sul cantiere scelto, di proprietà, a noleggio e acquistato.
- **Noleggi e acquisti**: date, fornitore, scadenza con etichetta «Scade tra N giorni» / «Scaduto», «Prolunga»,
  «Segna come restituita».
- **Ore attrezzature** (registro, 1.16c): cantiere e settimana, griglia mezzi × giorni con i totali per riga e per
  giorno; cella vuota o 0 = toglie le ore di quel giorno. Nel **rapportino del giorno** la sezione «Mezzi presenti»:
  «Aggiungi il mezzo» con le ore, ore modificabili, «Togli»; mostra se le ore vengono dal registro.
- **Registro gasolio** (1.16d): per cantiere, le cisterne disegnate con il livello che sale e scende, la tacca del 20%
  e l'etichetta «Sotto il 20%: da ricaricare» (avviso solo nella pagina, come nella Beta); «Rifornisci un mezzo»
  (mezzo, data, litri, contaore) e «Carico» (data, litri, prezzo e fornitore per chi li inserisce) con il limite
  mostrato nel campo; elenco dei movimenti; tabella «Consumo dei mezzi» con litri dati e **consumo medio** in l/h dal
  contaore, escluso il primo rifornimento; «Esporta in Excel» (.xlsx con i fogli Movimenti e Consumi, prezzi solo per
  chi li vede).
- **Segnalazioni**: «Da gestire» / «Chiuse»; sul telefono «Segnala un problema» con foto; «Prendi in carico»,
  «Chiudi con intervento» (esito, costo, stato del mezzo).

## Offline
Tabelle Dexie `equipment` (con i carichi sui cantieri dentro a ogni riga, `assignments`) e `equipment_reports`
(`version(10)`), `equipment_hours` (`version(15)`, indice `[siteId+workDate]`), `fuel_tanks` e `fuel_movements`
(`version(17)`, per cantiere; offline la giacenza si ricalcola dai movimenti), cancellate all'uscita con tutte le altre; non c'è una tabella locale `equipment_assignments`: il
carico è una scrittura in outbox su `/api/equipment-assignments` (solo `PUT`, quantità 0 = rilascia). Le scritture
passano dalla outbox con `PUT`/`DELETE` idempotenti su attrezzature e segnalazioni. La regola «non oltre la quantità» la ricontrolla il server:
se due cantieri caricano offline lo stesso mezzo, il secondo invio è rifiutato e compare tra i conflitti.

## Domande aperte (con la scelta fatta in attesa di risposta)
Risposte di Alex del 10/12/2026:
1. Parco modificato solo da Manager e Proprietà; il capocantiere carica e rilascia sul suo cantiere. **Sì.**
2. Quantità divisibili tra cantieri; un mezzo con scheda su un solo cantiere. **Sì.**
3. Scadenze: revisione, assicurazione, prossima manutenzione (date). **Sì.**
4. Noleggio con tariffa al giorno o al mese, fine noleggio, «Prolunga», «Restituito». **Sì.**
5. Costi visibili a Proprietà, Manager, Amministrativo **e anche al Capocantiere**.
6. Scadenze come etichetta nelle pagine; notifiche automatiche più avanti. **Sì.**
7. Operaio e Caposquadra aprono segnalazioni dal telefono con foto. **Sì.**
8. Notifica al responsabile del cantiere e ai capocantiere del cantiere. **Sì.**
9. Prendono in carico e chiudono con esito e costo il capocantiere **e il Manager**; aperta = mezzo guasto.
10. Venduto o eliminato resta nello storico. **Sì.**
11. Materiale: solo ciò che c'è nella Beta → materiale usato e giacenza (1.14c); niente magazzino centrale.
12. Materiale usato da operaio e caposquadra con voce WBS; correggono capocantiere **e Manager**.

Decisioni di Alex del 14/12/2026 sulle ore delle macchine (1.16c):
13. Le ore si segnano **sia nel rapportino** (capocantiere; il caposquadra dal registro) **sia nel registro** delle
    Attrezzature; il totale per mezzo e giorno è unico (niente doppi conteggi). **Fatto.**
14. Il costo ore × `hourly_cost` entra nei costi del cantiere **solo per i mezzi di proprietà**; i noleggi restano a
    canone giornaliero o mensile. **Fatto** (`CostiIndustrialiService`, categoria «equipment», righe `hours`).
15. Periodi a cavallo di settimane o mesi: pesi frazionari del prototipo.

Scelte provvisorie (le più semplici, da confermare):
- **P1. Pesi frazionari**: le ore si salvano giorno per giorno, quindi un periodo a cavallo si calcola esatto sommando
  i giorni dentro il periodo: i pesi frazionari del prototipo (pensati per ore settimanali o mensili) non servono.
- **P2. Stesso mezzo e giorno da due persone**: vale l'ultimo invio (sostituisce le ore, non le somma).
- **P3. Solo mezzi con scheda**: niente ore per le righe a quantità (puntelli, casseri).
- **P4. Caposquadra**: il rapportino del giorno non lo vede (versione 4 del modello); segna le ore dal registro
  «Ore attrezzature» (permesso `attrezzature-ore:edit`, versione 6 del modello Caposquadra).

Decisioni di Alex del 14/12/2026 sul registro gasolio (1.16d):
16. Prima versione **completa come la Beta**: cisterne, carichi, rifornimenti vincolati a giacenza e capacità, avviso
    sotto il 20%, consumo medio per mezzo escluso il primo rifornimento, export xlsx. **Fatto.**
17. Carichi, rifornimenti e litri li registrano **tutti i ruoli di cantiere**. **Fatto.**
18. Il prezzo al litro lo inseriscono **solo Amministrativo e Manager**; litri × prezzo entra nei costi del cantiere.
    **Fatto.**

Decisioni definitive del registro gasolio (risposte di Alex del 15/12/2026, scelte A di G1–G3 confermate, G6 ampliata):
- **G1. Chi vede i prezzi**: come il resto delle Attrezzature, anche il Capocantiere (chi vede i costi); Operaio e
  Caposquadra no.
- **G2. Consumo medio**: litri dati dopo il primo rifornimento con lettura del **contaore**, fino all'ultimo con
  lettura (compresi quelli senza lettura in mezzo), diviso le ore tra le due letture (metodo «pieno su pieno»); senza almeno due letture il consumo resta «—». Calcolato sui
  movimenti del cantiere scelto.
- **G3. Chi aggiunge le cisterne**: chi tiene l'inventario del cantiere (Capocantiere, Manager, Proprietà).
- **G4. Giacenza**: una sola giacenza attuale (non per data): un rifornimento registrato in ritardo con una data
  vecchia si controlla sul gasolio che c'è oggi.
- **G5. Mezzi di subappaltatori e cottimisti**: per ora non si riforniscono (arriveranno con la 1.12g, spostata in
  Attrezzature).
- **G6. Carichi con il prezzo**: una volta che l'Amministrativo o il Manager ha messo il prezzo, il carico lo
  correggono (litri e data) o lo cancellano **Amministrativo, Manager e Capocantiere** (`fuel:price` o `fuel:correct`),
  perché cambierebbe il costo del cantiere; il Capocantiere non tocca il prezzo.
- **G7. Avviso di riserva**: l'avviso sotto il 20% resta nella pagina e in più i **capocantiere del cantiere** (il
  responsabile del cantiere e chi oggi ci lavora con il ruolo Capocantiere) ricevono una **notifica nell'app** (tipo
  `fuel.tank.low`, link al Registro gasolio). Arriva una sola volta, quando un movimento (o una capacità più grande)
  porta la cisterna da almeno il 20% a sotto; finché resta sotto non ne arrivano altre, e ne arriva una nuova solo dopo
  che è risalita almeno al 20%. Non serve una colonna nel database: si confronta la giacenza prima e dopo, con la
  cisterna bloccata.

Decisioni di Alex del 16/12/2026 (da costruire; dove cambiano una regola già fatta, vale questa):
19. **Ore a settimana o al mese**: per ogni cantiere si sceglie come segnare le ore (ogni giorno, a settimana, al mese).
    Con «a settimana» o «al mese» si scrive il totale e l'app lo divide in parti uguali sui giorni lavorativi del
    periodo, salvando le ore giorno per giorno (una riga per mezzo e giorno, come oggi): ogni rapportino mostra le ore
    di quel giorno.
    **Fatto (voce 1.16l, 19/12/2026)**: in cima a «Ore attrezzature» la scelta «Ogni giorno», «A settimana», «Al
    mese», salvata per cantiere (`equipment_hours_settings`, V50). Scelte di Alex del 19/12/2026: la cambia **chi
    conferma le ore** (Capocantiere, Manager, Proprietà; gli altri la vedono scritta); il totale si divide **a quarti
    d'ora con i quarti in più sui primi giorni** (31 ore su 5 giorni → 6,25 · 6,25 · 6,25 · 6,25 · 6); il totale
    **riscrive tutto il periodo**: la casella parte dalla somma delle ore già segnate (anche dal rapportino) e il nuovo
    totale le sostituisce tutte, togliendo quelle dei giorni non lavorativi. I giorni lavorativi sono quelli del
    calendario del cantiere (Gantt, voce 1.10c), che arriva con l'impostazione e resta sul dispositivo per l'uso senza
    rete. Le ore del caposquadra restano una proposta da confermare (punto 20); il caposquadra non può togliere con un
    totale nuovo ore già confermate. Al mese la pagina va avanti e indietro di un mese.
20. **Ore del caposquadra sempre da approvare**: le ore scritte dal caposquadra sono una **proposta** («In attesa di
    conferma») e contano, anche nei costi, solo dopo l'approvazione del capocantiere. Sostituisce P4 per la parte
    «il caposquadra segna le ore dal registro» e P2 per le ore del caposquadra.
    **Fatta (voce 1.16g, 18/12/2026)**: ogni riga di ore ha le ore scritte (`hours`, l'ultimo invio) e le **ore
    confermate** (`approved_hours`, migrazione V43). Chi ha il permesso nuovo `equipment-hours:approve` (Capocantiere,
    Manager e Proprietà nei ruoli standard) scrive ore già confermate; il caposquadra scrive una proposta «In attesa di
    conferma». Il capocantiere la **conferma** (pulsante «Conferma» o «Conferma tutte» nel registro «Ore attrezzature»,
    «Conferma» nel rapportino) o la **corregge** scrivendo le ore giuste, che valgono come confermate. Nei costi
    industriali, nel totale e nel costo del rapportino contano solo le ore confermate; se il caposquadra propone una
    correzione su ore già confermate, finché il capocantiere non decide resta valido il valore confermato. Il
    caposquadra ritira una sua proposta mai confermata, ma non cancella ore confermate (le toglie il capocantiere).
    Le ore segnate prima di questa voce restano confermate.
21. **Travaso** tra due cisterne dello stesso cantiere: aggiorna i litri di tutte e due, con gli stessi limiti di
    giacenza e capacità; compare nell'export Excel.
    **Fatto (voce 1.16i, 19/12/2026)**: su ogni cisterna, quando sul cantiere ce ne sono almeno due, il pulsante
    «Travasa» apre «Travasa in un'altra cisterna» (dalla cisterna, alla cisterna, data, litri, note) con il limite
    mostrato nel campo (il minore tra il gasolio in partenza e lo spazio in arrivo). Lo registra chi registra carichi
    e rifornimenti (`attrezzature-gasolio:edit`); l'Amministrativo, che ha solo i prezzi, no. Nell'elenco dei
    movimenti è «Travaso · A → B»; nell'export Excel tipo «Travaso» e cisterna «A → B».
22. **Import da Excel** delle attrezzature entra nelle prove di fine dicembre: una riga con una matricola già presente
    aggiorna il mezzo invece di duplicarlo. Le fatture di manutenzione restano con Fornitori.
    **Fatta (voce 1.16h, 18/12/2026)**: nel «Parco di proprietà» il pulsante «Excel» esporta le attrezzature mostrate
    (il costo orario solo per chi vede i costi) e, per chi ha `attrezzature-parco:edit`, «Importa da Excel» (.xlsx o
    .csv) con «Scarica il modello» e un'anteprima riga per riga: nuova, da aggiornare, invariata o scartata con il
    motivo. Colonne: Nome (obbligatoria), Categoria, Matricola o targa, Marca e modello, Quantità, Con scheda, Costo
    orario, Stato, scadenze di revisione, assicurazione e manutenzione, Note. Un'attrezzatura già nel parco si
    riconosce dalla **matricola o targa** (senza spazi, trattini né maiuscole) e, senza matricola, dal **nome**; una
    matricola nuova si aggiunge all'unica omonima che non ne ha. Le celle vuote non cancellano nulla. Scartate: una
    matricola di un noleggio, di un acquisto o di un mezzo venduto; più omonime senza matricola; la stessa
    attrezzatura due volte nel file; una quantità sotto quella caricata sui cantieri; «Con scheda» con quantità oltre 1.
    **Scelte provvisorie**: l'import riguarda solo il parco di proprietà (noleggi e acquisti hanno cantiere, fornitore
    e tariffa e restano da inserire a mano); un'attrezzatura nuova con la matricola ha la sua scheda, senza è una riga a
    quantità. Le scritture passano dalla outbox come le modifiche a mano: nessun endpoint nuovo. La finestra d'anteprima
    è la stessa dell'import del personale (1.12i), ora in comune.
23. **Impegni in conflitto senza rete**: vale il primo arrivato; l'altro riceve un avviso e il suo carico resta «da
    rivedere» (oggi viene solo rifiutato e compare tra i conflitti).
    **Fatto (voce 1.16m, 19/12/2026)**: il server risponde al secondo carico con un 409 «già impegnato» (`type`
    `urn:civil-beefy:gia-impegnato`, motivo nel `detail`, es. «Escavatore è già tutta su altri cantieri»). Sul telefono
    di chi l'ha fatto il carico non riparte da solo: arriva l'avviso, il mezzo non risulta più sul suo cantiere e in
    cima all'Inventario compare «Da rivedere · Escavatore» con **Riprova** (se nel frattempo il mezzo si è liberato) e
    **Rinuncia**; le stesse scelte stanno nella finestra «Modifiche da rivedere» dell'indicatore di sincronizzazione.
    **Scelta di Alex del 19/12/2026**: il carico da rivedere resta **solo sul dispositivo di chi l'ha fatto**, senza
    tabelle né notifiche sul server (ufficio e manager non lo vedono).
24. **Notifiche**: segnalazioni aperte e ore da approvare si vedono con il numero in cerchio rosso.
    **Fatta (voce 1.16g)**: numero rosso sulla voce «Ore attrezzature» (ore in attesa di conferma sui cantieri del
    proprio ambito, per chi le conferma) e sulla voce «Segnalazioni» (segnalazioni **nuove**, non ancora prese in
    carico, per chi le gestisce con `attrezzature-segnalazioni:edit`: risposta di Alex del 18/12/2026, «solo quelle
    nuove»); si aggiorna ogni minuto e dopo una conferma o una presa in carico.
25. **Costi e capocantiere**: il capocantiere vede i costi delle attrezzature **nei rapportini**, ma **non i costi
    industriali** del cantiere (Contabilità). Manager, Amministrativo e Proprietà vedono tutto.
    **Fatta (voce 1.16f)**: nel rapportino, sezione «Mezzi presenti», chi vede i costi delle attrezzature vede il costo
    del giorno di ogni mezzo (proprietà: ore × costo orario; noleggio: quota del giorno lavorativo) e il totale; i
    costi industriali restano solo alla direzione (`contabilita-costi:view`, area Direzione, che il capocantiere non ha).
26. **Noleggi a costo giornaliero** (precisa la decisione 14): il costo di un mezzo a noleggio è quello che l'azienda
    paga, **indipendente dalle ore lavorate** (2 ore o 8 costano uguale). La tariffa si riporta a un costo per giorno
    lavorativo e si conta per ogni giorno lavorativo del noleggio, fino alla restituzione:
    - noleggio **mensile**: tariffa ÷ giorni lavorativi del mese;
    - noleggio **settimanale**: tariffa ÷ giorni lavorativi della settimana;
    - noleggio **giornaliero**: la tariffa stessa.
    Le ore del mezzo a noleggio si segnano comunque (rapportino e registro), ma non cambiano il costo.
    **Fatta (voce 1.16f, 17/12/2026)**: i giorni lavorativi sono quelli del **calendario del cantiere** (Gantt: giorni
    della settimana, festività nazionali, chiusure); un mese o una settimana interi costano sempre la tariffa piena; un
    mese o una settimana tutti chiusi si contano a giorni di calendario, perché il noleggio si paga lo stesso; un
    sabato con ore segnate non aggiunge costo («il totale è sempre mensile», risposta di Alex del 17/12/2026). Tariffa
    anche **a settimana** (lunedì-domenica). Stessa regola nei costi industriali, nei costi della Dashboard, nel
    maturato della pagina Noleggi e nel rapportino (`CostoNoleggio` nell'API, `costoNoleggio` nel frontend).

In sospeso (Alex ci sta pensando, non si costruisce): **impegnare un mezzo dalla Lista da fare per un periodo**.
L'idea che oggi lo convince di più è il **rapportino del giorno dopo**: il capocantiere prepara materiali, mezzi,
attrezzature e personale del giorno successivo e, una volta inviato, gli operai ricevono una notifica e vedono cosa
devono fare. La Lista da fare resterebbe un promemoria del capocantiere, che può comunque mandare compiti specifici al
personale.

## Fuori scopo (per ora)
Fatture di manutenzione
lette con IA (1.16e, con Fornitori; l'import da Excel è entrato nelle prove, decisione 22), avvisi di scadenza via email. **Mezzi di subappaltatori e cottimisti** con le
loro ore (voce 1.12g): Alex ha deciso il 14/12/2026 che stanno qui in Attrezzature e non in Maestranze; vanno
progettati in questa scheda (domande da fare ad Alex) prima del codice.

## Fatto quando
1.16a: migrazione V21 con RLS, test (isolamento tra aziende, `DELETE` ripetuto, quantità non superata, cantiere
della stessa azienda, costi nascosti a chi non li vede), pagine con Dexie e outbox, schermate PC e telefono.
1.16b: migrazione V22, test (chi apre e chi chiude, stato del mezzo, notifiche), pagine, schermate.
1.16d: migrazione V35, test (giacenza tra zero e capacità, solo mezzi con scheda sul cantiere, prezzo solo con
`fuel:price`, isolamento tra aziende, `DELETE` ripetuto, costo litri × prezzo), pagina Registro gasolio con export;
risposte del 15/12/2026: test dei carichi con il prezzo (Capocantiere sì, Caposquadra e Operaio no, altra azienda no)
e della notifica di riserva (una sola sotto il 20%, di nuovo dopo la risalita, solo ai capocantiere).
1.16i: migrazione V48, test (500 litri da A con 2.000 a B con 1.000 lasciano 1.500 e 1.500; rifiutati oltre la
giacenza, oltre la capacità, nella stessa cisterna, verso un altro cantiere e dall'Amministrativo; arrivo non
modificabile; cisterna di arrivo che non si toglie; travaso già usato non cancellabile), test del calcolo della giacenza.
1.16m: nessuna migrazione; test del server (il secondo carico dello stesso mezzo riceve 409 «già impegnato» con il
motivo) e della outbox (voce da rivedere con avviso, non rimandata da sola, «Riprova» e «Rinuncia»).
1.16g: migrazione V43, test (proposta del caposquadra senza costo, conferma del capocantiere che entra nei costi,
correzione proposta che lascia valido il valore confermato, il caposquadra non cancella ore confermate, numeri del
menu per ambito e per azienda), registro e rapportino con le righe in attesa.
1.16c: migrazione V30, test (una riga per mezzo e giorno, solo mezzi con scheda sul cantiere, isolamento tra aziende,
`DELETE` ripetuto, chi scrive e chi legge, costo solo per i mezzi di proprietà), registro e sezione del rapportino.
