package crypto

import (
	"crypto/mldsa"
	"crypto/mlkem"
	"fmt"
)

// Claves y firmas poscuánticas (adenda punto 26). El servidor nunca
// encapsula ni descifra con ML-KEM: sólo valida que la clave pública que
// sube un cliente esté bien formada antes de entregársela a otros usuarios.
// Sí verifica firmas ML-DSA-65, la mitad poscuántica de la firma híbrida
// del ticket de delegación.

// ValidatePQPublicKeys comprueba que kem sea una clave de encapsulación
// ML-KEM-768 (FIPS 203) y sig una clave pública ML-DSA-65 (FIPS 204)
// válidas: tamaño y codificación, no sólo longitud.
func ValidatePQPublicKeys(kem, sig []byte) error {
	if _, err := mlkem.NewEncapsulationKey768(kem); err != nil {
		return fmt.Errorf("clave pública ML-KEM-768 inválida: %w", err)
	}
	if _, err := mldsa.NewPublicKey(mldsa.MLDSA65(), sig); err != nil {
		return fmt.Errorf("clave pública ML-DSA-65 inválida: %w", err)
	}
	return nil
}

// VerifyMLDSA65 verifica una firma ML-DSA-65 pura (contexto vacío), igual
// a la que produce ml_dsa65.sign de @noble/post-quantum en el navegador.
func VerifyMLDSA65(publicKey, message, signature []byte) bool {
	pk, err := mldsa.NewPublicKey(mldsa.MLDSA65(), publicKey)
	if err != nil {
		return false
	}
	return mldsa.Verify(pk, message, signature, nil) == nil
}
