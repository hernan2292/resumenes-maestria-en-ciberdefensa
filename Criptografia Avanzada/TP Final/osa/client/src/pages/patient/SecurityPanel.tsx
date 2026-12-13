// Seguridad de la cuenta: segundo factor TOTP (opcional para paciente,
// obligatorio por política para médico/clínica — ver adenda puntos 4/18) y
// rotación soberana de la clave maestra (Sección 4.2 / adenda punto 19).
import { useState } from 'react';
import { useCryptoSession } from '../../context/CryptoSessionContext';
import { useAuth } from '../../context/AuthContext';
import { ApiError } from '../../api/client';
import { performRekey } from '../../services/rekey';
import TotpCard from '../../components/TotpCard';
import ProgressBar from '../../components/ProgressBar';
import Icon from '../../components/Icon';
import Notice, { ResultNotice } from '../../components/Notice';

export default function SecurityPanel() {
  const session = useCryptoSession();
  const { api } = useAuth();
  const keys = session.patientKeys!;

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [rekeyBusy, setRekeyBusy] = useState(false);
  const [rekeyProgress, setRekeyProgress] = useState<{ fraction: number; label: string } | null>(null);
  const [rekeyMsg, setRekeyMsg] = useState<string | null>(null);

  const onRekey = async (e: React.FormEvent) => {
    e.preventDefault();
    setRekeyMsg(null);
    if (newPassword.length < 12) {
      setRekeyMsg('Error: la contraseña debe tener al menos 12 caracteres.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setRekeyMsg('Error: las contraseñas no coinciden.');
      return;
    }
    setRekeyBusy(true);
    try {
      const outcome = await performRekey({
        api,
        patientId: session.userId!,
        newPassword,
        oldKeys: keys,
        onProgress: (fraction, label) => setRekeyProgress({ fraction, label }),
      });

      // Swap las claves viejas por las nuevas en la sesión en RAM, con
      // zero-fill explícito de las viejas (adenda punto 9) — nunca queda
      // material de la identidad revocada vivo en memoria más de lo
      // necesario.
      keys.kEnc.fill(0);
      keys.kIdx.fill(0);
      keys.kMask.fill(0);
      keys.identity.secretKey.fill(0);
      keys.signingIdentity.secretKey.fill(0);
      keys.kemIdentity.secretKey.fill(0);
      keys.pqSigningIdentity.secretKey.fill(0);
      session.setPatientSession({
        token: session.token!,
        userId: session.userId!,
        publicCode: session.publicCode!,
        keys: outcome.newKeys,
      });

      setNewPassword('');
      setConfirmPassword('');
      setRekeyMsg(
        `Rotación completa: se re-envolvieron ${outcome.documentsRewrapped} documento(s), se revocaron todas las delegaciones activas y tu contraseña quedó actualizada. La próxima vez que inicies sesión, usá la contraseña nueva.`
      );
    } catch (err) {
      setRekeyMsg(err instanceof ApiError ? `Error: ${err.message}` : 'Error durante la rotación de clave');
    } finally {
      setRekeyBusy(false);
      setRekeyProgress(null);
    }
  };

  return (
    <div>
      <TotpCard
        title="Segundo factor (TOTP)"
        successMessage="Segundo factor activado en esta cuenta."
        intro={
          <p className="empty-note">
            Opcional para pacientes; obligatorio para cuentas de médico/clínica antes de poder consumir una delegación
            (adenda puntos 4 y 18).
          </p>
        }
      />

      <div className="panel danger-zone">
        <div className="panel-head">
          <div className="panel-head-main">
            <span className="panel-icon danger">
              <Icon name="refresh" size={20} />
            </span>
            <div>
              <h2>Rotación de clave maestra</h2>
              <p>Genera una identidad criptográfica nueva y re-envuelve tu historial completo para ella.</p>
            </div>
          </div>
        </div>
        <Notice kind="warning">
          Usá esto sólo si sospechás que tu contraseña o un dispositivo estuvo comprometido. Revoca TODAS las
          delegaciones activas y puede tardar si tenés muchos documentos. Es todo o nada: nunca deja documentos a medio
          migrar.
        </Notice>
        <form onSubmit={onRekey}>
          <div className="panel-row">
            <label>
              Contraseña nueva
              <input
                type="password"
                minLength={12}
                required
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
              <span className="field-hint">Mínimo 12 caracteres.</span>
            </label>
            <label>
              Confirmar contraseña nueva
              <input
                type="password"
                required
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
              />
            </label>
          </div>
          {rekeyProgress && <ProgressBar label={rekeyProgress.label} fraction={rekeyProgress.fraction} />}
          <ResultNotice msg={rekeyMsg} />
          <div className="form-actions">
            <button type="submit" className="danger" disabled={rekeyBusy}>
              <Icon name="refresh" size={16} />
              {rekeyBusy ? 'Rotando…' : 'Rotar clave maestra'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
