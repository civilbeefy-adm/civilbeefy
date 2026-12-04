package it.civilbeefy.api.accesso;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

class PermessiNonDisponibiliFilterTest {

    private final PermessiNonDisponibiliFilter filtro = new PermessiNonDisponibiliFilter();

    @AfterEach
    void pulisci() {
        RequestContextHolder.resetRequestAttributes();
    }

    @Test
    void conLaRichiestaSegnataRispondeServizioNonDisponibile() throws Exception {
        var richiesta = new MockHttpServletRequest();
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(richiesta));
        PermessiNonDisponibiliFilter.segna();
        var risposta = new MockHttpServletResponse();
        var catena = new MockFilterChain();

        filtro.doFilter(richiesta, risposta, catena);

        assertThat(risposta.getStatus()).isEqualTo(503);
        assertThat(risposta.getHeader("Retry-After")).isNotNull();
        assertThat(catena.getRequest()).as("la richiesta non prosegue").isNull();
    }

    @Test
    void senzaSegnoLaRichiestaProsegue() throws Exception {
        var richiesta = new MockHttpServletRequest();
        var risposta = new MockHttpServletResponse();
        var catena = new MockFilterChain();

        filtro.doFilter(richiesta, risposta, catena);

        assertThat(risposta.getStatus()).isEqualTo(200);
        assertThat(catena.getRequest()).isNotNull();
    }

    @Test
    void ilConvertitoreSegnaLaRichiestaQuandoLaLetturaFallisce() throws Exception {
        var richiesta = new MockHttpServletRequest();
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(richiesta));
        var lettore = org.mockito.Mockito.mock(PermessiDaDatabase.class);
        org.mockito.Mockito.when(lettore.leggi(org.mockito.ArgumentMatchers.any()))
                .thenThrow(new PermessiNonDisponibiliException(new IllegalStateException("giù")));
        var converter = new RuoloAutoritaConverter("roles", null, SorgentePermessi.DB, lettore);
        var jwt = org.springframework.security.oauth2.jwt.Jwt.withTokenValue("t").header("alg", "none")
                .subject("u").build();

        assertThat(converter.convert(jwt)).isEmpty();
        var risposta = new MockHttpServletResponse();
        filtro.doFilter(richiesta, risposta, new MockFilterChain());
        assertThat(risposta.getStatus()).isEqualTo(503);
    }
}
