// Intercambio de claves y firmas. Clásico: X25519 y Ed25519 (adenda punto
// 10: @noble/curves en vez de WebCrypto P-256). Poscuántico (adenda punto
// 26): ML-KEM-768 (FIPS 203) y ML-DSA-65 (FIPS 204) vía @noble/post-quantum,
// siempre combinados con el clásico (esquema híbrido): la seguridad se
// mantiene mientras resista cualquiera de los dos. El servidor Go no hace
// KEM: sólo verifica firmas (crypto/ed25519 y crypto/mldsa); todo ECIES
// ocurre en los navegadores.
import { x25519, ed25519 } from '@noble/curves/ed25519.js';
import { ml_kem768 } from '@noble/post-quantum/ml-kem.js';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { base64ToBytes, concatBytes, randomBytes, utf8ToBytes } from './encoding';
import { encryptSmall, decryptSmall } from './aesGcm';

export interface X25519KeyPair {
  secretKey: Uint8Array;
  publicKey: Uint8Array;
}

export interface Ed25519KeyPair {
  secretKey: Uint8Array;
  publicKey: Uint8Array;
}

/** ML-KEM-768: publicKey 1184 B, secretKey 2400 B. */
export interface MlKemKeyPair {
  secretKey: Uint8Array;
  publicKey: Uint8Array;
}

/** ML-DSA-65: publicKey 1952 B, secretKey 4032 B, firma 3309 B. */
export interface MlDsaKeyPair {
  secretKey: Uint8Array;
  publicKey: Uint8Array;
}

/** Claves públicas de un destinatario de sobres. `mlkem` falta sólo en
 * cuentas anteriores a la adenda 26 que todavía no volvieron a iniciar
 * sesión; en ese caso el sobre se arma sólo con X25519 (v2). */
export interface RecipientPublicKeys {
  x25519: Uint8Array;
  mlkem?: Uint8Array;
}

/** Claves privadas para abrir sobres: la misma forma que DerivedKeys y que
 * las claves de sesión de paciente y médico. */
export interface RecipientSecretKeys {
  identity: X25519KeyPair;
  kemIdentity?: MlKemKeyPair;
}

/** Claves públicas de un usuario tal como las devuelve GET /users/by-code. */
export function recipientFromPublicUser(user: { public_key_base64: string; kem_public_key_base64?: string }): RecipientPublicKeys {
  return {
    x25519: base64ToBytes(user.public_key_base64),
    mlkem: user.kem_public_key_base64 ? base64ToBytes(user.kem_public_key_base64) : undefined,
  };
}

export function x25519KeygenFromSeed(seed: Uint8Array): X25519KeyPair {
  return x25519.keygen(seed);
}

export function ed25519KeygenFromSeed(seed: Uint8Array): Ed25519KeyPair {
  return ed25519.keygen(seed);
}

/** Determinística (FIPS 203 KeyGen_internal con d‖z = seed de 64 bytes). */
export function mlKemKeygenFromSeed(seed: Uint8Array): MlKemKeyPair {
  return ml_kem768.keygen(seed);
}

/** Determinística (FIPS 204 KeyGen_internal con ξ = seed de 32 bytes). */
export function mlDsaKeygenFromSeed(seed: Uint8Array): MlDsaKeyPair {
  return ml_dsa65.keygen(seed);
}

export function sign(message: Uint8Array, secretKey: Uint8Array): Uint8Array {
  return ed25519.sign(message, secretKey);
}

export function verify(signature: Uint8Array, message: Uint8Array, publicKey: Uint8Array): boolean {
  return ed25519.verify(signature, message, publicKey);
}

export function pqSign(message: Uint8Array, secretKey: Uint8Array): Uint8Array {
  return ml_dsa65.sign(message, secretKey);
}

export function pqVerify(signature: Uint8Array, message: Uint8Array, publicKey: Uint8Array): boolean {
  return ml_dsa65.verify(signature, message, publicKey);
}

/** Primer byte de un sobre híbrido. Los sobres v1/v2 no tienen versión
 * explícita: empiezan directamente con la clave efímera X25519. */
const HYBRID_ENVELOPE_VERSION = 0x03;
const MLKEM768_CIPHERTEXT_SIZE = 1088;

/**
 * Clave AES del sobre.
 *   v1: HKDF(S, info) — sólo para abrir sobres muy viejos.
 *   v2: HKDF(S, salt = E ‖ PK_dest, info) — adenda punto 24.
 *   v3 (híbrido, adenda punto 26): HKDF(S_x25519 ‖ S_mlkem,
 *       salt = E ‖ PK_dest ‖ ct_mlkem, info). Concatenar los dos secretos
 *       antes del KDF es el combinador estándar (como X-Wing o el
 *       X25519MLKEM768 de TLS): la clave es segura mientras al menos uno de
 *       los dos secretos lo sea.
 */
