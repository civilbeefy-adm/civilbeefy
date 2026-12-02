package it.civilbeefy.api.rilasci;

import java.time.Instant;
import java.util.regex.Pattern;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Download dell'app (pagina pubblica /app-desktop, ADR 0024): APK Android e installer Windows.
 * Pubblico come la pagina: non espone dati di nessuna azienda e i pacchetti non contengono segreti.
 * Gli URL restituiti scadono in pochi minuti.
 */
@RestController
@RequestMapping("/api/releases")
public class RilascioController {

    /**
     * Il nome file arriva dal manifest nel bucket: solo {@code <commit>/<nome>.<estensione>}, mai un
     * percorso qualsiasi.
     */
    private static final Pattern APK = Pattern.compile("[A-Za-z0-9_-]+/[A-Za-z0-9._-]+\\.apk");
    private static final Pattern EXE = Pattern.compile("[A-Za-z0-9_-]+/[A-Za-z0-9._-]+\\.exe");
    private static final Pattern MSI = Pattern.compile("[A-Za-z0-9_-]+/[A-Za-z0-9._-]+\\.msi");

    private final ArchivioRilasci archivio;

    public RilascioController(ArchivioRilasci archivio) {
        this.archivio = archivio;
    }

    @GetMapping("/android")
    public ResponseEntity<RilascioAndroidDto> android() {
        return archivio.manifestAndroid()
                .filter(m -> m.file() != null && APK.matcher(m.file()).matches())
                .map(m -> {
                    ArchivioRilasci.UrlFirmato firmato = archivio.url(ArchivioRilasci.ANDROID, m.file());
                    return ResponseEntity.ok().header("Cache-Control", "no-store")
                            .body(new RilascioAndroidDto(m.version(), m.commit(), m.date(), nome(m.file()),
                                    m.size(), m.sha256(), firmato.url(), firmato.scadenza()));
                })
                .orElseGet(() -> ResponseEntity.notFound().build());
    }

    @GetMapping("/windows")
    public ResponseEntity<RilascioWindowsDto> windows() {
        return archivio.manifestWindows()
                .filter(m -> valida(m.setup(), EXE) && valida(m.msi(), MSI))
                .map(m -> {
                    ArchivioRilasci.UrlFirmato setup = archivio.url(ArchivioRilasci.WINDOWS, m.setup().file());
                    ArchivioRilasci.UrlFirmato msi = archivio.url(ArchivioRilasci.WINDOWS, m.msi().file());
                    Instant scadenza = setup.scadenza().isBefore(msi.scadenza()) ? setup.scadenza() : msi.scadenza();
                    return ResponseEntity.ok().header("Cache-Control", "no-store")
                            .body(new RilascioWindowsDto(m.version(), m.commit(), m.date(),
                                    pacchetto(m.setup(), setup), pacchetto(m.msi(), msi), scadenza));
                })
                .orElseGet(() -> ResponseEntity.notFound().build());
    }

    private static boolean valida(RilascioWindowsDto.Manifest.Voce voce, Pattern ammesso) {
        return voce != null && voce.file() != null && ammesso.matcher(voce.file()).matches();
    }

    private static RilascioWindowsDto.Pacchetto pacchetto(RilascioWindowsDto.Manifest.Voce voce,
                                                          ArchivioRilasci.UrlFirmato firmato) {
        return new RilascioWindowsDto.Pacchetto(nome(voce.file()), voce.size(), voce.sha256(), firmato.url());
    }

    /** Solo il nome del file, senza la cartella del commit. */
    private static String nome(String file) {
        return file.substring(file.lastIndexOf('/') + 1);
    }
}
