package it.civilbeefy.api.materiali;

import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

import it.civilbeefy.api.accesso.PermessiEntitaDominio;
import it.civilbeefy.api.accesso.PermessiEntitaDominio.PermessiEntita;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Foto e PDF dei DDT (voce 1.14a): allegati con {@code entityType = delivery_notes} appesi al DDT. Oltre a
 * {@code attachments:read/write} servono i permessi dei DDT e il controllo di riga di {@link DdtService#puoAccedere}
 * (chi ha caricato il DDT, o chi gestisce i DDT del cantiere).
 */
@Configuration
class FotoDdtConfig {

    static final String ENTITY_TYPE = "delivery_notes";

    FotoDdtConfig(DdtService ddt) {
        PermessiEntitaDominio.registra(ENTITY_TYPE, new PermessiEntita(
                Set.of(DdtService.DDT_VIEW, DdtService.CARICA_VIEW),
                Set.of(DdtService.DDT_EDIT, DdtService.CARICA_EDIT),
                ddt::puoAccedere));
    }

    /**
     * Letture con IA in background (voce 1.14b): poche alla volta, per non superare i limiti del fornitore; la coda è
     * limitata e una lettura rifiutata si rilancia con «Leggi con IA».
     */
    @Bean(destroyMethod = "shutdown")
    ExecutorService esecutoreLetturaDdt() {
        return new ThreadPoolExecutor(2, 2, 0L, TimeUnit.MILLISECONDS, new LinkedBlockingQueue<>(200),
                Thread.ofVirtual().name("lettura-ddt-", 0).factory());
    }
}
