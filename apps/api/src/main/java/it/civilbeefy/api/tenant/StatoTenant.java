package it.civilbeefy.api.tenant;

/** Stato del tenant. Salvato in minuscolo. */
public enum StatoTenant {
    ACTIVE,
    SUSPENDED,
    EXPIRED,
    /** Fine rapporto: utenti bloccati, dati conservati, fuori dall'elenco predefinito della console. */
    ARCHIVED
}
