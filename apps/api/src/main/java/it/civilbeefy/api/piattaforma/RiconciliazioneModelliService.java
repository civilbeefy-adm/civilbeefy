package it.civilbeefy.api.piattaforma;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import it.civilbeefy.api.accesso.RiconciliatoreModelli;
import it.civilbeefy.api.accesso.RiconciliatoreModelli.Rapporto;
import org.springframework.stereotype.Service;

/**
 * Riconciliazione dei modelli di ruolo su richiesta della console (ADR 0035, voce 2.8). Anteprima di default;
 * ogni applicazione che scrive lascia una riga in {@code platform_audit} con soli codici e conteggi. Il lavoro
 * vero lo fa {@link RiconciliatoreModelli} con il suo worker dedicato.
 */
@Service
public class RiconciliazioneModelliService {

    private final PiattaformaService piattaforma;
    private final RiconciliatoreModelli riconciliatore;

    public RiconciliazioneModelliService(PiattaformaService piattaforma, RiconciliatoreModelli riconciliatore) {
        this.piattaforma = piattaforma;
        this.riconciliatore = riconciliatore;
    }

    public Rapporto azienda(UUID tenantId, boolean applica, AmministratorePiattaforma admin) {
        piattaforma.asPlatform(() -> piattaforma.requireTenant(tenantId));
        return registra(riconciliatore.azienda(tenantId, applica), admin);
    }

    public List<Rapporto> tutte(boolean applica, AmministratorePiattaforma admin) {
        return riconciliatore.tutte(applica).stream().map(r -> registra(r, admin)).toList();
    }

    private Rapporto registra(Rapporto rapporto, AmministratorePiattaforma admin) {
        if (rapporto.applicato() && rapporto.haModifiche() && rapporto.errore() == null) {
            Map<String, Object> dettagli = new LinkedHashMap<>();
            dettagli.put("ruoliAggiunti", rapporto.ruoliAggiunti());
            dettagli.put("ruoliAggiornati", rapporto.ruoliAggiornati());
            dettagli.put("ruoliSegnalati", rapporto.ruoliSegnalati());
            dettagli.put("permessiRimossi", rapporto.permessiRimossi());
            piattaforma.asPlatform(() -> {
                piattaforma.audit(rapporto.tenantId(), admin, "roles.reconcile", dettagli);
                return null;
            });
        }
        return rapporto;
    }
}
