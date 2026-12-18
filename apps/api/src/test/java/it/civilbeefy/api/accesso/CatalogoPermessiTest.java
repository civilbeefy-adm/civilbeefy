package it.civilbeefy.api.accesso;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.lang.reflect.AnnotatedElement;
import java.lang.reflect.Method;
import java.util.Arrays;
import java.util.List;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import it.civilbeefy.api.piattaforma.PiattaformaSicurezzaConfig;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.config.BeanDefinition;
import org.springframework.context.annotation.ClassPathScanningCandidateComponentProvider;
import org.springframework.core.type.filter.AnnotationTypeFilter;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.RestController;

/**
 * Coerenza tra il catalogo dei permessi e gli endpoint (ADR 0035): ogni {@code hasAuthority('x')} dei
 * controller è un permesso del catalogo e ogni permesso del catalogo, salvo quelli «solo interfaccia», è
 * controllato da almeno un endpoint. Test senza Spring né database.
 */
class CatalogoPermessiTest {

    private static final Pattern AUTORITA = Pattern.compile("hasAuthority\\('([^']+)'\\)");

    private final CatalogoPermessi catalogo = new CatalogoPermessi(List.of(new PermessiNucleo()));

    /** Codici usati dagli endpoint dell'azienda; l'autorità della console di piattaforma è un altro realm. */
    private static Set<String> codiciUsatiDagliEndpoint() throws ClassNotFoundException {
        var scanner = new ClassPathScanningCandidateComponentProvider(false);
        scanner.addIncludeFilter(new AnnotationTypeFilter(RestController.class));
        Set<String> codici = new TreeSet<>();
        for (BeanDefinition bean : scanner.findCandidateComponents("it.civilbeefy.api")) {
            Class<?> controller = Class.forName(bean.getBeanClassName());
            raccogli(controller, codici);
            for (Method metodo : controller.getDeclaredMethods()) {
                raccogli(metodo, codici);
            }
        }
        codici.remove(PiattaformaSicurezzaConfig.PLATFORM_ADMIN);
        return codici;
    }

    private static void raccogli(AnnotatedElement elemento, Set<String> codici) {
        PreAuthorize annotazione = elemento.getAnnotation(PreAuthorize.class);
        if (annotazione != null) {
            Matcher m = AUTORITA.matcher(annotazione.value());
            while (m.find()) {
                codici.add(m.group(1));
            }
        }
    }

    @Test
    void everyAuthorityCheckedByAnEndpointIsInTheCatalog() throws Exception {
        Set<String> usati = codiciUsatiDagliEndpoint();

        // Le voci di menu sono permessi del catalogo di produzione: un modulo ne usa il codice nei suoi endpoint.
        CatalogoPermessi completo = new CatalogoPermessi(List.of(new PermessiNucleo(), new PermessiMenu(),
                new it.civilbeefy.api.attrezzature.PermessiAttrezzature(),
                new it.civilbeefy.api.fornitori.PermessiFornitori()));
        assertThat(usati).isNotEmpty();
        assertThat(usati).allSatisfy(codice -> assertThat(completo.contiene(codice))
                .as("il permesso %s è usato da un endpoint ma manca dal catalogo", codice).isTrue());
    }

    @Test
    void everyCatalogPermissionIsCheckedByAnEndpointUnlessInterfaceOnly() throws Exception {
        Set<String> usati = codiciUsatiDagliEndpoint();

        assertThat(catalogo.tutti().stream().filter(p -> !p.soloInterfaccia()).map(DefinizionePermesso::codice))
                .allSatisfy(codice -> assertThat(usati)
                        .as("il permesso %s è nel catalogo ma nessun endpoint lo controlla", codice)
                        .contains(codice));
    }

    @Test
    void rolesManageEUnPermessoVeroControllatoDaiRuoli() {
        assertThat(catalogo.trova("roles:manage")).hasValueSatisfying(p -> assertThat(p.soloInterfaccia()).isFalse());
    }

    @Test
    void theCatalogCoversEveryValueOfThePermissionEnum() {
        assertThat(catalogo.tutti().stream().map(DefinizionePermesso::codice))
                .containsExactlyInAnyOrderElementsOf(Arrays.stream(Permesso.values()).map(Permesso::code).toList());
    }

    @Test
    void aModuleAddsItsPermissionsWithoutTouchingTheCore() {
        ContributoCatalogo modulo = () -> List.of(
                DefinizionePermesso.di("cantieri:view", "cantieri", LivelloPermesso.VIEW, "Vedere i cantieri"),
                DefinizionePermesso.di("cantieri:approve", "cantieri", LivelloPermesso.APPROVE, "Approvare")
                        .implicando("cantieri:view").conAmbito());

        CatalogoPermessi esteso = new CatalogoPermessi(List.of(new PermessiNucleo(), modulo));

        assertThat(esteso.tutti()).hasSize(catalogo.tutti().size() + 2);
        assertThat(esteso.trova("cantieri:approve")).get().extracting(DefinizionePermesso::ambitoApplicabile)
                .isEqualTo(true);
    }

    @Test
    void duplicateOrDanglingDefinitionsAreRejected() {
        ContributoCatalogo duplicato = () -> List.of(
                DefinizionePermesso.di("users:manage", "altro", LivelloPermesso.MANAGE, "Doppione"));
        ContributoCatalogo orfano = () -> List.of(
                DefinizionePermesso.di("cantieri:edit", "cantieri", LivelloPermesso.EDIT, "Modificare")
                        .implicando("cantieri:view"));

        assertThatThrownBy(() -> new CatalogoPermessi(List.of(new PermessiNucleo(), duplicato)))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("users:manage");
        assertThatThrownBy(() -> new CatalogoPermessi(List.of(new PermessiNucleo(), orfano)))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("cantieri:view");
    }

    @Test
    void malformedCodesAreRejected() {
        assertThatThrownBy(() -> DefinizionePermesso.di("SenzaDuePunti", "m", LivelloPermesso.VIEW, "x"))
                .isInstanceOf(IllegalArgumentException.class);
    }
}
