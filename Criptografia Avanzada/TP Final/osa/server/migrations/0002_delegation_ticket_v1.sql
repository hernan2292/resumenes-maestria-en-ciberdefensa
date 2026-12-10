-- Ticket de delegación v1 (adenda puntos 21 y 22):
--   * ticket_nonce: 16 bytes aleatorios elegidos por el paciente e incluidos
--     en el mensaje firmado. El índice único hace que el mismo ticket
--     firmado no pueda registrarse dos veces (replay).
--   * scope_name_encrypted: el nombre de la categoría cifrado con K_enc
--     (AES-256-GCM). La columna scope pasa a ser sólo 'all' o 'restricted':
--     el servidor ya no ve la especialidad en claro, sólo la etiqueta opaca.

ALTER TABLE access_delegations
    ADD COLUMN ticket_nonce         BYTEA,
    ADD COLUMN scope_name_encrypted BYTEA;

-- Las delegaciones existentes se firmaron con el formato anterior y pueden
-- tener la categoría en claro: se revocan (duran como máximo 120 minutos de
-- todos modos) y se borra el nombre en claro.
UPDATE access_delegations
SET is_revoked = TRUE,
    scope = CASE WHEN scope = 'all' THEN 'all' ELSE 'restricted' END;

ALTER TABLE access_delegations
    ADD CONSTRAINT chk_delegation_scope CHECK (scope IN ('all', 'restricted'));

CREATE UNIQUE INDEX idx_delegations_ticket_nonce ON access_delegations(ticket_nonce);