function eciesKey(ikm: Uint8Array, salt: Uint8Array | undefined, infoTag: string, version: 1 | 2 | 3): Uint8Array {
  const prefix = version === 1 ? 'osa/ecies' : `osa/ecies-v${version}`;
  return hkdf(sha256, ikm, salt, utf8ToBytes(`${prefix}/${infoTag}`), 32);
}

/**
 * ECIES sobre X25519, híbrido con ML-KEM-768 cuando el destinatario tiene
 * clave poscuántica. Formatos (autodescriptivos: quien tiene las SK
 * correspondientes los abre sin más contexto):
 *   v3: 0x03 ‖ E(32) ‖ ct_mlkem(1088) ‖ AES-GCM(iv(12) ‖ ct ‖ tag(16))
 *   v2: E(32) ‖ AES-GCM(iv ‖ ct ‖ tag)   (destinatario sin clave ML-KEM)
 * Se usa para el sobre de K_doc (Sección 4.1) y para el sobre de
 * K_idx‖K_enc de una delegación (Sección 3.1).
 */
export async function eciesEncrypt(recipient: RecipientPublicKeys, plaintext: Uint8Array, infoTag: string): Promise<Uint8Array> {
  const ephemeral = x25519KeygenFromSeed(randomBytes(32));
  const sharedX = x25519.getSharedSecret(ephemeral.secretKey, recipient.x25519);
  if (!recipient.mlkem) {
    const aesKey = eciesKey(sharedX, concatBytes(ephemeral.publicKey, recipient.x25519), infoTag, 2);
    return concatBytes(ephemeral.publicKey, await encryptSmall(aesKey, plaintext));
  }
  const { cipherText, sharedSecret } = ml_kem768.encapsulate(recipient.mlkem);
  const aesKey = eciesKey(
    concatBytes(sharedX, sharedSecret),
    concatBytes(ephemeral.publicKey, recipient.x25519, cipherText),
    infoTag,
    3
  );
  sharedX.fill(0);
  sharedSecret.fill(0);
  return concatBytes(new Uint8Array([HYBRID_ENVELOPE_VERSION]), ephemeral.publicKey, cipherText, await encryptSmall(aesKey, plaintext));
}

export async function eciesDecrypt(recipient: RecipientSecretKeys, envelope: Uint8Array, infoTag: string): Promise<Uint8Array> {
  const hybridLength = 1 + 32 + MLKEM768_CIPHERTEXT_SIZE + 28;
  if (recipient.kemIdentity && envelope[0] === HYBRID_ENVELOPE_VERSION && envelope.length >= hybridLength) {
    const ephemeralPublicKey = envelope.slice(1, 33);
    const kemCiphertext = envelope.slice(33, 33 + MLKEM768_CIPHERTEXT_SIZE);
    const sharedX = x25519.getSharedSecret(recipient.identity.secretKey, ephemeralPublicKey);
    const sharedK = ml_kem768.decapsulate(kemCiphertext, recipient.kemIdentity.secretKey);
    const aesKey = eciesKey(
      concatBytes(sharedX, sharedK),
      concatBytes(ephemeralPublicKey, recipient.identity.publicKey, kemCiphertext),
      infoTag,
      3
    );
    try {
      return await decryptSmall(aesKey, envelope.slice(33 + MLKEM768_CIPHERTEXT_SIZE));
    } catch {
      // Un sobre v2/v1 cuya clave efímera empiece por casualidad con 0x03
      // (1 en 256): se sigue con el formato clásico.
    }
  }
  return decryptClassic(recipient.identity, envelope, infoTag);
}

async function decryptClassic(identity: X25519KeyPair, envelope: Uint8Array, infoTag: string): Promise<Uint8Array> {
  if (envelope.length < 32) {
    throw new Error('sobre ECIES demasiado corto');
  }
  const ephemeralPublicKey = envelope.slice(0, 32);
  const ciphertext = envelope.slice(32);
  const shared = x25519.getSharedSecret(identity.secretKey, ephemeralPublicKey);
  try {
    return await decryptSmall(eciesKey(shared, concatBytes(ephemeralPublicKey, identity.publicKey), infoTag, 2), ciphertext);
  } catch {
    // Sobre anterior a la v2: el tag GCM no verifica con la clave v2, así que
    // se prueba la derivación v1. Una rotación de clave maestra re-envuelve
    // todo con la versión vigente.
    return decryptSmall(eciesKey(shared, undefined, infoTag, 1), ciphertext);
  }
}
