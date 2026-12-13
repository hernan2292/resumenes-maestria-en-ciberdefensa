package service

import (
	"context"
	"crypto/ed25519"
	"encoding/base64"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"

	ossocrypto "github.com/osa-project/server/internal/crypto"
	"github.com/osa-project/server/internal/domain"
	"github.com/osa-project/server/internal/repository/postgres"
)

var (
	ErrUnauthorizedAccess  = errors.New("delegación expirada, revocada o inválida")
	ErrInvalidSignature    = errors.New("firma del paciente inválida")
	ErrDurationTooLong     = errors.New("la duración de la delegación excede el máximo permitido (120 minutos)")
	ErrInvalidTimeWindow   = errors.New("ventana de tiempo inválida")
	ErrInvalidScope        = errors.New("alcance inválido: 'all' sin etiqueta, o 'restricted' con etiqueta de 32 bytes y nombre cifrado")
	ErrInvalidNonce        = errors.New("ticket_nonce inválido: se esperan 16 bytes")
	ErrReplayedTicket      = errors.New("este ticket de delegación ya fue registrado")
)

// DelegationSigningDomain encabeza todo mensaje firmado de delegación
// (adenda punto 21): separa el dominio de estas firmas de cualquier otro
// uso de la clave Ed25519 del paciente y versiona el formato.
const DelegationSigningDomain = "osa-delegation-v2"

const (
	mldsa65SignatureSize    = 3309
	delegationNonceSize     = 16
	maxScopeNameEncryptedSz = 512
)

type DelegationService struct {
	delegations *postgres.DelegationRepository
	users       *postgres.UserRepository
	audit       *postgres.AuditRepository
}

func NewDelegationService(d *postgres.DelegationRepository, u *postgres.UserRepository, a *postgres.AuditRepository) *DelegationService {
	return &DelegationService{delegations: d, users: u, audit: a}
}

type CreateDelegationInput struct {
	PatientID              uuid.UUID
	DoctorID               uuid.UUID
	Nonce                  []byte
	Scope                  string // domain.ScopeAll o domain.ScopeRestricted
	ScopeLabel             []byte // nil si Scope == domain.ScopeAll
	ScopeNameEncrypted     []byte // nil si Scope == domain.ScopeAll
	EncryptedKeysForDoctor []byte
	ValidFrom              time.Time
	ValidUntil             time.Time
	PatientSignature       []byte // Ed25519
	PatientPQSignature     []byte // ML-DSA-65 sobre el mismo mensaje (adenda punto 26)
}

// CanonicalSigningMessage arma el mensaje que el paciente firma con su
// SK_sig_pac (Ed25519) en el navegador. Incluir 'scope' y 'scopeLabel' en
// el mensaje firmado (a diferencia del ejemplo de la Sección 6.2, que sólo
// firmaba patientId|doctorId|fechas|claves) evita que un servidor
// malicioso o comprometido pueda alterar el alcance de una delegación ya
// firmada sin invalidar la firma. El prefijo de dominio y el nonce se
// agregaron en la v1 (adenda punto 21). Debe coincidir byte a byte con
// canonicalSigningMessage de client/src/crypto/delegationCrypto.ts.
func CanonicalSigningMessage(in CreateDelegationInput) []byte {
	msg := fmt.Sprintf("%s|%x|%s|%s|%s|%x|%s|%s|%s|%s",
		DelegationSigningDomain,
		in.Nonce,
		in.PatientID.String(),
		in.DoctorID.String(),
		in.Scope,
		in.ScopeLabel,
		base64.StdEncoding.EncodeToString(in.ScopeNameEncrypted),
		in.ValidFrom.UTC().Format(time.RFC3339),
		in.ValidUntil.UTC().Format(time.RFC3339),
		base64.StdEncoding.EncodeToString(in.EncryptedKeysForDoctor),
	)
	return []byte(msg)
}

// validateScope exige una forma por cada modo de alcance: 'all' no lleva
// etiqueta ni nombre; 'restricted' lleva la etiqueta HMAC de 32 bytes y el
// nombre cifrado. Así el servidor nunca recibe la categoría en claro
// (adenda punto 22).
func validateScope(in CreateDelegationInput) error {
	switch in.Scope {
	case domain.ScopeAll:
		if in.ScopeLabel != nil || in.ScopeNameEncrypted != nil {
			return ErrInvalidScope
		}
	case domain.ScopeRestricted:
		if len(in.ScopeLabel) != 32 || len(in.ScopeNameEncrypted) == 0 || len(in.ScopeNameEncrypted) > maxScopeNameEncryptedSz {
			return ErrInvalidScope
		}
	default:
		return ErrInvalidScope
	}
	return nil
}

