-- Ruolo applicativo per i test: non superuser e non proprietario delle tabelle,
-- così la Row Level Security si applica come in produzione.
CREATE ROLE civil_beefy_app LOGIN PASSWORD 'civil_beefy_app' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
