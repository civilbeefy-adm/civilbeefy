package it.civilbeefy.api.fornitori;

import java.text.Collator;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import it.civilbeefy.api.tenant.ContestoTenant;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Indagine di mercato (voce 1.18a): un solo elenco delle aziende dell'impresa, fatto da quelle scritte a mano più
 * quelle che compaiono già negli altri moduli, abbinate per nome normalizzato (decisione 4 di Alex).
 */
@Service
public class FornitoreService {

    /** Quante voci di «Già usata per» restituire per azienda: bastano a capire cosa fa. */
    static final int MAX_USATA_PER = 12;

    private final FornitoreRepository repository;
    private final Clock clock;

    public FornitoreService(FornitoreRepository repository, Clock clock) {
        this.repository = repository;
        this.clock = clock;
    }

    /**
     * L'elenco unico, per nome. Le aziende degli altri moduli entrano solo da quelli in cui l'utente vede già il nome
     * del fornitore (es. il fornitore del gasolio solo a chi vede i prezzi del gasolio): l'Indagine di mercato non
     * scavalca le regole dei moduli.
     */
    @Transactional(readOnly = true)
    public List<FornitoreDto> elenco(Set<String> autorita) {
        UUID tenantId = ContestoTenant.require();
        Map<String, Raccolta> perChiave = new LinkedHashMap<>();
        for (FornitoreRepository.NomeAltroModulo n : repository.nomiAltriModuli(tenantId)) {
            if (!puoVedere(n.getSource(), autorita)) {
                continue;
            }
            String chiave = NomiAziende.chiave(n.getCompany());
            if (chiave.isEmpty()) {
                continue;
            }
            Raccolta r = perChiave.computeIfAbsent(chiave, k -> new Raccolta(n.getCompany().strip(), n.getSource()));
            r.trovataIn.add(modulo(n.getSource()));
            if (n.getUsedFor() != null && !n.getUsedFor().isBlank() && r.usataPer.size() < MAX_USATA_PER) {
                r.usataPer.add(n.getUsedFor().strip());
            }
        }
        List<FornitoreDto> elenco = new ArrayList<>();
        for (Fornitore f : repository.findByTenantIdAndDeletedAtIsNullOrderByNameAsc(tenantId)) {
            Raccolta r = perChiave.remove(f.getNameKey());
            elenco.add(FornitoreDto.from(f, r == null ? List.of() : List.copyOf(r.usataPer),
                    r == null ? List.of() : List.copyOf(r.trovataIn)));
        }
        perChiave.forEach((chiave, r) -> elenco.add(FornitoreDto.daCompletare(chiave, r.nome, categoria(r.primaFonte),
                List.copyOf(r.usataPer), List.copyOf(r.trovataIn))));
        Collator italiano = Collator.getInstance(Locale.ITALIAN);
        elenco.sort(Comparator.comparing(FornitoreDto::name, italiano));
        return elenco;
    }

    /**
     * Upsert idempotente. Un nome (normalizzato) o una partita IVA già usati da un'altra azienda rispondono 409; una
     * partita IVA che non ha 11 cifre risponde 400 (la cifra di controllo errata invece passa, con l'avviso).
     */
    @Transactional
    public FornitoreDto upsert(UUID id, FornitoreDto.Input input, String utente) {
        UUID tenantId = ContestoTenant.require();
        String chiave = NomiAziende.chiave(input.name());
        if (chiave.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Il nome dell'azienda non è valido");
        }
        String piva = NomiAziende.pulisciPartitaIva(input.vatNumber());
        if (piva != null && !piva.matches("\\d{11}")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "La partita IVA deve avere 11 cifre");
        }
        repository.findFirstByTenantIdAndNameKeyAndDeletedAtIsNull(tenantId, chiave)
                .filter(f -> !f.getId().equals(id)).ifPresent(f -> {
                    throw new ResponseStatusException(HttpStatus.CONFLICT,
                            "Esiste già un'azienda «" + f.getName() + "»");
                });
        if (piva != null) {
            repository.findFirstByTenantIdAndVatNumberAndDeletedAtIsNull(tenantId, piva)
                    .filter(f -> !f.getId().equals(id)).ifPresent(f -> {
                        throw new ResponseStatusException(HttpStatus.CONFLICT,
                                "La partita IVA è già di «" + f.getName() + "»");
                    });
        }
        Instant at = clock.instant();
        Fornitore f = repository.findByIdAndTenantId(id, tenantId).orElseGet(() -> new Fornitore(id, tenantId, utente,
                at));
        f.scrivi(input, piva, utente, at);
        return FornitoreDto.from(repository.saveAndFlush(f), List.of(), List.of());
    }

    /** Cancellazione logica, ripetibile. Se l'azienda compare negli altri moduli, torna «da completare». */
    @Transactional
    public void cancella(UUID id, String utente) {
        UUID tenantId = ContestoTenant.require();
        Fornitore f = repository.findByIdAndTenantId(id, tenantId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Azienda non trovata"));
        if (!f.isDeleted()) {
            f.cancella(utente, clock.instant());
        }
    }

    /** Chi vede il nome del fornitore nel modulo di origine (stesse regole delle pagine di quei moduli). */
    static boolean puoVedere(String fonte, Set<String> autorita) {
        return switch (fonte) {
            case "materials" -> almenoUno(autorita, "materiali-elenco");
            case "delivery_notes" -> almenoUno(autorita, "materiali-ddt");
            case "equipment" -> almenoUno(autorita, "attrezzature-parco", "attrezzature-noleggi");
            case "fuel" -> autorita.contains("fuel:price")
                    || almenoUno(autorita, "attrezzature-parco", "attrezzature-noleggi");
            case "subcontract", "piecework" -> almenoUno(autorita, "maestranze-elenco", "maestranze-subappalto");
            case "sals" -> almenoUno(autorita, "contabilita-passiva");
            case "maintenance" -> almenoUno(autorita, "fornitori-fatture");
            case "orders" -> almenoUno(autorita, "fornitori-offerte") || autorita.contains("quote-requests:manage");
            default -> false;
        };
    }

    private static boolean almenoUno(Set<String> autorita, String... voci) {
        for (String v : voci) {
            if (autorita.contains(v + ":view") || autorita.contains(v + ":edit")) {
                return true;
            }
        }
        return false;
    }

    /** Il modulo come lo vede il client: subappalto e cottimo stanno entrambi in Maestranze. */
    private static String modulo(String fonte) {
        return "subcontract".equals(fonte) || "piecework".equals(fonte) ? "workers" : fonte;
    }

    /** Categoria proposta per un'azienda trovata solo negli altri moduli. */
    static String categoria(String fonte) {
        return switch (fonte) {
            case "materials", "delivery_notes", "fuel" -> "materials";
            case "equipment" -> "rentals";
            case "subcontract", "sals" -> "subcontract";
            case "piecework" -> "piecework";
            case "maintenance" -> "services";
            default -> "other";
        };
    }

    private static final class Raccolta {
        final String nome;
        final String primaFonte;
        final Set<String> trovataIn = new LinkedHashSet<>();
        final Set<String> usataPer = new LinkedHashSet<>();

        Raccolta(String nome, String primaFonte) {
            this.nome = nome;
            this.primaFonte = primaFonte;
        }
    }
}
