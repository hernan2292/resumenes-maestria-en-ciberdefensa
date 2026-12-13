// Generación y consumo del Ticket Criptográfico de Delegación Temporal
// (TCDT), Sección 3.1. Corrige el ejemplo original de la spec (adenda
// punto 10): usa X25519/Ed25519 reales (@noble/curves) en vez de ECDH
// P-256 de WebCrypto, y firma un mensaje que incluye 'scope'/'scopeLabel'
// (adenda punto 2) para que no puedan alterarse después de firmados.
// Formato v1 (adenda puntos 21-23): prefijo de dominio + nonce anti-replay,
// la categoría viaja cifrada con K_enc y el médico verifica la firma.
// Formato v2 (adenda punto 26): firma híbrida Ed25519 + ML-DSA-65 sobre el
// mismo mensaje; el ticket sólo es válido si verifican las dos.
import {
  eciesEncrypt,
  eciesDecrypt,
  sign,
  verify,
  pqSign,
  pqVerify,
  type RecipientPublicKeys,
  type RecipientSecretKeys,
} from './keyExchange';
import { encryptSmall, decryptSmall } from './aesGcm';
import { computeScopeLabelHex } from './sseCore';
import type { ActiveDelegationForDoctorResponse } from '../api/types';
import {
  bytesToHex,
  hexToBytes,
  toRFC3339NoMillis,
  concatBytes,
  utf8ToBytes,
  bytesToBase64,
  base64ToBytes,
  randomBytes,
} from './encoding';

/** Debe coincidir con DelegationSigningDomain en delegation_service.go. */
const SIGNING_DOMAIN = 'osa-delegation-v2';

export type DelegationScope = 'all' | 'restricted';

/** Todos los campos que cubre la firma del paciente. */
export interface SignedDelegationFields {
  nonceHex: string;
  doctorId: string;
  scope: DelegationScope;
  scopeLabelHex: string; // "" si scope = "all"
  scopeNameEncryptedB64: string; // "" si scope = "all"
  validFrom: string; // RFC3339 sin milisegundos — ver encoding.ts
  validUntil: string;
  encryptedKeysForDoctorB64: string;
}

export interface DelegationTicketDraft extends SignedDelegationFields {
  patientSignatureHex: string; // Ed25519, 64 B
  patientPqSignatureB64: string; // ML-DSA-65, 3309 B
}

/**
 * Debe producir BYTE A BYTE el mismo mensaje que
 * server/internal/service/delegation_service.go:CanonicalSigningMessage.
 * Cualquier cambio acá requiere el cambio espejo del lado del servidor.
 */
function canonicalSigningMessage(patientId: string, f: SignedDelegationFields): Uint8Array {
  const msg = [
    SIGNING_DOMAIN,
    f.nonceHex,
    patientId,
    f.doctorId,
    f.scope,
    f.scopeLabelHex,
    f.scopeNameEncryptedB64,
    f.validFrom,
    f.validUntil,
    f.encryptedKeysForDoctorB64,
  ].join('|');
  return utf8ToBytes(msg);
}

export interface CreateDelegationParams {
  patientId: string;
  doctorId: string;
  doctorPublicKeys: RecipientPublicKeys; // X25519 (+ ML-KEM-768), vía GET /users/by-code/{code}
  patientSigningSecretKey: Uint8Array; // Ed25519 SK del paciente, sólo en RAM
  patientPqSigningSecretKey: Uint8Array; // ML-DSA-65 SK del paciente, sólo en RAM
  kIdx: Uint8Array;
  kEnc: Uint8Array;
  /** Categoría a la que se restringe el acceso; vacía o ausente = todo el historial. */
  category?: string;
  durationMinutes: number; // se valida <=120 también en el servidor (adenda punto 12)
}

