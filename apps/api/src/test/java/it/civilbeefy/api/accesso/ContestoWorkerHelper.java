package it.civilbeefy.api.accesso;

import java.util.List;
import java.util.UUID;

import it.civilbeefy.api.tenant.ContestoWorker;

/** Esegue il backfill come la console di piattaforma (worker {@code platform-admin}). */
final class ContestoWorkerHelper {

    private ContestoWorkerHelper() {
    }

    static RapportoBackfill allinea(RuoliAziendaService servizio, UUID tenant, List<RuoloDaProvider> ruoli,
            List<AssegnazioneDaProvider> assegnazioni) {
        return ContestoWorker.callAs("platform-admin",
                () -> servizio.allinea(tenant, ruoli, assegnazioni, true, "console"));
    }
}
