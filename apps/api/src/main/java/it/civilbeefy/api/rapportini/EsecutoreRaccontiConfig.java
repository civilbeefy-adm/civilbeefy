package it.civilbeefy.api.rapportini;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/** Trascrizioni dei racconti in background (voce 1.13b): poche alla volta, coda limitata. */
@Configuration
class EsecutoreRaccontiConfig {

    /** Una trascrizione rifiutata (coda piena) si rilancia dalla pagina con «Trascrivi di nuovo». */
    @Bean(destroyMethod = "shutdown")
    ExecutorService esecutoreRacconti() {
        return new ThreadPoolExecutor(2, 2, 0L, TimeUnit.MILLISECONDS, new LinkedBlockingQueue<>(200),
                Thread.ofVirtual().name("racconti-", 0).factory());
    }
}
