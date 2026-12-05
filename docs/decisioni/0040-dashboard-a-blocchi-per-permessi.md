# ADR 0040 — Dashboard a blocchi composta per permessi

- **Stato**: accettata il 2026-12-05 (voce 1.8a della roadmap)
- **Data**: 2026-12-05

## Contesto
La pagina iniziale era un saluto con tre scorciatoie uguali per tutti. La critique del design l'ha giudicata
poco utile: non dice nulla a chi comanda (numeri), a chi lavora in cantiere (rapportino) o a chi amministra
(utenti e piano). I moduli di dominio non esistono ancora e arriveranno uno alla volta.

## Decisione
1. **Registro dei blocchi** (`features/dashboard/blocchi.registro.ts`): ogni blocco ha `id`, titolo, icona,
   permesso `<voce>:view` e funzionalità di piano opzionali, dimensione e componente (`NgComponentOutlet`).
   La visibilità si decide con `bloccoVisibile` (permessi e piano, mai il nome del ruolo), con test.
2. **Segnaposto onesti**: il blocco di un modulo non esistente (`moduloAtteso`) mostra la forma che avrà, senza
   numeri d'esempio, e la nota «Da valorizzare dopo l'implementazione del modulo …»; sta in una sezione «In arrivo
   con i prossimi moduli». Il modulo che arriva sostituisce il segnaposto nella propria PR.
3. **Un'unica voce «Dashboard»** nel menu, al posto del gruppo «Home»; `home-oggi:view`, `home-numeri:view` e
   `home-costi:view` restano i permessi (nomi in inglese = contratto con i client installati).
4. **Componenti riusabili**: `app-indicatore` (numero che sale in modo fluido, rispetta `prefers-reduced-motion`,
   «—» senza dato) e `app-semaforo` (sempre con icona e parola, mai solo colore).
5. **Ricerca**: la barra «Cerca una pagina» apre la ricerca rapida del menu D (`apriRicercaMenu`), Ctrl+K ovunque.

## Conseguenze
- Personalizzazione per utente (passo 1.8b) e assistente nella barra (1.8c) si innestano sul registro senza cambiarlo.
- Nuovi colori semantici `--app-success` e `--app-warning` per le spie, accanto a quelli degli avvisi già presenti.
