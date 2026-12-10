import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ApiError } from '../api/client';
import AuthLayout from '../components/AuthLayout';
import ProgressBar from '../components/ProgressBar';
import Notice from '../components/Notice';
import Icon from '../components/Icon';

export default function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [needsTotp, setNeedsTotp] = useState(false);
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const result = await login({
        email,
        password,
        totpCode: totpCode || undefined,
        onProgress: setProgress,
      });
      navigate(result.role === 'patient' ? '/patient' : '/doctor', { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.status === 428) {
        setNeedsTotp(true);
        setError('Esta cuenta tiene segundo factor activado: ingresá el código de tu app de autenticación.');
      } else if (err instanceof ApiError && err.status === 429) {
        setError('Cuenta bloqueada temporalmente por demasiados intentos fallidos. Probá de nuevo en unos minutos.');
      } else {
        setError(err instanceof ApiError ? err.message : 'Error al iniciar sesión');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout>
      <h1>Iniciar sesión</h1>
      <p className="page-sub">Tus claves se derivan en este navegador a partir de tu contraseña.</p>
      <form onSubmit={onSubmit}>
        <label>
          Email
          <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          Contraseña
          <input
            type="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        {needsTotp && (
          <label>
            Código de segundo factor (TOTP)
            <input
              className="otp-input"
              inputMode="numeric"
              pattern="[0-9]{6}"
              maxLength={6}
              autoFocus
              autoComplete="one-time-code"
              placeholder="000000"
              value={totpCode}
              onChange={(e) => setTotpCode(e.target.value)}
            />
          </label>
        )}
        {busy && <ProgressBar label="Derivando claves criptográficas (Argon2id)…" fraction={progress} />}
        {error && <Notice kind="error">{error}</Notice>}
        <button type="submit" className="block" disabled={busy}>
          <Icon name="lock" size={16} />
          {busy ? 'Procesando…' : 'Ingresar'}
        </button>
      </form>
      <p className="auth-switch">
        ¿No tenés cuenta? <Link to="/register">Registrate</Link>
      </p>
    </AuthLayout>
  );
}
