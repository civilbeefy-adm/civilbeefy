package it.civilbeefy.api.accesso;

import java.util.Set;

/**
 * Ruoli di un utente letti dal provider: {@code ruoliBase} sono i codici dei ruoli base ({@code admin},
 * {@code operator}, {@code viewer}), {@code ruoliPersonalizzati} i nomi brevi dei ruoli dell'azienda. Le due
 * liste restano separate perché un nome breve può coincidere con il codice di un ruolo base o standard.
 */
public record AssegnazioneDaProvider(String utente, Set<String> ruoliBase, Set<String> ruoliPersonalizzati) {
}
