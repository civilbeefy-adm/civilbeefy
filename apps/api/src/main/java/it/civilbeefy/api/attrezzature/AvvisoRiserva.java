package it.civilbeefy.api.attrezzature;

import java.math.BigDecimal;
import java.util.UUID;

import it.civilbeefy.api.notifiche.NotificaService;
import it.civilbeefy.api.notifiche.NuovaNotifica;
import it.civilbeefy.api.notifiche.Pubblico;
import it.civilbeefy.api.tenant.ContestoTenant;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * Notifica della cisterna in riserva (risposta 5 di Alex del 15/12/2026): quando la giacenza passa da sopra a sotto il
 * 20% della capacità, i capocantiere del cantiere ricevono una notifica nell'app. Si avvisa solo al passaggio della
 * soglia, non a ogni movimento successivo finché la cisterna resta sotto: per avvisare di nuovo deve prima risalire
 * almeno al 20%. Non serve ricordare nulla: la cisterna è bloccata mentre si confrontano giacenza prima e dopo.
 */
@Component
class AvvisoRiserva {

    /** Stessa soglia della pagina ({@code SOGLIA_RISERVA} nel frontend). */
    static final BigDecimal SOGLIA = new BigDecimal("0.2");
    static final String TIPO = "fuel.tank.low";
    private static final String LINK = "/attrezzature/gasolio";

    private final ResponsabiliCantiere responsabili;
    private final NotificaService notifiche;
    private final JdbcTemplate jdbc;

    AvvisoRiserva(ResponsabiliCantiere responsabili, NotificaService notifiche, JdbcTemplate jdbc) {
        this.responsabili = responsabili;
        this.notifiche = notifiche;
        this.jdbc = jdbc;
    }

    static boolean inRiserva(BigDecimal giacenza, BigDecimal capacita) {
        return giacenza.compareTo(capacita.multiply(SOGLIA)) < 0;
    }

    /** Avvisa se la cisterna era almeno al 20% e ora è sotto (la capacità attuale è quella della cisterna). */
    void seScende(Cisterna cisterna, BigDecimal giacenzaPrima, BigDecimal capacitaPrima, BigDecimal giacenzaDopo) {
        if (inRiserva(giacenzaPrima, capacitaPrima) || !inRiserva(giacenzaDopo, cisterna.getCapacityLiters())) {
            return;
        }
        UUID tenantId = ContestoTenant.require();
        String cantiere = jdbc.queryForList("SELECT name FROM sites WHERE id = ? AND tenant_id = ?", String.class,
                cisterna.getSiteId(), tenantId).stream().findFirst().orElse("cantiere");
        String titolo = "Gasolio in riserva: " + cisterna.getName();
        String corpo = "Nella cisterna " + cisterna.getName() + " del cantiere " + cantiere + " restano "
                + giacenzaDopo.stripTrailingZeros().toPlainString() + " litri su "
                + cisterna.getCapacityLiters().stripTrailingZeros().toPlainString()
                + " (sotto il 20%): da ricaricare.";
        for (String d : responsabili.di(tenantId, cisterna.getSiteId(), "capocantiere")) {
            notifiche.send(NuovaNotifica.system(TIPO, titolo, corpo, LINK, Pubblico.user(d), false, false));
        }
    }
}
