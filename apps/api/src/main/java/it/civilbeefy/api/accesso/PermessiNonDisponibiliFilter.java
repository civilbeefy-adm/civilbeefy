package it.civilbeefy.api.accesso;

import java.io.IOException;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.web.context.request.RequestAttributes;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Sorgente {@code db}: se i permessi non si sono potuti leggere ({@link RuoloAutoritaConverter} lo segna sulla
 * richiesta) risponde 503 con {@code Retry-After}, invece del 403 che un client installato tratterebbe come
 * definitivo (la coda di scrittura offline scarterebbe la modifica). Resta fail-closed: la richiesta non prosegue.
 * Va dopo il filtro di autenticazione.
 */
public class PermessiNonDisponibiliFilter extends OncePerRequestFilter {

    private static final String ATTRIBUTO = PermessiNonDisponibiliFilter.class.getName() + ".non-disponibili";

    /** Segna la richiesta corrente (se c'è) come priva di permessi per un errore di lettura. */
    static void segna() {
        RequestAttributes attributi = RequestContextHolder.getRequestAttributes();
        if (attributi != null) {
            attributi.setAttribute(ATTRIBUTO, Boolean.TRUE, RequestAttributes.SCOPE_REQUEST);
        }
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        if (request.getAttribute(ATTRIBUTO) != null) {
            response.setHeader("Retry-After", "5");
            response.setStatus(HttpServletResponse.SC_SERVICE_UNAVAILABLE);
            response.setContentType("application/problem+json");
            response.getWriter().write("{\"status\":503,\"detail\":\"Permessi temporaneamente non disponibili\"}");
            return;
        }
        chain.doFilter(request, response);
    }
}
