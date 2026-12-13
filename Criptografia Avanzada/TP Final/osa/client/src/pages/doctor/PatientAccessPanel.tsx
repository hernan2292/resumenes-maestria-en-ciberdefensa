// Consumo de una delegación (Sección 3.1, paso "GET /api/v1/delegations/active"):
// el médico busca al paciente por su código público (nunca por email —
// adenda punto 15), pide la delegación vigente y descifra localmente
// K_idx||K_enc con su propia SK_med. Nada de esto pasa nunca en claro por
// el servidor. Antes de usar las claves verifica la firma Ed25519 del
// paciente (adenda punto 23): no le alcanza con que el servidor la haya
// validado al crear la delegación.
import { useEffect, useState } from 'react';
import { useCryptoSession } from '../../context/CryptoSessionContext';
import { useAuth } from '../../context/AuthContext';
import { ApiError } from '../../api/client';
import type { ActiveDelegationForDoctorResponse, PublicUserResponse } from '../../api/types';
import { base64ToBytes } from '../../crypto/encoding';
import {
  decryptScopeName,
  ticketFromActiveDelegation,
  unwrapDelegationKeys,
  verifyDelegationTicket,
} from '../../crypto/delegationCrypto';
import Icon from '../../components/Icon';
import Notice from '../../components/Notice';
import { formatMs, shortId } from '../../ui/format';

function minutesLeft(iso: string): number {
  return Math.max(0, Math.round((new Date(iso).getTime() - Date.now()) / 60000));
}

export default function PatientAccessPanel() {
  const session = useCryptoSession();
  const { api } = useAuth();
  const keys = session.doctorKeys!;

  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [needsMfa, setNeedsMfa] = useState(false);

  // Fuerza re-render cada segundo para que las cuentas regresivas avancen.
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, []);

  const onConsume = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setNeedsMfa(false);
    setBusy(true);
    try {
      const patient = await api.get<PublicUserResponse>(`/api/v1/users/by-code/${code.trim()}`);
      if (patient.role !== 'patient') {
        throw new ApiError(400, 'El código no corresponde a un paciente');
      }
      const active = await api.get<ActiveDelegationForDoctorResponse>(
        `/api/v1/delegations/active?patient_id=${patient.user_id}`
      );
      const ticket = ticketFromActiveDelegation(active);
      if (
        ticket.doctorId !== session.userId ||
        !patient.pq_signing_public_key_base64 ||
        !verifyDelegationTicket(
          ticket,
          patient.user_id,
          base64ToBytes(patient.signing_public_key_base64),
          base64ToBytes(patient.pq_signing_public_key_base64)
        )
      ) {
        throw new ApiError(400, 'Las firmas del paciente (Ed25519 y ML-DSA-65) no coinciden con la delegación recibida: no se usan sus claves.');
      }
      const unwrapped = await unwrapDelegationKeys(keys, active.encrypted_keys_for_doctor_base64);
      const scopeName = active.scope_name_encrypted_base64
        ? await decryptScopeName(unwrapped.kEnc, active.scope_name_encrypted_base64)
        : 'todo el historial';
      session.storeConsumedDelegation({
        delegationId: active.id,
        patientId: patient.user_id,
        kIdx: unwrapped.kIdx,
        kEnc: unwrapped.kEnc,
        validUntil: active.valid_until,
      });
      setMsg(`Acceso consumido: paciente ${code.trim()}, alcance "${scopeName}", firmas Ed25519 y ML-DSA verificadas, vence en ${minutesLeft(active.valid_until)} min.`);
      setCode('');
    } catch (err) {
      if (err instanceof ApiError && err.status === 428) {
        setNeedsMfa(true);
        setMsg('Tu cuenta necesita segundo factor (TOTP) activado antes de poder consumir delegaciones (adenda punto 18).');
      } else if (err instanceof ApiError && err.status === 404) {
        setMsg('Ese paciente no te otorgó acceso vigente en este momento.');
      } else {
        setMsg(err instanceof ApiError ? `Error: ${err.message}` : 'Error consumiendo la delegación');
      }
    } finally {
      setBusy(false);
    }
  };

  const activeSessions = session.listConsumedDelegations();

  return (
    <div>
      <div className="panel">
        <div className="panel-head">
          <div className="panel-head-main">
            <span className="panel-icon">
              <Icon name="key" size={20} />
            </span>
            <div>
              <h2>Acceder a un paciente</h2>
              <p>
                Ingresá el código público del paciente. Si te otorgó acceso, las claves se descifran sólo en este
                navegador con tu clave privada.
              </p>
            </div>
          </div>
        </div>
        <form onSubmit={onConsume} className="inline-form">
          <label style={{ flex: 1, minWidth: 220 }}>
            Código público del paciente
            <input required placeholder="BPM-XXXX-XXXX" value={code} onChange={(e) => setCode(e.target.value)} />
          </label>
          <button type="submit" disabled={busy}>
            <Icon name="key" size={16} />
            {busy ? 'Consultando…' : 'Consumir delegación'}
          </button>
        </form>
        {msg && <Notice kind={msg.startsWith('Acceso consumido') ? 'success' : 'error'}>{msg}</Notice>}
        {needsMfa && <p className="empty-note">Activalo en la pestaña «Seguridad» y volvé a intentar.</p>}
      </div>

      <div className="panel">
        <div className="panel-head">
          <div className="panel-head-main">
            <span className="panel-icon">
              <Icon name="clock" size={20} />
            </span>
            <div>
              <h2>Sesiones de acceso activas</h2>
              <p>Las claves de cada paciente se borran de memoria automáticamente al vencer el permiso.</p>
            </div>
          </div>
        </div>
        {activeSessions.length === 0 && (
          <div className="empty-state">
            <div className="empty-state-icon">
              <Icon name="users" size={24} />
            </div>
            <strong>Sin accesos activos</strong>
            <p>Todavía no consumiste ninguna delegación en esta sesión.</p>
          </div>
        )}
        <div className="entry-list">
          {activeSessions.map((s) => {
            const remaining = new Date(s.validUntil).getTime() - Date.now();
            const lowTime = remaining < 5 * 60 * 1000;
            return (
              <div className="entry" key={s.patientId}>
                <div className="entry-header">
                  <div className="entry-main">
                    <span className="doc-icon">
                      <Icon name="user" size={20} />
                    </span>
                    <div className="entry-text">
                      <div className="entry-title">Paciente {shortId(s.patientId)}</div>
                      <div className="entry-meta">
                        vence en <span className={`countdown${lowTime ? ' warn' : ''}`}>{formatMs(remaining)}</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