export async function createDelegationTicket(params: CreateDelegationParams): Promise<DelegationTicketDraft> {
  if (params.durationMinutes <= 0 || params.durationMinutes > 120) {
    throw new Error('la duración de la delegación debe estar entre 1 y 120 minutos');
  }

  const now = new Date();
  const validFrom = toRFC3339NoMillis(now);
  const validUntil = toRFC3339NoMillis(new Date(now.getTime() + params.durationMinutes * 60_000));

  const keyBundle = concatBytes(params.kIdx, params.kEnc); // 64 bytes: K_idx(32) || K_enc(32)
  const encryptedKeys = await eciesEncrypt(params.doctorPublicKeys, keyBundle, 'delegation-keys');

  // El servidor sólo recibe la etiqueta opaca (para filtrar) y el nombre
  // cifrado con K_enc (para mostrarlo al paciente y al médico): nunca la
  // categoría en claro (adenda punto 22).
  const category = params.category?.trim().toLowerCase() ?? '';
  const restricted = category !== '';

  const fields: SignedDelegationFields = {
    nonceHex: bytesToHex(randomBytes(16)),
    doctorId: params.doctorId,
    scope: restricted ? 'restricted' : 'all',
    scopeLabelHex: restricted ? computeScopeLabelHex(params.kIdx, category) : '',
    scopeNameEncryptedB64: restricted ? bytesToBase64(await encryptSmall(params.kEnc, utf8ToBytes(category))) : '',
    validFrom,
    validUntil,
    encryptedKeysForDoctorB64: bytesToBase64(encryptedKeys),
  };
  const message = canonicalSigningMessage(params.patientId, fields);
  return {
    ...fields,
    patientSignatureHex: bytesToHex(sign(message, params.patientSigningSecretKey)),
    patientPqSignatureB64: bytesToBase64(pqSign(message, params.patientPqSigningSecretKey)),
  };
}

/** Cuerpo de POST /api/v1/delegations a partir de un ticket firmado. */
export function delegationRequestBody(draft: DelegationTicketDraft) {
  return {
    doctor_id: draft.doctorId,
    nonce_hex: draft.nonceHex,
    scope: draft.scope,
    scope_label_hex: draft.scopeLabelHex || undefined,
    scope_name_encrypted_base64: draft.scopeNameEncryptedB64 || undefined,
    encrypted_keys_for_doctor_base64: draft.encryptedKeysForDoctorB64,
    valid_from: draft.validFrom,
    valid_until: draft.validUntil,
    patient_signature_hex: draft.patientSignatureHex,
    patient_pq_signature_base64: draft.patientPqSignatureB64,
  };
}

/**
 * Verificación del lado del médico (adenda puntos 23 y 26): antes de usar
 * las claves, reconstruye el mensaje con los campos que devolvió el
 * servidor y verifica LAS DOS firmas del paciente (Ed25519 y ML-DSA-65).
 * Detecta un servidor que haya alterado el alcance o el vencimiento, o que
 * entregue un sobre que no firmó el paciente.
 */
export function verifyDelegationTicket(
  ticket: DelegationTicketDraft,
  patientId: string,
  patientSigningPublicKey: Uint8Array,
  patientPqSigningPublicKey: Uint8Array
): boolean {
  try {
    const message = canonicalSigningMessage(patientId, ticket);
    return (
      verify(hexToBytes(ticket.patientSignatureHex), message, patientSigningPublicKey) &&
      pqVerify(base64ToBytes(ticket.patientPqSignatureB64), message, patientPqSigningPublicKey)
    );
  } catch {
    return false;
  }
}

/** Reconstruye el ticket firmado a partir de la respuesta de GET /delegations/active. */
export function ticketFromActiveDelegation(active: ActiveDelegationForDoctorResponse): DelegationTicketDraft {
  return {
    nonceHex: active.nonce_hex,
    doctorId: active.doctor_id,
    scope: active.scope,
    scopeLabelHex: active.scope_label_hex ?? '',
    scopeNameEncryptedB64: active.scope_name_encrypted_base64 ?? '',
    validFrom: active.valid_from,
    validUntil: active.valid_until,
    encryptedKeysForDoctorB64: active.encrypted_keys_for_doctor_base64,
    patientSignatureHex: active.patient_signature_hex,
    patientPqSignatureB64: active.patient_pq_signature_base64,
  };
}

/** Nombre de la categoría de una delegación restringida, descifrado con K_enc. */
export async function decryptScopeName(kEnc: Uint8Array, scopeNameEncryptedB64: string): Promise<string> {
  return new TextDecoder().decode(await decryptSmall(kEnc, base64ToBytes(scopeNameEncryptedB64)));
}

export interface UnwrappedDelegationKeys {
  kIdx: Uint8Array;
  kEnc: Uint8Array;
}

/** El médico descifra localmente K_idx||K_enc con sus claves privadas
 * X25519 y ML-KEM-768 (sólo en RAM, ver CryptoSessionContext.tsx). Nunca
 * se persiste. */
export async function unwrapDelegationKeys(
  doctorKeys: RecipientSecretKeys,
  encryptedKeysForDoctorB64: string
): Promise<UnwrappedDelegationKeys> {
  const raw = base64ToBytes(encryptedKeysForDoctorB64);
  const bundle = await eciesDecrypt(doctorKeys, raw, 'delegation-keys');
  if (bundle.length !== 64) {
    throw new Error('bundle de claves de delegación con longitud inesperada');
  }
  return { kIdx: bundle.slice(0, 32), kEnc: bundle.slice(32, 64) };
}
