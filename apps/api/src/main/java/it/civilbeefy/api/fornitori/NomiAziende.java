package it.civilbeefy.api.fornitori;

import java.text.Normalizer;
import java.util.Arrays;
import java.util.Locale;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Regole pure sui dati di un'azienda (voce 1.18a): nome normalizzato per abbinare la stessa azienda scritta in modi
 * diversi nei vari moduli, e controllo della partita IVA. Lo stesso nome normalizzato lo calcola il frontend
 * ({@code fornitori.regole.ts}): le due versioni vanno tenute uguali.
 */
public final class NomiAziende {

    /**
     * Solo le forme societarie («Rossi S.r.l.» = «Rossi»), più «F.lli» e «& C.»: le parole vere del nome («Di Marco»,
     * «Impresa», «Coop») restano, altrimenti aziende diverse si confonderebbero.
     */
    private static final Set<String> FORME = Set.of("srl", "srls", "spa", "snc", "sas", "sapa", "sc", "scarl", "scrl",
            "scpa", "flli", "c");

    private NomiAziende() {
    }

    /**
     * Minuscole, senza accenti né punteggiatura e senza forma societaria. Se resta vuoto (un nome fatto solo di forme
     * societarie) si tengono tutte le parole.
     */
    public static String chiave(String nome) {
        if (nome == null) {
            return "";
        }
        String s = Normalizer.normalize(nome, Normalizer.Form.NFD).replaceAll("\\p{M}", "")
                .toLowerCase(Locale.ROOT).replace(".", "").replace("'", " ");
        String[] parole = s.replaceAll("[^a-z0-9]+", " ").strip().split(" ");
        String senzaForme = Arrays.stream(parole).filter(p -> !p.isEmpty() && !FORME.contains(p))
                .collect(Collectors.joining(" "));
        return senzaForme.isEmpty() ? String.join(" ", parole).strip() : senzaForme;
    }

    /** Partita IVA ripulita: senza spazi, punti e prefisso «IT». Null se vuota. */
    public static String pulisciPartitaIva(String piva) {
        if (piva == null) {
            return null;
        }
        String s = piva.replaceAll("[\\s.\\-]", "").toUpperCase(Locale.ROOT);
        if (s.startsWith("IT")) {
            s = s.substring(2);
        }
        return s.isEmpty() ? null : s;
    }

    /** Cifra di controllo della partita IVA italiana (11 cifre). Un errore è un avviso, non un blocco. */
    public static boolean partitaIvaValida(String piva) {
        if (piva == null || !piva.matches("\\d{11}")) {
            return false;
        }
        int somma = 0;
        for (int i = 0; i < 10; i++) {
            int c = piva.charAt(i) - '0';
            if (i % 2 == 1) {
                c *= 2;
                if (c > 9) {
                    c -= 9;
                }
            }
            somma += c;
        }
        return (10 - somma % 10) % 10 == piva.charAt(10) - '0';
    }
}
