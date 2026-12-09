package it.civilbeefy.api.allegati;

import java.util.UUID;

/**
 * Pubblicato quando un allegato è stato confermato (file arrivato nell'archivio). I moduli di dominio vi si agganciano
 * per elaborare il file sul server, ad esempio la lettura dei DDT con l'IA (ADR 0044), senza che {@code allegati/}
 * li conosca.
 */
public record AllegatoConfermato(UUID tenantId, String entityType, UUID entityId, String userId) {
}
