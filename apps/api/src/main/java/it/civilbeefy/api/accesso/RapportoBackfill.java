package it.civilbeefy.api.accesso;

import java.util.List;
import java.util.UUID;

/**
 * Esito (o anteprima) dell'allineamento dei ruoli di un'azienda dal provider di identità al database
 * (ADR 0035, voce 2.4). Non contiene nomi, email o altri dati personali: solo codici e conteggi.
 *
 * @param applicato                  {@code false} per l'anteprima (nessuna scrittura)
 * @param ruoliNuovi                 ruoli personalizzati da creare (o creati)
 * @param ruoliAggiornati            ruoli personalizzati con permessi diversi da quelli del database
 * @param ruoliInvariati             ruoli personalizzati già uguali
 * @param assegnazioniNuove          assegnazioni utente → ruolo da aggiungere (o aggiunte)
 * @param assegnazioniInvariate      assegnazioni già presenti
 * @param assegnazioniSoloDatabase   assegnazioni nel database che il provider non ha più (non si cancellano)
 * @param conflitti                  ruoli del provider il cui codice è già di un ruolo standard o di sistema
 * @param permessiSconosciuti        permessi di un ruolo che non sono nel catalogo, come {@code ruolo:codice}
 * @param ruoliMancanti              codici di ruolo assegnati a un utente ma assenti dal database
 * @param limitatoAiNuovi            {@code true} se l'azienda ha già modificato ruoli o assegnazioni con la propria
 *                                   API (voce 2.5): si aggiungono solo i ruoli nuovi e le loro assegnazioni, e non
 *                                   si ricrea un ruolo eliminato dall'azienda
 */
public record RapportoBackfill(UUID tenantId, boolean applicato, int ruoliNuovi, int ruoliAggiornati,
        int ruoliInvariati, int assegnazioniNuove, int assegnazioniInvariate, int assegnazioniSoloDatabase,
        List<String> conflitti, List<String> permessiSconosciuti, List<String> ruoliMancanti,
        boolean limitatoAiNuovi) {

    /** {@code true} se applicando si scriverebbe (o si è scritto) qualcosa. */
    public boolean haModifiche() {
        return ruoliNuovi > 0 || ruoliAggiornati > 0 || assegnazioniNuove > 0;
    }
}
