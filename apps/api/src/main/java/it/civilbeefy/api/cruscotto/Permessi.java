package it.civilbeefy.api.cruscotto;

/**
 * Permessi letti dalla Dashboard: quelli delle voci di menu dei moduli (nessun permesso nuovo, ADR 0040). Un blocco si
 * vede con il permesso della pagina da cui arrivano i suoi dati.
 */
final class Permessi {

    static final String PERSONALE_VIEW = "maestranze-personale:view";
    static final String ORE_VIEW = "maestranze-ore:view";
    static final String ORE_EDIT = "maestranze-ore:edit";
    static final String DDT_VIEW = "materiali-ddt:view";
    static final String SEGNALAZIONI_EDIT = "attrezzature-segnalazioni:edit";
    static final String LISTA_VIEW = "rapportini-lista:view";
    static final String RAPPORTINO_VIEW = "rapportini-giorno:view";
    static final String COSTI_VIEW = "home-costi:view";

    private Permessi() {
    }
}
