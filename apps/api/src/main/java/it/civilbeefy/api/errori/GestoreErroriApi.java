package it.civilbeefy.api.errori;

import it.civilbeefy.api.accesso.PermessiNonDisponibiliException;
import it.civilbeefy.api.allegati.AllegatoNonTrovatoException;
import it.civilbeefy.api.allegati.AllegatoNonValidoException;
import it.civilbeefy.api.ia.IaNonDisponibileException;
import it.civilbeefy.api.ia.QuotaIaSuperataException;
import it.civilbeefy.api.licenze.FunzionalitaNonAbilitataException;
import it.civilbeefy.api.licenze.LicenzaNonValidaException;
import it.civilbeefy.api.notifiche.DestinatarioSconosciutoException;
import it.civilbeefy.api.notifiche.NotificaNonTrovataException;
import it.civilbeefy.api.piattaforma.PiattaformaException;
import it.civilbeefy.api.preferenzedashboard.PreferenzeNonTrovateException;
import it.civilbeefy.api.preferenzedashboard.PreferenzeNonValideException;
import it.civilbeefy.api.identita.AmministrazioneIdentitaException;
import it.civilbeefy.api.sincronizzazione.CursoreNonValidoException;
import it.civilbeefy.api.tenant.TenantMancanteException;
import org.springframework.dao.DataIntegrityViolationException;
import it.civilbeefy.api.condiviso.ConflittoVersioneException;
import org.springframework.dao.OptimisticLockingFailureException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

/** Traduce le eccezioni di dominio in risposte RFC 9457 (application/problem+json). */
@RestControllerAdvice
public class GestoreErroriApi {

    @ExceptionHandler(FunzionalitaNonAbilitataException.class)
    ProblemDetail featureNotEnabled(FunzionalitaNonAbilitataException e) {
        return ProblemDetail.forStatusAndDetail(HttpStatus.FORBIDDEN, e.getMessage());
    }

    @ExceptionHandler(TenantMancanteException.class)
    ProblemDetail missingTenant(TenantMancanteException e) {
        return ProblemDetail.forStatusAndDetail(HttpStatus.FORBIDDEN, e.getMessage());
    }

    /** Sorgente {@code db}: i permessi non si leggono, quindi nessuna risposta con dati dell'utente (503). */
    @ExceptionHandler(PermessiNonDisponibiliException.class)
    ProblemDetail permissionsUnavailable(PermessiNonDisponibiliException e) {
        return ProblemDetail.forStatusAndDetail(HttpStatus.SERVICE_UNAVAILABLE, e.getMessage());
    }

    @ExceptionHandler(QuotaIaSuperataException.class)
    ProblemDetail quotaExceeded(QuotaIaSuperataException e) {
        return ProblemDetail.forStatusAndDetail(HttpStatus.TOO_MANY_REQUESTS, e.getMessage());
    }

    @ExceptionHandler(IaNonDisponibileException.class)
    ProblemDetail aiUnavailable(IaNonDisponibileException e) {
        return ProblemDetail.forStatusAndDetail(HttpStatus.SERVICE_UNAVAILABLE, e.getMessage());
    }

