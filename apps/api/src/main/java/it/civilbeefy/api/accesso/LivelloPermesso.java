package it.civilbeefy.api.accesso;

/** Livello di un permesso nel catalogo: serve all'editor dei ruoli per raggrupparli, non cambia i controlli. */
public enum LivelloPermesso {
    VIEW,
    EDIT,
    APPROVE,
    MANAGE
}
