package it.civilbeefy.api.piattaforma;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import it.civilbeefy.api.accesso.AssegnazioneDaProvider;
import it.civilbeefy.api.accesso.RapportoBackfill;
import it.civilbeefy.api.accesso.Ruolo;
import it.civilbeefy.api.accesso.RuoliAziendaService;
import it.civilbeefy.api.accesso.RuoloDaProvider;
import it.civilbeefy.api.identita.AmministrazioneIdentita;
import it.civilbeefy.api.identita.AmministrazioneIdentitaException;
import it.civilbeefy.api.identita.UtenteTenant;
import it.civilbeefy.api.tenant.ContestoWorker;
import it.civilbeefy.api.tenant.Tenant;
import it.civilbeefy.api.tenant.TenantRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/**
 * Backfill dei ruoli dal provider di identità al database (ADR 0035, voce 2.4): legge i ruoli personalizzati e
 * i ruoli degli utenti di un'azienda (ADR 0025) e li allinea alle tabelle dei ruoli. Prima si guarda
 * l'anteprima, poi si applica; il provider non viene mai modificato. Ogni applicazione che scrive lascia una
 * riga in {@code platform_audit} (solo conteggi, mai dati degli utenti).
 */
@Service
public class BackfillRuoliService {

    private static final Logger log = LoggerFactory.getLogger(BackfillRuoliService.class);

    /** Esito per azienda: il rapporto, oppure l'errore (generico) se non si è potuto leggere il provider. */
    public record RisultatoBackfill(UUID tenantId, String slug, String nome, RapportoBackfill rapporto,
            String errore) {
    }

    private final PiattaformaService piattaforma;
    private final AmministrazioneIdentita identita;
    private final RuoliAziendaService ruoli;
    private final TenantRepository tenants;

    public BackfillRuoliService(PiattaformaService piattaforma, AmministrazioneIdentita identita,
            RuoliAziendaService ruoli, TenantRepository tenants) {
        this.tenants = tenants;
        this.piattaforma = piattaforma;
        this.identita = identita;
        this.ruoli = ruoli;
    }

    /** Anteprima o applicazione per una sola azienda. */
    public RapportoBackfill azienda(UUID tenantId, boolean applica, AmministratorePiattaforma admin) {
        Tenant tenant = piattaforma.asPlatform(() -> piattaforma.requireTenant(tenantId));
        return allinea(tenant, applica, admin);
    }

    /** Anteprima o applicazione per tutte le aziende; l'errore di una non ferma le altre. */
    public List<RisultatoBackfill> tutte(boolean applica, AmministratorePiattaforma admin) {
        List<Tenant> aziende = piattaforma.asPlatform(tenants::findAll);
        List<RisultatoBackfill> risultati = new ArrayList<>();
        for (Tenant t : aziende) {
            try {
                risultati.add(new RisultatoBackfill(t.getId(), t.getSlug(), t.getName(), allinea(t, applica, admin),
                        null));
            } catch (RuntimeException e) {
                String errore = e instanceof AmministrazioneIdentitaException
                        ? "Provider di identità non raggiungibile o risposta non valida" : "Errore imprevisto";
                log.error("Backfill dei ruoli non riuscito per l'azienda {}", t.getId(), e);
                risultati.add(new RisultatoBackfill(t.getId(), t.getSlug(), t.getName(), null, errore));
            }
        }
        return risultati;
    }

    private RapportoBackfill allinea(Tenant tenant, boolean applica, AmministratorePiattaforma admin) {
        String slug = tenant.getSlug();
        List<RuoloDaProvider> daProvider = identita.listRoles(slug).stream()
                .map(r -> new RuoloDaProvider(r.name().substring(slug.length() + 1), Set.copyOf(r.permissions())))
                .toList();
        List<AssegnazioneDaProvider> assegnazioni = identita.listUsers(tenant.getId(), slug).stream()
                .map(u -> assegnazione(u, slug)).toList();
        RapportoBackfill rapporto = ContestoWorker.callAs(PiattaformaService.WORKER,
                () -> ruoli.allinea(tenant.getId(), daProvider, assegnazioni, applica, admin.id()));
        if (applica && rapporto.haModifiche()) {
            Map<String, Object> dettagli = new LinkedHashMap<>();
            dettagli.put("ruoliNuovi", rapporto.ruoliNuovi());
            dettagli.put("ruoliAggiornati", rapporto.ruoliAggiornati());
            dettagli.put("assegnazioniNuove", rapporto.assegnazioniNuove());
            piattaforma.asPlatform(() -> {
                piattaforma.audit(tenant.getId(), admin, "roles.backfill", dettagli);
                return null;
            });
        }
        return rapporto;
    }

    private static AssegnazioneDaProvider assegnazione(UtenteTenant utente, String slug) {
        Set<String> base = new LinkedHashSet<>();
        Set<String> personalizzati = new LinkedHashSet<>();
        for (String codice : utente.roles()) {
            if (Ruolo.fromCode(codice).isPresent()) {
                base.add(codice);
            } else if (AmministrazioneIdentita.isRuoloDi(slug, codice)) {
                personalizzati.add(codice.substring(slug.length() + 1));
            }
        }
        return new AssegnazioneDaProvider(utente.id(), base, personalizzati);
    }
}
