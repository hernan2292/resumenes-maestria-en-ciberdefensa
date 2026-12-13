-- Criptografía poscuántica híbrida (adenda punto 26):
--   * users.kem_public_key: ML-KEM-768 (1184 B), mitad poscuántica de los
--     sobres que otros cifran para este usuario.
--   * users.pq_signing_public_key: ML-DSA-65 (1952 B), mitad poscuántica de
--     la firma de delegaciones.
--   Ambas quedan NULL en cuentas existentes hasta su próximo login, cuando
--   el cliente las deriva de la contraseña y las registra.
--   * access_delegations.patient_pq_signature: firma ML-DSA-65 (3309 B) del
--     ticket v2, que se exige junto con la Ed25519.

ALTER TABLE users
    ADD COLUMN kem_public_key        BYTEA,
    ADD COLUMN pq_signing_public_key BYTEA;

ALTER TABLE access_delegations
    ADD COLUMN patient_pq_signature BYTEA;

-- Los tickets vigentes se firmaron sólo con Ed25519 (formato v1) y el
-- médico ahora exige las dos firmas: se revocan (duran a lo sumo 120 min).
UPDATE access_delegations SET is_revoked = TRUE WHERE is_revoked = FALSE;
