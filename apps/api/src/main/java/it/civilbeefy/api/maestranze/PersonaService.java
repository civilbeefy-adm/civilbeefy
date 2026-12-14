package it.civilbeefy.api.maestranze;

import java.math.BigDecimal;
import java.time.Clock;
import java.util.List;
import java.util.UUID;

import it.civilbeefy.api.accesso.AmbitiDati;
import it.civilbeefy.api.accesso.AmbitoRisorse;
import it.civilbeefy.api.tenant.ContestoTenant;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** Elenco personale dell'azienda (voce 1.12a): ogni operazione è filtrata per tenant. */
@Service
public class PersonaService {

    static final String RUOLO_OPERAIO = "operaio";
    static final String RUOLO_CAPOSQUADRA = "caposquadra";

    private static final String TIPO_CANTIERE = "cantiere";

    private final PersonaRepository repository;
    private final Clock clock;
    private final AppartenenzeSquadra appartenenze;
    private final AmbitiDati ambiti;

    public PersonaService(PersonaRepository repository, Clock clock, AppartenenzeSquadra appartenenze,
                          AmbitiDati ambiti) {
        this.repository = repository;
        this.clock = clock;
        this.appartenenze = appartenenze;
        this.ambiti = ambiti;
    }

    @Transactional(readOnly = true)
    public List<PersonaDto> list(String utente) {
        UUID tenantId = ContestoTenant.require();
        var squadre = appartenenze.perPersona(tenantId, appartenenze.oggi());
        AmbitoRisorse ambito = ambiti.risorseVisibili(tenantId, utente, TIPO_CANTIERE);
        return repository.findByTenantIdAndDeletedAtIsNullOrderByLastNameAscFirstNameAsc(tenantId).stream()
                .map(p -> PersonaDto.from(p, squadre.get(p.getId()), nomeVisibile(ambito, squadre.get(p.getId()))))
                .toList();
    }

    @Transactional(readOnly = true)
    public PersonaDto get(UUID id, String utente) {
        UUID tenantId = ContestoTenant.require();
        return repository.findByIdAndTenantId(id, tenantId).filter(p -> !p.isDeleted())
                .map(p -> daiDati(tenantId, utente, p, appartenenze.di(tenantId, id, appartenenze.oggi()).orElse(null)))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Persona non trovata"));
    }

    /**
     * Upsert idempotente. Il cantiere e il caposquadra devono essere di questa azienda (le chiavi esterne non
     * applicano la RLS, quindi si verifica qui); un utente si collega a una sola persona.
     */
    @Transactional
    public PersonaDto upsert(UUID id, PersonaDto.Input rich, String utente) {
        UUID tenantId = ContestoTenant.require();
        var squadra = appartenenze.di(tenantId, id, appartenenze.oggi()).orElse(null);
        var esistente = repository.findByIdAndTenantId(id, tenantId).filter(e -> !e.isDeleted());
        // Chi è in squadra ha il cantiere della squadra: da qui non si cambia (si cambia dalle squadre, voce 1.12o).
        PersonaDto.Input input = squadra != null && esistente.isPresent()
                ? rich.conImpegno(esistente.get().getSiteId(), esistente.get().getSiteFrom(),
                        esistente.get().getSiteUntil())
                : rich;
        if (input.siteId() != null && input.active() && !repository.esisteCantiere(tenantId, input.siteId())) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Cantiere non trovato");
        }
        if (input.teamLeaderId() != null && (input.teamLeaderId().equals(id)
                || !repository.existsByTenantIdAndIdAndTeamLeaderTrueAndDeletedAtIsNull(tenantId, input.teamLeaderId()))) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Caposquadra non valido");
        }
        if (input.userId() != null && !input.userId().isBlank()
                && repository.existsByTenantIdAndUserIdAndDeletedAtIsNullAndIdNot(tenantId, input.userId().strip(), id)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Questo utente è già collegato a un'altra persona");
        }
        var at = clock.instant();
        Persona p = repository.findByIdAndTenantId(id, tenantId).orElseGet(() -> new Persona(id, tenantId, utente, at));
        p.aggiorna(input, utente, at);
        return daiDati(tenantId, utente, repository.saveAndFlush(p), squadra);
    }

    private PersonaDto daiDati(UUID tenantId, String utente, Persona p, AppartenenzeSquadra.Squadra squadra) {
        return PersonaDto.from(p, squadra, nomeVisibile(ambiti.risorseVisibili(tenantId, utente, TIPO_CANTIERE), squadra));
    }

    /** Il nome della squadra si vede se il suo cantiere è nell'ambito dell'utente (ruoli «tutti» o «assegnati»). */
    private static boolean nomeVisibile(AmbitoRisorse ambito, AppartenenzeSquadra.Squadra squadra) {
        return squadra == null || ambito.consente(squadra.siteId());
    }

    /**
     * Crea la scheda persona di un utente con ruolo operaio o caposquadra (la crea una sola volta: se esiste già
     * una scheda collegata all'utente, anche cancellata, non fa nulla). Costo orario 0, da completare dall'ufficio.
     * Ritorna vero se l'ha creata.
     */
    @Transactional
    public boolean creaDaUtente(String userId, String username, String nome, String cognome, String email,
                                boolean attivo, java.util.Collection<String> ruoli, String utente) {
        boolean capo = ruoli.contains(RUOLO_CAPOSQUADRA);
        if (!capo && !ruoli.contains(RUOLO_OPERAIO)) {
            return false;
        }
        UUID tenantId = ContestoTenant.require();
        if (repository.existsByTenantIdAndUserId(tenantId, userId)) {
            return false;
        }
        var at = clock.instant();
        String n = nome == null || nome.isBlank() ? username : nome;
        String c = cognome == null || cognome.isBlank() ? username : cognome;
        Persona p = new Persona(UUID.randomUUID(), tenantId, utente, at);
        p.aggiorna(new PersonaDto.Input("company", n, c, capo ? "Caposquadra" : "Operaio", null, BigDecimal.ZERO,
                null, email == null || email.isBlank() ? null : email, attivo, null, null, null, capo, null, userId,
                null), utente, at);
        repository.saveAndFlush(p);
        return true;
    }

    /** Cancellazione logica, idempotente: 204 anche se non esiste (non si rivela). */
    @Transactional
    public void delete(UUID id, String utente) {
        UUID tenantId = ContestoTenant.require();
        repository.findByIdAndTenantId(id, tenantId).ifPresent(p -> p.markDeleted(utente, clock.instant()));
        repository.flush();
    }
}
