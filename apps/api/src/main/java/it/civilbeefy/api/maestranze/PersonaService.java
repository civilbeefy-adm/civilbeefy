package it.civilbeefy.api.maestranze;

import java.math.BigDecimal;
import java.time.Clock;
import java.util.List;
import java.util.Objects;
import java.util.UUID;

import it.civilbeefy.api.accesso.AmbitiDati;
import it.civilbeefy.api.accesso.AmbitoRisorse;
import it.civilbeefy.api.accesso.GestioneRuoliService;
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
    /** «Subappaltatore / Cottimista»: la scheda nasce nel subappalto, l'ufficio la sposta nel cottimo se serve. */
    static final String RUOLO_SUBAPPALTATORE = "subappaltatore";

    private static final String TIPO_CANTIERE = "cantiere";

    private final PersonaRepository repository;
    private final Clock clock;
    private final AppartenenzeSquadra appartenenze;
    private final AmbitiDati ambiti;
    private final GestioneRuoliService ruoli;

    public PersonaService(PersonaRepository repository, Clock clock, AppartenenzeSquadra appartenenze,
                          AmbitiDati ambiti, GestioneRuoliService ruoli) {
        this.repository = repository;
        this.clock = clock;
        this.appartenenze = appartenenze;
        this.ambiti = ambiti;
        this.ruoli = ruoli;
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
     *
     * <p>Squadre (ADR 0066): si mette sotto un caposquadra solo una persona della ditta che non guida una squadra, e
     * prende il cantiere del caposquadra. Quando si salva un caposquadra le sue persone lo seguono sul cantiere; se non
     * è più caposquadra (o non è più attivo) tornano libere.
     *
     * <p>Ruolo (voce 1.12s, ADR 0066 punto 9): la nomina a caposquadra dà il ruolo {@code caposquadra} all'utente
     * collegato alla scheda, la revoca lo toglie; cambiando l'utente collegato di un caposquadra il ruolo passa dal
     * vecchio al nuovo. Conta solo la nomina, non lo stato attivo della scheda.
     */
    @Transactional
    public PersonaDto upsert(UUID id, PersonaDto.Input input, String utente) {
        UUID tenantId = ContestoTenant.require();
        var esistente = repository.findByIdAndTenantId(id, tenantId).filter(e -> !e.isDeleted());
        // Prima di aggiorna(): l'entità caricata è la stessa che verrà modificata.
        boolean capoPrima = esistente.map(Persona::isTeamLeader).orElse(false);
        String utentePrima = esistente.map(Persona::getUserId).orElse(null);
        if (input.teamLeaderId() != null) {
            input = sottoIlCaposquadra(tenantId, id, input,
                    esistente.map(Persona::getTeamLeaderId).orElse(null));
        }
        if (input.teamLeader() && !PersonaDto.DITTA.equals(input.kind())
                && !esistente.map(Persona::isTeamLeader).orElse(false)) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                    "Solo il personale della ditta guida una squadra");
        }
        if (cambiaLaSquadra(input, esistente.orElse(null))) {
            nellAmbito(tenantId, utente, input.siteId(), esistente.map(Persona::getSiteId).orElse(null));
        }
        UUID cantierePrima = esistente.filter(Persona::isActive).map(Persona::getSiteId).orElse(null);
        if (cantierePrima != null && input.active() && input.siteId() != null
                && !cantierePrima.equals(input.siteId())) {
            // Una persona sta su un cantiere alla volta: per impegnarla altrove prima la si rilascia (voce 1.12w).
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "La persona è già impegnata su un altro cantiere: prima va rilasciata");
        }
        if (input.siteId() != null && input.active() && !repository.esisteCantiere(tenantId, input.siteId())) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Cantiere non trovato");
        }
        if (input.userId() != null && !input.userId().isBlank()
                && repository.existsByTenantIdAndUserIdAndDeletedAtIsNullAndIdNot(tenantId, input.userId().strip(), id)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Questo utente è già collegato a un'altra persona");
        }
        var at = clock.instant();
        Persona p = repository.findByIdAndTenantId(id, tenantId).orElseGet(() -> new Persona(id, tenantId, utente, at));
        p.aggiorna(input, utente, at);
        p = repository.saveAndFlush(p);
        if (p.isTeamLeader() && p.isActive() && p.getSiteId() != null) {
            repository.seguonoIlCaposquadra(tenantId, id, p.getSiteId(), p.getSiteFrom(), p.getSiteUntil(), utente);
        } else {
            // Revocato, non attivo o rilasciato (senza cantiere): la squadra si scioglie, le persone restano sul
            // cantiere dove sono (ADR 0066, punto 4; il rilascio dalla voce 1.12w).
            repository.liberaLaSquadra(tenantId, id, utente);
        }
        allineaRuolo(capoPrima, utentePrima, p.isTeamLeader(), p.getUserId(), utente);
        return daiDati(tenantId, utente, p, appartenenze.di(tenantId, id, appartenenze.oggi()).orElse(null));
    }

    /**
     * Controlla il caposquadra indicato e restituisce il corpo con il suo cantiere. Una persona di subappalto o cottimo
     * che lo aveva già prima di 1.12q si salva ancora com'è; non se ne aggiungono altre (punto aperto).
     */
    private PersonaDto.Input sottoIlCaposquadra(UUID tenantId, UUID id, PersonaDto.Input input, UUID primaDiOra) {
        Persona capo = repository.findByIdAndTenantId(input.teamLeaderId(), tenantId)
                .filter(c -> !c.isDeleted() && c.isTeamLeader() && c.isActive() && PersonaDto.DITTA.equals(c.getKind())
                        && !c.getId().equals(id))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Caposquadra non valido"));
        if (input.teamLeader()) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                    "Un caposquadra non può stare nella squadra di un altro");
        }
        if (!PersonaDto.DITTA.equals(input.kind())) {
            if (input.teamLeaderId().equals(primaDiOra)) {
                return input;
            }
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                    "Nelle squadre entra solo il personale della ditta");
        }
        return input.conImpegno(capo.getSiteId(), capo.getSiteFrom(), capo.getSiteUntil());
    }

    /**
     * Cambia una squadra: diventa o smette di essere caposquadra, cambia caposquadra, o un caposquadra cambia
     * cantiere (e la sua squadra lo segue).
     */
    private static boolean cambiaLaSquadra(PersonaDto.Input input, Persona prima) {
        if (prima == null) {
            return input.teamLeader() || input.teamLeaderId() != null;
        }
        return input.teamLeader() != prima.isTeamLeader()
                || !Objects.equals(input.teamLeaderId(), prima.getTeamLeaderId())
                || (prima.isTeamLeader() && !Objects.equals(input.siteId(), prima.getSiteId()));
    }

    /**
     * Le squadre si toccano solo sui cantieri nell'ambito dell'utente (ruoli a dati «assegnati»): quello dove la
     * persona va e quello dove è. Fuori ambito il cantiere non si rivela (404), come altrove.
     */
    private void nellAmbito(UUID tenantId, String utente, UUID... cantieri) {
        AmbitoRisorse ambito = ambiti.risorseVisibili(tenantId, utente, TIPO_CANTIERE);
        for (UUID c : cantieri) {
            if (c != null && !ambito.consente(c)) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Cantiere non trovato");
            }
        }
    }

    private PersonaDto daiDati(UUID tenantId, String utente, Persona p, AppartenenzeSquadra.Squadra squadra) {
        return PersonaDto.from(p, squadra, nomeVisibile(ambiti.risorseVisibili(tenantId, utente, TIPO_CANTIERE), squadra));
    }

    /** Il nome della squadra si vede se il suo cantiere è nell'ambito dell'utente (ruoli «tutti» o «assegnati»). */
    private static boolean nomeVisibile(AmbitoRisorse ambito, AppartenenzeSquadra.Squadra squadra) {
        return squadra == null || ambito.consente(squadra.siteId());
    }

    /**
     * Crea la scheda persona di un utente con ruolo operaio, caposquadra o subappaltatore (voce 1.12y: tipo
     * subappalto, qualifica «Subappaltatore», ditta «Cognome Nome» da correggere; il cottimo si sceglie nella
     * scheda). La crea una sola volta (se esiste già una scheda collegata all'utente, anche cancellata, non fa nulla). Costo orario 0, da completare dall'ufficio.
     * Se nell'elenco c'è <b>una sola</b> scheda attiva senza utente con la stessa email (per esempio una persona del
     * subappalto o del cottimo, voce 1.12f), collega quella invece di crearne una nuova: così la persona invia le sue
     * ore sulla scheda che l'ufficio ha già. Il collegamento per email avviene solo con {@code collegaPerEmail}, cioè
     * all'invito, quando un amministratore ha appena scritto l'email; mai nel cambio dei ruoli né nell'allineamento
     * automatico: un utente che cambia da sé la propria email non deve potersi prendere la scheda di un altro.
     * Ritorna vero se ha creato o collegato una scheda.
     */
    @Transactional
    public boolean creaDaUtente(String userId, String username, String nome, String cognome, String email,
                                boolean attivo, java.util.Collection<String> ruoli, String utente,
                                boolean collegaPerEmail) {
        boolean capo = ruoli.contains(RUOLO_CAPOSQUADRA);
        boolean ditta = capo || ruoli.contains(RUOLO_OPERAIO);
        if (!ditta && !ruoli.contains(RUOLO_SUBAPPALTATORE)) {
            return false;
        }
        UUID tenantId = ContestoTenant.require();
        if (repository.existsByTenantIdAndUserId(tenantId, userId)) {
            return false;
        }
        var at = clock.instant();
        if (collegaPerEmail && email != null && !email.isBlank()) {
            var stessaEmail = repository
                    .findByTenantIdAndEmailIgnoreCaseAndUserIdIsNullAndActiveTrueAndDeletedAtIsNull(tenantId, email.strip());
            if (stessaEmail.size() == 1) {
                Persona esistente = stessaEmail.get(0);
                esistente.collegaUtente(userId, utente, at);
                repository.saveAndFlush(esistente);
                return true;
            }
        }
        String n = nome == null || nome.isBlank() ? username : nome;
        String c = cognome == null || cognome.isBlank() ? username : cognome;
        Persona p = new Persona(UUID.randomUUID(), tenantId, utente, at);
        p.aggiorna(new PersonaDto.Input(ditta ? "company" : "subcontract", n, c,
                capo ? "Caposquadra" : ditta ? "Operaio" : "Subappaltatore", ditta ? null : c + " " + n,
                BigDecimal.ZERO,
                null, email == null || email.isBlank() ? null : email, attivo, null, null, null, capo, null, userId,
                null), utente, at);
        repository.saveAndFlush(p);
        return true;
    }

    /** Come sopra, senza collegare per email (allineamento automatico delle schede). */
    @Transactional
    public boolean creaDaUtente(String userId, String username, String nome, String cognome, String email,
                                boolean attivo, java.util.Collection<String> ruoli, String utente) {
        return creaDaUtente(userId, username, nome, cognome, email, attivo, ruoli, utente, false);
    }

    /** Cancellazione logica, idempotente: 204 anche se non esiste (non si rivela). Un caposquadra perde il ruolo. */
    @Transactional
    public void delete(UUID id, String utente) {
        UUID tenantId = ContestoTenant.require();
        repository.findByIdAndTenantId(id, tenantId).filter(p -> !p.isDeleted()).ifPresent(p -> {
            p.markDeleted(utente, clock.instant());
            allineaRuolo(p.isTeamLeader(), p.getUserId(), false, null, utente);
        });
        repository.flush();
        repository.liberaLaSquadra(tenantId, id, utente);
    }

    /** Il ruolo caposquadra segue la nomina: lo perde chi non guida più, lo riceve chi inizia (voce 1.12s). */
    private void allineaRuolo(boolean capoPrima, String utentePrima, boolean capoDopo, String utenteDopo,
                              String attore) {
        boolean stessoCapo = capoPrima && capoDopo && Objects.equals(utentePrima, utenteDopo);
        if (stessoCapo) {
            return;
        }
        if (capoPrima && utentePrima != null) {
            ruoli.allineaCaposquadra(utentePrima, false, attore);
        }
        if (capoDopo && utenteDopo != null) {
            ruoli.allineaCaposquadra(utenteDopo, true, attore);
        }
    }
}
