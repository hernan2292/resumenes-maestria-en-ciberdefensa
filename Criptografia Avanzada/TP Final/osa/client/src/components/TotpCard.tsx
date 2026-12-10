// Alta de segundo factor TOTP (RFC 6238), compartida por paciente (opcional)
// y médico/clínica (obligatorio antes de consumir delegaciones — adenda
// puntos 4 y 18). El secreto lo genera y guarda cifrado el servidor; acá
// sólo se muestra el QR y se confirma con un primer código.
import { useState, type ReactNode } from 'react';
import QRCode from 'qrcode';
import { useAuth } from '../context/AuthContext';
import { ApiError } from '../api/client';
import Icon from './Icon';
import Notice from './Notice';

export default function TotpCard({
  title,
  intro,
  successMessage,
}: {
  title: string;
  intro: ReactNode;
  successMessage: string;
}) {
  const { api } = useAuth();

  const [otpUri, setOtpUri] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [enabled, setEnabled] = useState(false);

  const onStart = async () => {
    setError(null);
    setBusy(true);
    try {
      const res = await api.post<{ otpauth_uri: string }>('/api/v1/auth/totp/setup');
      setOtpUri(res.otpauth_uri);
      setQrDataUrl(await QRCode.toDataURL(res.otpauth_uri, { margin: 1, width: 220 }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Error generando el secreto TOTP');
    } finally {
      setBusy(false);
    }
  };

  const onConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post('/api/v1/auth/totp/enable', { code: totpCode });
      setEnabled(true);
      setOtpUri(null);
      setQrDataUrl(null);
      setTotpCode('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Código inválido');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel">
      <div className="panel-head">
        <div className="panel-head-main">
          <span className="panel-icon">
            <Icon name="smartphone" size={20} />
          </span>
          <div>
            <h2>{title}</h2>
            <p>Un código de 6 dígitos de tu app de autenticación, además de la contraseña.</p>
          </div>
        </div>
        {enabled && (
          <span className="chip">
            <Icon name="check" size={12} />
            Activo
          </span>
        )}
      </div>

      {enabled ? (
        <Notice kind="success">{successMessage}</Notice>
      ) : !otpUri ? (
        <>
          {intro}
          <button type="button" disabled={busy} onClick={onStart}>
            <Icon name="shieldCheck" size={16} />
            {busy ? 'Generando…' : 'Activar 2FA'}
          </button>
        </>
      ) : (
        <form onSubmit={onConfirm} className="totp-setup">
          {qrDataUrl && (
            <div className="qr-frame">
              <img src={qrDataUrl} alt="Código QR para configurar TOTP" />
            </div>
          )}
          <div>
            <ol className="steps">
              <li>Abrí tu app de autenticación (Google Authenticator, Authy, etc.).</li>
              <li>Escaneá el código QR, o cargá a mano este enlace:</li>
            </ol>
            <code className="otp-uri">{otpUri}</code>
            <label>
              3. Ingresá el código de 6 dígitos que muestra la app
              <input
                className="otp-input"
                inputMode="numeric"
                maxLength={6}
                autoComplete="one-time-code"
                placeholder="000000"
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
              />
            </label>
            <button type="submit" disabled={busy || totpCode.length !== 6}>
              {busy ? 'Verificando…' : 'Confirmar y activar'}
            </button>
          </div>
        </form>
      )}
      {error && <Notice kind="error">{error}</Notice>}
    </div>
  );
}
