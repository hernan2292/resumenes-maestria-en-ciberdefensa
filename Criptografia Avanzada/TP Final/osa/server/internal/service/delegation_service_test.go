package service

import (
	"bytes"
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
)

func TestCanonicalSigningMessage_IsDeterministic(t *testing.T) {
	in := CreateDelegationInput{
		PatientID:              uuid.New(),
		DoctorID:               uuid.New(),
		Scope:                  "cardiologia",
		ScopeLabel:             []byte{1, 2, 3},
		EncryptedKeysForDoctor: []byte{4, 5, 6, 7},
		ValidFrom:              time.Date(2026, 1, 1, 10, 0, 0, 0, time.UTC),
		ValidUntil:             time.Date(2026, 1, 1, 10, 45, 0, 0, time.UTC),
	}
	m1 := CanonicalSigningMessage(in)
	m2 := CanonicalSigningMessage(in)
	if string(m1) != string(m2) {
		t.Fatal("el mensaje canónico debe ser determinístico para las mismas entradas")
	}
}

func TestCanonicalSigningMessage_ScopeTamperingChangesMessage(t *testing.T) {
	base := CreateDelegationInput{
		PatientID:              uuid.New(),
		DoctorID:               uuid.New(),
		Scope:                  "all",
		EncryptedKeysForDoctor: []byte{1, 2, 3},
		ValidFrom:              time.Now(),
		ValidUntil:             time.Now().Add(30 * time.Minute),
	}
	tampered := base
	tampered.Scope = "cardiologia" // un atacante intentando ampliar/angostar el alcance post-firma

	if string(CanonicalSigningMessage(base)) == string(CanonicalSigningMessage(tampered)) {
		t.Fatal("cambiar el scope debe cambiar el mensaje firmado (previene tampering silencioso, ver adenda punto 2)")
	}
}

// TestCreate_RejectsOverMaxDuration ejercita el DelegationService real (sin
// mocks): la validación de duración (adenda punto 12) corre antes de
// cualquier acceso a repositorio, así que un *DelegationService{} con
// dependencias nil es suficiente para probarla end-to-end sin base de
// datos.
func TestCreate_RejectsOverMaxDuration(t *testing.T) {
	s := &DelegationService{}
	from := time.Now()
	_, err := s.Create(context.Background(), CreateDelegationInput{
		PatientID:              uuid.New(),
		DoctorID:               uuid.New(),
		Scope:                  "all",
		EncryptedKeysForDoctor: []byte{1},
		ValidFrom:              from,
		ValidUntil:             from.Add(121 * time.Minute),
		PatientSignature:       []byte{1},
	})
	if !errors.Is(err, ErrDurationTooLong) {
		t.Fatalf("esperaba ErrDurationTooLong, got %v", err)
	}
}

func TestCreate_RejectsInvertedTimeWindow(t *testing.T) {
	s := &DelegationService{}
	from := time.Now()
	_, err := s.Create(context.Background(), CreateDelegationInput{
		PatientID:              uuid.New(),
		DoctorID:               uuid.New(),
		EncryptedKeysForDoctor: []byte{1},
		ValidFrom:              from,
		ValidUntil:             from.Add(-1 * time.Minute),
		PatientSignature:       []byte{1},
	})
	if !errors.Is(err, ErrInvalidTimeWindow) {
		t.Fatalf("esperaba ErrInvalidTimeWindow, got %v", err)
	}
}

func TestCreate_RejectsValidFromTooFarInPast(t *testing.T) {
	s := &DelegationService{}
	from := time.Now().Add(-1 * time.Hour)
	_, err := s.Create(context.Background(), CreateDelegationInput{
		PatientID:              uuid.New(),
		DoctorID:               uuid.New(),
		EncryptedKeysForDoctor: []byte{1},
		ValidFrom:              from,
		ValidUntil:             from.Add(30 * time.Minute),
		PatientSignature:       []byte{1},
	})
	if !errors.Is(err, ErrInvalidTimeWindow) {
		t.Fatalf("esperaba ErrInvalidTimeWindow por ValidFrom muy en el pasado, got %v", err)
	}
}

