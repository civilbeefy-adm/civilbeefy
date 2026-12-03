package it.civilbeefy.api.piattaforma;

import java.util.regex.Pattern;

/** Formati dei dati fiscali dell'anagrafica azienda (docs/moduli/anagrafica-azienda.md). */
final class ValidatoriFiscali {

    private static final Pattern PARTITA_IVA = Pattern.compile("\\d{11}");
    private static final Pattern CF_PERSONA = Pattern.compile("[A-Z]{6}\\d{2}[A-Z]\\d{2}[A-Z]\\d{3}[A-Z]");
    private static final Pattern SDI = Pattern.compile("[A-Z0-9]{7}");
    private static final Pattern EMAIL = Pattern.compile("[^@\\s]+@[^@\\s]+\\.[^@\\s]{2,}");
    private static final String CF_DISPARI = "BAKPLCQDREVOSFTGUHMINJWZYX";

    private ValidatoriFiscali() {
    }

    /** Partita IVA italiana: 11 cifre con cifra di controllo (algoritmo di Luhn dell'Agenzia delle Entrate). */
    static boolean partitaIvaValida(String value) {
        if (value == null || !PARTITA_IVA.matcher(value).matches()) {
            return false;
        }
        int sum = 0;
        for (int i = 0; i < 11; i++) {
            int d = value.charAt(i) - '0';
            if (i % 2 == 1) {
                d *= 2;
                if (d > 9) {
                    d -= 9;
                }
            }
            sum += d;
        }
        return sum % 10 == 0;
    }

    /** Codice fiscale: 11 cifre (persone giuridiche, come la P.IVA) oppure 16 caratteri con carattere di controllo. */
    static boolean codiceFiscaleValido(String value) {
        if (value == null) {
            return false;
        }
        if (value.length() == 11) {
            return partitaIvaValida(value);
        }
        if (!CF_PERSONA.matcher(value).matches()) {
            return false;
        }
        int sum = 0;
        for (int i = 0; i < 15; i++) {
            char c = value.charAt(i);
            int index = Character.isDigit(c) ? c - '0' : c - 'A';
            if (i % 2 == 0) {
                sum += Character.isDigit(c) ? CF_DISPARI.indexOf((char) ('A' + index)) : CF_DISPARI.indexOf(c);
            } else {
                sum += index;
            }
        }
        return value.charAt(15) == (char) ('A' + sum % 26);
    }

    static boolean sdiValido(String value) {
        return value != null && SDI.matcher(value).matches();
    }

    static boolean emailValida(String value) {
        return value != null && value.length() <= 255 && EMAIL.matcher(value).matches();
    }
}
