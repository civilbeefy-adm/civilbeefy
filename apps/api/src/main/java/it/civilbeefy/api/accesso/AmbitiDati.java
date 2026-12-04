package it.civilbeefy.api.accesso;

import java.util.List;
import java.util.UUID;

import org.springframework.stereotype.Service;

/**
 * Punto d'ingresso dell'ambito dei dati: sceglie l'{@link AmbitoDati} del modulo di dominio che governa il
 * tipo di risorsa, altrimenti usa {@link AmbitoDatiNucleo}. Oggi nessun dominio ne pubblica uno.
 */
@Service
public class AmbitiDati {

    private final List<AmbitoDati> implementazioni;
    private final AmbitoDatiNucleo nucleo;

    public AmbitiDati(List<AmbitoDati> tutte, AmbitoDatiNucleo nucleo) {
        this.implementazioni = tutte.stream().filter(a -> a != nucleo).toList();
        this.nucleo = nucleo;
    }

    public AmbitoRisorse risorseVisibili(UUID tenantId, String utente, String tipo) {
        return implementazioni.stream().filter(a -> a.gestisce(tipo)).findFirst().orElse(nucleo)
                .risorseVisibili(tenantId, utente, tipo);
    }
}
