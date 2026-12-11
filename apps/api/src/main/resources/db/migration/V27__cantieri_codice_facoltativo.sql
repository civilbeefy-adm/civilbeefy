-- Il codice del cantiere è facoltativo: vuoto = non indicato. L'unicità vale solo per i codici indicati
-- (due cantieri senza codice non si bloccano a vicenda).
DROP INDEX sites_code_uq;
CREATE UNIQUE INDEX sites_code_uq ON sites (tenant_id, code) WHERE deleted_at IS NULL AND code <> '';