func TestCanonicalSigningMessage_HasDomainPrefixAndBindsNonce(t *testing.T) {
	base := CreateDelegationInput{
		PatientID:              uuid.New(),
		DoctorID:               uuid.New(),
		Nonce:                  bytes.Repeat([]byte{0xAA}, 16),
		Scope:                  "all",
		EncryptedKeysForDoctor: []byte{1, 2, 3},
		ValidFrom:              time.Now(),
		ValidUntil:             time.Now().Add(30 * time.Minute),
	}
	msg := string(CanonicalSigningMessage(base))
	if !strings.HasPrefix(msg, DelegationSigningDomain+"|") {
		t.Fatalf("el mensaje firmado debe empezar con el dominio %q, got %q", DelegationSigningDomain, msg)
	}
	other := base
	other.Nonce = bytes.Repeat([]byte{0xBB}, 16)
	if msg == string(CanonicalSigningMessage(other)) {
		t.Fatal("cambiar el nonce debe cambiar el mensaje firmado (adenda punto 21)")
	}
}

// validInput arma una entrada que pasa todas las validaciones previas al
// acceso a repositorio, para que cada test cambie sólo el campo que prueba.
func validInput() CreateDelegationInput {
	from := time.Now()
	return CreateDelegationInput{
		PatientID:              uuid.New(),
		DoctorID:               uuid.New(),
		Nonce:                  make([]byte, 16),
		Scope:                  "all",
		EncryptedKeysForDoctor: []byte{1},
		ValidFrom:              from,
		ValidUntil:             from.Add(30 * time.Minute),
		PatientSignature:       []byte{1},
	}
}

func TestCreate_RejectsInvalidNonce(t *testing.T) {
	in := validInput()
	in.Nonce = []byte{1, 2, 3}
	if _, err := (&DelegationService{}).Create(context.Background(), in); !errors.Is(err, ErrInvalidNonce) {
		t.Fatalf("esperaba ErrInvalidNonce, got %v", err)
	}
}

func TestCreate_RejectsInvalidScopeShapes(t *testing.T) {
	cases := map[string]func(*CreateDelegationInput){
		"categoría en claro": func(in *CreateDelegationInput) { in.Scope = "cardiologia" },
		"all con etiqueta":   func(in *CreateDelegationInput) { in.ScopeLabel = make([]byte, 32) },
		"restricted sin nombre cifrado": func(in *CreateDelegationInput) {
			in.Scope = "restricted"
			in.ScopeLabel = make([]byte, 32)
		},
		"restricted con etiqueta corta": func(in *CreateDelegationInput) {
			in.Scope = "restricted"
			in.ScopeLabel = []byte{1}
			in.ScopeNameEncrypted = []byte{1}
		},
	}
	for name, mutate := range cases {
		in := validInput()
		mutate(&in)
		if _, err := (&DelegationService{}).Create(context.Background(), in); !errors.Is(err, ErrInvalidScope) {
			t.Errorf("%s: esperaba ErrInvalidScope, got %v", name, err)
		}
	}
}

// TestCreate_RejectsMissingPQSignature: el ticket v2 exige las dos firmas
// (adenda punto 26). Una firma ML-DSA ausente o de tamaño incorrecto se
// rechaza antes de tocar la base.
func TestCreate_RejectsMissingPQSignature(t *testing.T) {
	in := validInput()
	in.PatientSignature = make([]byte, 64)
	for _, pq := range [][]byte{nil, make([]byte, 64), make([]byte, 3308)} {
		in.PatientPQSignature = pq
		if _, err := (&DelegationService{}).Create(context.Background(), in); !errors.Is(err, ErrInvalidSignature) {
			t.Errorf("firma ML-DSA de %d bytes: esperaba ErrInvalidSignature, got %v", len(pq), err)
		}
	}
}
