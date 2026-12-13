// Panel de control de privacidad del paciente (Sección 6.1.A): otorgar
// acceso temporal a un médico por su código público (nunca por email —
// adenda punto 15), ver quién tiene acceso vigente y revocar en 1 click
// ("botón de pánico").
import { useCallback, useEffect, useState } from 'react';
import { useCryptoSession } from '../../context/CryptoSessionContext';
import { useAuth } from '../../context/AuthContext';
import { ApiError } from '../../api/client';
import type { DelegationResponse, PublicUserResponse } from '../../api/types';
import { recipientFromPublicUser } from '../../crypto/keyExchange';
import { createDelegationTicket, decryptScopeName, delegationRequestBody } from '../../crypto/delegationCrypto';
import Icon from '../../components/Icon';
import Notice, { ResultNotice } from '../../components/Notice';
import { formatMs, shortId } from '../../ui/format';

const DURATION_PRESETS = [15, 30, 60, 120];

function msUntil(iso: string): number {
  return new Date(iso).getTime() - Date.now();
}

export default function DelegationsPanel() {
  const session = useCryptoSession();
  const { api } = useAuth();
  const keys = session.patientKeys!;

  const [delegations, setDelegations] = useState<DelegationResponse[]>([]);
  // Nombre de la categoría de cada delegación restringida, descifrado con
  // K_enc: el servidor sólo guarda el nombre cifrado (adenda punto 22).
  const [scopeNames, setScopeNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [doctorCode, setDoctorCode] = useState('');
  const [category, setCategory] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(30);
  const [busy, setBusy] = useState(false);
  const [createMsg, setCreateMsg] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  // Fuerza un re-render cada segundo para que las barras de TTL avancen.
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await api.get<DelegationResponse[]>('/api/v1/delegations/mine');
      const names: Record<string, string> = {};
      for (const d of list) {
        if (d.scope_name_encrypted_base64) {
          names[d.id] = await decryptScopeName(keys.kEnc, d.scope_name_encrypted_base64).catch(() => 'categoría');
        }
      }
      setScopeNames(names);
      setDelegations(list);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Error cargando delegaciones');
    } finally {
      setLoading(false);
    }
  }, [api, keys]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const onCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateMsg(null);
    setBusy(true);
    try {
      const doctor = await api.get<PublicUserResponse>(`/api/v1/users/by-code/${doctorCode.trim()}`);
      if (doctor.role !== 'doctor' && doctor.role !== 'clinic_admin') {
        throw new Error('El código no corresponde a una cuenta de médico/clínica');
      }
      const draft = await createDelegationTicket({
        patientId: session.userId!,
        doctorId: doctor.user_id,
        doctorPublicKeys: recipientFromPublicUser(doctor),
        patientSigningSecretKey: keys.signingIdentity.secretKey,
        patientPqSigningSecretKey: keys.pqSigningIdentity.secretKey,
        kIdx: keys.kIdx,
        kEnc: keys.kEnc,
        category,
        durationMinutes,
      });
      await api.post('/api/v1/delegations', delegationRequestBody(draft));
      setCreateMsg(`Acceso otorgado a ${doctorCode.trim()} por ${durationMinutes} minutos.`);
      setDoctorCode('');
      await refresh();
    } catch (err) {
      setCreateMsg(err instanceof ApiError || err instanceof Error ? `Error: ${err.message}` : 'Error creando la delegación');
    } finally {
      setBusy(false);
    }
  };

  const onRevoke = async (id: string) => {
    setRevokingId(id);
    try {
      await api.post(`/api/v1/delegations/${id}/revoke`);
      await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Error al revocar');
    } finally {
      setRevokingId(null);
    }
  };

  return (
    <div>
      <div className="panel">
        <div className="panel-head">
          <div className="panel-head-main">
            <span className="panel-icon">
              <Icon name="key" size={20} />
            </span>
            <div>
              <h2>Otorgar acceso temporal</h2>
              <p>
                Firmás un ticket con tu clave Ed25519 que le entrega al médico, cifradas para él, las claves para buscar
                y leer tu historial durante el tiempo que elijas.
              </p>
            </div>
          </div>
        </div>
        <form onSubmit={onCreate}>
          <div className="panel-row">
            <label>
              Código público del médico
              <input required placeholder="BPM-XXXX-XXXX" value={doctorCode} onChange={(e) => setDoctorCode(e.target.value)} />
              <span className="field-hint">Pedíselo al médico en la consulta.</span>
            </label>
            <label>
              Alcance
              <input placeholder="Todo el historial" value={category} onChange={(e) => setCategory(e.target.value)} />
              <span className="field-hint">Vacío = todo el historial, o una categoría (ej: cardiología). Viaja cifrada.</span>
            </label>
          </div>
          <div className="field">
            <span>Duración</span>
            <div className="preset-row">
              {DURATION_PRESETS.map((m) => (
                <button
                  key={m}
                  type="button"
                  className={durationMinutes === m ? 'active' : ''}
                  onClick={() => setDurationMinutes(m)}
                >
                  {m < 60 ? `${m} min` : `${m / 60} h`}
                </button>
              ))}
              <input
                type="number"
                aria-label="Duración en minutos"
                min={1}
                max={120}
                style={{ width: 110 }}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
              />
            </div>
            <span className="field-hint">Máximo 120 minutos (también lo valida el servidor).</span>
          </div>
          <ResultNotice msg={createMsg} />
          <div className="form-actions">
            <button type="submit" disabled={busy}>
              <Icon name="key" size={16} />
              {busy ? 'Firmando y enviando…' : 'Otorgar acceso'}
            </button>
          </div>
        </form>
      </div>

      <div className="panel">
        <div className="panel-head">
          <div className="panel-head-main">
            <span className="panel-icon">
              <Icon name="users" size={20} />
            </span>
            <div>
              <h2>Accesos vigentes</h2>
              <p>Podés revocar cualquiera al instante; el servidor rechaza todo uso posterior del ticket.</p>
            </div>
          </div>
        </div>
        {error && <Notice kind="error">{error}</Notice>}
        {loading && delegations.length === 0 && <div className="skeleton" />}
        {!loading && delegations.length === 0 && (
          <div className="empty-state">
            <div className="empty-state-icon">
              <Icon name="shieldCheck" size={24} />
            </div>
            <strong>Nadie tiene acceso a tu historial</strong>
            <p>Cuando otorgues un acceso temporal a un médico, lo vas a ver acá con su tiempo restante.</p>
          </div>
        )}
        <div className="entry-list">
          {delegations.map((d) => {
            const remaining = msUntil(d.valid_until);
            const total = new Date(d.valid_until).getTime() - new Date(d.valid_from).getTime();
            const pct = Math.max(0, Math.min(100, (remaining / total) * 100));
            const expired = remaining <= 0;
            const lowTime = pct < 20;
            return (
              <div className="entry" key={d.id}>
                <div className="entry-header">
                  <div className="entry-main">
                    <span className="doc-icon">
                      <Icon name="stethoscope" size={20} />
                    </span>
                    <div className="entry-text">
                      <div className="entry-title">Médico {shortId(d.doctor_id)}</div>
                      <div className="entry-meta">
                        <span className="chip neutral">{d.scope === 'all' ? 'Todo el historial' : scopeNames[d.id]}</span>
                        {expired ? (
                          <span className="chip warning">Vencido</span>
                        ) : (
                          <span>
                            vence en <span className={`countdown${lowTime ? ' warn' : ''}`}>{formatMs(remaining)}</span>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  {!expired && (
                    <button
                      type="button"
                      className="danger-outline small"
                      disabled={revokingId === d.id}
                      onClick={() => onRevoke(d.id)}
                    >
                      <Icon name="ban" size={14} />
                      {revokingId === d.id ? 'Revocando…' : 'Revocar ahora'}
                    </button>
                  )}
                </div>
                <div className="ttl-bar-track">
                  <div className={`ttl-bar-fill${lowTime ? ' warn' : ''}`} style={{ width: `${pct}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