func (s *DelegationService) Create(ctx context.Context, in CreateDelegationInput) (*domain.AccessDelegation, error) {
	if !in.ValidUntil.After(in.ValidFrom) {
		return nil, ErrInvalidTimeWindow
	}
	if in.ValidUntil.Sub(in.ValidFrom) > domain.MaxDelegationDuration {
		return nil, ErrDurationTooLong
	}
	// Tolerancia de reloj de 2 minutos para no rechazar por drift de reloj
	// cliente/servidor, pero no se acepta un ValidFrom muy en el pasado
	// (evita "recalentar" delegaciones viejas) ni muy en el futuro.
	now := time.Now()
	if in.ValidFrom.Before(now.Add(-2*time.Minute)) || in.ValidFrom.After(now.Add(2*time.Minute)) {
		return nil, ErrInvalidTimeWindow
	}
	if len(in.Nonce) != delegationNonceSize {
		return nil, ErrInvalidNonce
	}
	if err := validateScope(in); err != nil {
		return nil, err
	}
	if len(in.PatientSignature) != ed25519.SignatureSize || len(in.PatientPQSignature) != mldsa65SignatureSize {
		return nil, ErrInvalidSignature
	}

	patient, err := s.users.GetByID(ctx, in.PatientID)
	if err != nil {
		return nil, fmt.Errorf("paciente no encontrado: %w", err)
	}
	if patient.Role != domain.RolePatient {
		return nil, fmt.Errorf("el emisor de la delegación debe ser un paciente")
	}
	doctor, err := s.users.GetByID(ctx, in.DoctorID)
	if err != nil {
		return nil, fmt.Errorf("médico no encontrado: %w", err)
	}
	if doctor.Role != domain.RoleDoctor && doctor.Role != domain.RoleClinicAdmin {
		return nil, fmt.Errorf("el destinatario debe ser médico o administrador de clínica")
	}

	msg := CanonicalSigningMessage(in)
	if len(patient.SigningPublicKey) != ed25519.PublicKeySize {
		return nil, ErrInvalidSignature
	}
	if !ed25519.Verify(ed25519.PublicKey(patient.SigningPublicKey), msg, in.PatientSignature) {
		return nil, ErrInvalidSignature
	}
	// Firma híbrida (adenda punto 26): también tiene que verificar la
	// ML-DSA-65. Un paciente sin clave poscuántica no puede delegar; el
	// cliente la registra en el login, así que en la práctica no ocurre.
	if patient.PQSigningPublicKey == nil || !ossocrypto.VerifyMLDSA65(patient.PQSigningPublicKey, msg, in.PatientPQSignature) {
		return nil, ErrInvalidSignature
	}

	d := &domain.AccessDelegation{
		PatientID:              in.PatientID,
		DoctorID:               in.DoctorID,
		Scope:                  in.Scope,
		ScopeLabel:             in.ScopeLabel,
		ScopeNameEncrypted:     in.ScopeNameEncrypted,
		Nonce:                  in.Nonce,
		EncryptedKeysForDoctor: in.EncryptedKeysForDoctor,
		ValidFrom:              in.ValidFrom,
		ValidUntil:             in.ValidUntil,
		PatientSignature:       in.PatientSignature,
		PatientPQSignature:     in.PatientPQSignature,
	}
	if err := s.delegations.Create(ctx, d); err != nil {
		if errors.Is(err, postgres.ErrDuplicateNonce) {
			return nil, ErrReplayedTicket
		}
		return nil, err
	}
	_ = s.audit.LogAccess(ctx, domain.AuditEntry{
		DelegationID: &d.ID,
		PatientID:    in.PatientID,
		AccessorID:   in.DoctorID,
		Action:       domain.AuditDelegationCreate,
	})
	return d, nil
}

func (s *DelegationService) Revoke(ctx context.Context, patientID, delegationID uuid.UUID) error {
	ok, err := s.delegations.Revoke(ctx, delegationID, patientID)
	if err != nil {
		return err
	}
	if !ok {
		return ErrUnauthorizedAccess
	}
	_ = s.audit.LogAccess(ctx, domain.AuditEntry{
		DelegationID: &delegationID,
		PatientID:    patientID,
		AccessorID:   patientID,
		Action:       domain.AuditDelegationRevoke,
	})
	return nil
}

func (s *DelegationService) ListActiveForPatient(ctx context.Context, patientID uuid.UUID) ([]domain.AccessDelegation, error) {
	return s.delegations.ListActiveForPatient(ctx, patientID)
}

func (s *DelegationService) GetActiveForDoctor(ctx context.Context, doctorID, patientID uuid.UUID) (*domain.AccessDelegation, error) {
	return s.delegations.GetActiveForDoctor(ctx, doctorID, patientID)
}

// ValidateActive es la comprobación "Zero-Trust" central (Sección 5.3): se
// re-valida en CADA request de búsqueda o descarga, nunca se confía en el
// resultado de una validación anterior dentro de la misma sesión.
func (s *DelegationService) ValidateActive(ctx context.Context, delegationID, doctorID, patientID uuid.UUID) (*domain.AccessDelegation, error) {
	d, err := s.delegations.GetByID(ctx, delegationID)
	if err != nil || d == nil {
		return nil, ErrUnauthorizedAccess
	}
	now := time.Now().UTC()
	if d.PatientID != patientID || d.DoctorID != doctorID || d.IsRevoked ||
		now.Before(d.ValidFrom) || now.After(d.ValidUntil) {
		return nil, ErrUnauthorizedAccess
	}
	return d, nil
}
