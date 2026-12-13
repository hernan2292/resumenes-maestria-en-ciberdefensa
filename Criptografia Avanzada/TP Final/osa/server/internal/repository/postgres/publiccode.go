package postgres

import (
	"crypto/rand"
	"fmt"
)

// GeneratePublicCode crea un identificador público no adivinable (40 bits de
// entropía: 8 caracteres de 5 bits; como 256 es múltiplo de 32, b%32 no
// introduce sesgo) con el formato BPM-XXXX-XXXX (las cuentas creadas antes del cambio de
// nombre conservan su código OSA-XXXX-XXXX, que sigue siendo válido) usando el alfabeto Crockford
// Base32 (sin caracteres ambiguos como 0/O, 1/I/L), pensado para
// compartirse de palabra o por QR en el consultorio (adenda punto 15).
func GeneratePublicCode() (string, error) {
	const alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ" // sin I, L, O, U
	buf := make([]byte, 8)
	if _, err := rand.Read(buf); err != nil {
		return "", fmt.Errorf("generando public_code: %w", err)
	}
	out := make([]byte, 8)
	for i, b := range buf {
		out[i] = alphabet[int(b)%len(alphabet)]
	}
	return fmt.Sprintf("BPM-%s-%s", out[:4], out[4:]), nil
}
