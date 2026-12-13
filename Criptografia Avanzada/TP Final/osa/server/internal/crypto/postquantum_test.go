package crypto

import (
	"crypto/mldsa"
	"crypto/mlkem"
	"testing"
)

func TestValidatePQPublicKeys(t *testing.T) {
	dk, err := mlkem.GenerateKey768()
	if err != nil {
		t.Fatal(err)
	}
	sk, err := mldsa.GenerateKey(mldsa.MLDSA65())
	if err != nil {
		t.Fatal(err)
	}
	kem, sig := dk.EncapsulationKey().Bytes(), sk.PublicKey().Bytes()

	if err := ValidatePQPublicKeys(kem, sig); err != nil {
		t.Fatalf("claves válidas rechazadas: %v", err)
	}
	if ValidatePQPublicKeys(kem[:100], sig) == nil {
		t.Error("una clave ML-KEM truncada debe rechazarse")
	}
	if ValidatePQPublicKeys(kem, sig[:100]) == nil {
		t.Error("una clave ML-DSA truncada debe rechazarse")
	}
	if ValidatePQPublicKeys(sig, kem) == nil {
		t.Error("claves intercambiadas deben rechazarse")
	}
}

func TestVerifyMLDSA65(t *testing.T) {
	sk, err := mldsa.GenerateKey(mldsa.MLDSA65())
	if err != nil {
		t.Fatal(err)
	}
	msg := []byte("osa-delegation-v2|...")
	signature, err := sk.Sign(nil, msg, &mldsa.Options{})
	if err != nil {
		t.Fatal(err)
	}
	pk := sk.PublicKey().Bytes()

	if !VerifyMLDSA65(pk, msg, signature) {
		t.Fatal("una firma válida debe verificar")
	}
	if VerifyMLDSA65(pk, []byte("osa-delegation-v2|otro"), signature) {
		t.Error("un mensaje alterado no debe verificar")
	}
	tampered := append([]byte(nil), signature...)
	tampered[10] ^= 1
	if VerifyMLDSA65(pk, msg, tampered) {
		t.Error("una firma alterada no debe verificar")
	}
}
