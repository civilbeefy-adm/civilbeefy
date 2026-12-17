package it.civilbeefy.api.utenti;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Righe delle importazioni di utenti in background (voce 2.11c): quattro alla volta per tutta l'istanza, così il
 * provider di identità non riceve raffiche e una grande importazione non blocca le altre richieste.
 */
@Configuration
class EsecutoreImportazioniConfig {

    static final int PARALLELE = 4;

    @Bean(destroyMethod = "shutdown")
    ExecutorService esecutoreImportazioni() {
        return new ThreadPoolExecutor(PARALLELE, PARALLELE, 0L, TimeUnit.MILLISECONDS, new LinkedBlockingQueue<>(),
                Thread.ofVirtual().name("importa-utenti-", 0).factory());
    }
}
