package it.civilbeefy.api.accesso;

import java.util.List;

import org.springframework.stereotype.Component;

/**
 * Permessi delle voci di menu (vedere e modificare, due per voce): il contributo del catalogo costruito da
 * {@link VociMenu}. Decidono cosa mostra il menu; quando il modulo della voce esiste (es. i cantieri) lo stesso codice
 * è anche controllato dai suoi endpoint con {@code hasAuthority}, senza dichiararlo una seconda volta.
 */
@Component
class PermessiMenu implements ContributoCatalogo {

    @Override
    public List<DefinizionePermesso> permessi() {
        return VociMenu.TUTTE.stream().flatMap(v -> java.util.stream.Stream.of(
                DefinizionePermesso.di(v.vedere(), v.modulo(), LivelloPermesso.VIEW, v.etichetta())
                        .soloPerInterfaccia(),
                DefinizionePermesso.di(v.modificare(), v.modulo(), LivelloPermesso.EDIT, v.etichetta() + " (modifica)")
                        .implicando(v.vedere()).soloPerInterfaccia())).toList();
    }
}
