package it.civilbeefy.api.osservabilita;

import java.io.IOException;
import java.util.UUID;
import java.util.regex.Pattern;

import it.civilbeefy.api.tenant.ContestoTenant;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Mette {@code request_id} e {@code tenant_id} in {@link MDC}, così i log strutturati di tutta la
 * richiesta (compresi quelli emessi dal codice di dominio, senza bisogno di passarli esplicitamente)
 * si possono correlare tra loro e con il tenant.
 *
 * <p>Registrato in {@code SicurezzaConfig} subito dopo {@code TenantFilter}: il tenant è già nel
 * {@link ContestoTenant} a quel punto (o assente, per le richieste anonime).
 */
public class ContestoLogRichiestaFilter extends OncePerRequestFilter {

    public static final String REQUEST_ID_HEADER = "X-Request-Id";
    private static final Logger LOG = LoggerFactory.getLogger(ContestoLogRichiestaFilter.class);
    /** Un X-Request-Id in arrivo si accetta solo se corto e con caratteri ammessi. */
    private static final Pattern REQUEST_ID_AMMESSO = Pattern.compile("[A-Za-z0-9._-]{1,64}");
    static final String REQUEST_ID_MDC_KEY = "request_id";
    static final String TENANT_ID_MDC_KEY = "tenant_id";

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String requestId = incomingOrNewRequestId(request);
        response.setHeader(REQUEST_ID_HEADER, requestId);
        MDC.put(REQUEST_ID_MDC_KEY, requestId);
        ContestoTenant.current().ifPresent(tenantId -> MDC.put(TENANT_ID_MDC_KEY, tenantId.toString()));
        try {
            chain.doFilter(request, response);
        } catch (IOException | ServletException | RuntimeException | Error e) {
            // Eccezione non gestita: si registra qui, con request_id e tenant_id ancora nel MDC (il
            // log di Tomcat arriva dopo, a contesto già tolto: l'appender non lo raccoglie due volte).
            if (!interruzioneDelClient(e)) {
                LOG.error("Eccezione non gestita nella richiesta", e);
            }
            throw e;
        } finally {
            MDC.remove(REQUEST_ID_MDC_KEY);
            MDC.remove(TENANT_ID_MDC_KEY);
        }
    }

    /** Il client che chiude la connessione (download interrotto) non è un errore del server. */
    private static boolean interruzioneDelClient(Throwable e) {
        for (int i = 0; e != null && i < 10; i++, e = e.getCause()) {
            String name = e.getClass().getSimpleName();
            if (name.equals("ClientAbortException") || name.equals("AsyncRequestNotUsableException")) {
                return true;
            }
        }
        return false;
    }

    private static String incomingOrNewRequestId(HttpServletRequest request) {
        String incoming = request.getHeader(REQUEST_ID_HEADER);
        return incoming != null && REQUEST_ID_AMMESSO.matcher(incoming).matches() ? incoming : UUID.randomUUID().toString();
    }
}