    /** Es. id già usato da un record non visibile (altro tenant): conflitto, senza rivelare altro. */
    @ExceptionHandler(DataIntegrityViolationException.class)
    ProblemDetail conflict(DataIntegrityViolationException e) {
        return ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT, "Operazione in conflitto con i dati esistenti");
    }

    /** Blocco ottimistico (@Version): un altro utente ha modificato il record nel frattempo. */
    @ExceptionHandler(OptimisticLockingFailureException.class)
    ProblemDetail optimisticLock(OptimisticLockingFailureException e) {
        return ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT,
                "Il record è stato modificato da un altro utente: ricarica i dati e riprova");
    }

    /**
     * Conflitto di versione (If-Match, ADR 0029): il corpo porta lo stato attuale del server in
     * {@code current}, e {@code type} lo distingue dagli altri 409 (stato non ammesso, dati duplicati).
     */
    @ExceptionHandler(ConflittoVersioneException.class)
    ProblemDetail versionConflict(ConflittoVersioneException e) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT, e.getMessage());
        problem.setType(java.net.URI.create("urn:civil-beefy:conflitto-versione"));
        problem.setProperty("current", e.getAttuale());
        return problem;
    }

    /** Risorsa già presa da un altro (voce 1.16m): {@code type} dice al client di tenere la modifica «da rivedere». */
    @ExceptionHandler(it.civilbeefy.api.condiviso.GiaImpegnatoException.class)
    ProblemDetail alreadyTaken(it.civilbeefy.api.condiviso.GiaImpegnatoException e) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT, e.getMessage());
        problem.setType(java.net.URI.create("urn:civil-beefy:gia-impegnato"));
        return problem;
    }

    @ExceptionHandler(DestinatarioSconosciutoException.class)
    ProblemDetail unknownRecipient(DestinatarioSconosciutoException e) {
        return ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST, e.getMessage());
    }

    @ExceptionHandler(NotificaNonTrovataException.class)
    ProblemDetail notificationNotFound(NotificaNonTrovataException e) {
        return ProblemDetail.forStatusAndDetail(HttpStatus.NOT_FOUND, e.getMessage());
    }

    @ExceptionHandler(CursoreNonValidoException.class)
    ProblemDetail invalidSyncCursor(CursoreNonValidoException e) {
        return ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST, e.getMessage());
    }

    @ExceptionHandler(it.civilbeefy.api.piattaforma.PiattaformaException.class)
    ProblemDetail platform(it.civilbeefy.api.piattaforma.PiattaformaException e) {
        return ProblemDetail.forStatusAndDetail(e.status(), e.getMessage());
    }

    @ExceptionHandler(it.civilbeefy.api.contratti.ContrattoException.class)
    ProblemDetail contract(it.civilbeefy.api.contratti.ContrattoException e) {
        return ProblemDetail.forStatusAndDetail(e.status(), e.getMessage());
    }

    @ExceptionHandler(it.civilbeefy.api.economia.EconomiaException.class)
    ProblemDetail economics(it.civilbeefy.api.economia.EconomiaException e) {
        return ProblemDetail.forStatusAndDetail(e.status(), e.getMessage());
    }

    @ExceptionHandler(it.civilbeefy.api.identita.AmministrazioneIdentitaException.class)
    ProblemDetail identity(it.civilbeefy.api.identita.AmministrazioneIdentitaException e) {
        HttpStatus status = switch (e.kind()) {
            case NOT_FOUND -> HttpStatus.NOT_FOUND;
            case CONFLICT -> HttpStatus.CONFLICT;
            case INVALID -> HttpStatus.BAD_REQUEST;
            case UNAVAILABLE -> HttpStatus.BAD_GATEWAY;
        };
        return ProblemDetail.forStatusAndDetail(status, e.getMessage());
    }

    @ExceptionHandler(LicenzaNonValidaException.class)
    ProblemDetail invalidLicense(LicenzaNonValidaException e) {
        return ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST, e.getMessage());
    }

    @ExceptionHandler(AllegatoNonTrovatoException.class)
    ProblemDetail attachmentNotFound(AllegatoNonTrovatoException e) {
        return ProblemDetail.forStatusAndDetail(HttpStatus.NOT_FOUND, e.getMessage());
    }

    @ExceptionHandler(AllegatoNonValidoException.class)
    ProblemDetail invalidAttachment(AllegatoNonValidoException e) {
        return ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST, e.getMessage());
    }

    @ExceptionHandler(PreferenzeNonValideException.class)
    ProblemDetail invalidDashboardPreferences(PreferenzeNonValideException e) {
        return ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST, e.getMessage());
    }

    @ExceptionHandler(PreferenzeNonTrovateException.class)
    ProblemDetail dashboardPreferencesNotFound(PreferenzeNonTrovateException e) {
        return ProblemDetail.forStatusAndDetail(HttpStatus.NOT_FOUND, e.getMessage());
    }
}
