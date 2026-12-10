import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import type { Role } from '../context/AuthContext';
import { ApiError } from '../api/client';
import AuthLayout from '../components/AuthLayout';
import ProgressBar from '../components/ProgressBar';
import CopyButton from '../components/CopyButton';
import Notice from '../components/Notice';
import Icon from '../components/Icon';

export default function Register() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<Role>('patient');
  const [medicalLicense, setMedicalLicense] = useState('');
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [publicCode, setPublicCode] = useState<string | null>(null);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const result = await register({
        email,
        password,
        role,
        medicalLicense: role === 'doctor' ? medicalLicense : undefined,
        onProgress: setProgress,
      });
      setPublicCode(result.public_code);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Error al registrarse');
    } finally {
      setBusy(false);
    }
  };

  if (publicCode) {
    return (
      <AuthLayout>
        <div className="success-mark">
          <Icon name="check" size={26} />
        </div>
        <h1>Cuenta creada</h1>
        <p className="page-sub">
          Guardá tu código público: lo vas a necesitar para que otros usuarios (médicos o pacientes) te encuentren sin
          exponer tu email.
        </p>
        <p className="public-code">
          {publicCode}
          <CopyButton value={publicCode} label="Copiar código público" />
        </p>
        <button type="button" className="block" onClick={() => navigate('/login')}>
          Ir a iniciar sesión
        </button>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      <h1>Crear cuenta</h1>
      <p className="page-sub">Elegí tu rol. Tu par de claves se genera en este navegador.</p>
      <form onSubmit={onSubmit}>
        <div className="role-picker" role="radiogroup" aria-label="Rol">
          <label className="role-option">
            <input type="radio" name="role" checked={role === 'patient'} onChange={() => setRole('patient')} />
            <Icon name="user" size={22} />
            <span>
              Paciente
              <small>Dueño de su historial</small>
            </span>
          </label>
          <label className="role-option">
            <input type="radio" name="role" checked={role === 'doctor'} onChange={() => setRole('doctor')} />
            <Icon name="stethoscope" size={22} />
            <span>
              Médico
              <small>Acceso delegado</small>
            </span>
          </label>
        </div>
        <label>
          Email
          <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        {role === 'doctor' && (
          <label>
            Matrícula profesional
            <input required value={medicalLicense} onChange={(e) => setMedicalLicense(e.target.value)} />
          </label>
        )}
        <label>
          Contraseña
          <input
            type="password"
            required
            minLength={12}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <span className="field-hint">Mínimo 12 caracteres. Si la perdés, no hay forma de recuperar tus documentos.</span>
        </label>
        {busy && <ProgressBar label="Derivando claves criptográficas (Argon2id)…" fraction={progress} />}
        {error && <Notice kind="error">{error}</Notice>}
        <button type="submit" className="block" disabled={busy}>
          {busy ? 'Procesando…' : 'Crear cuenta'}
        </button>
      </form>
      <p className="auth-switch">
        ¿Ya tenés cuenta? <Link to="/login">Iniciar sesión</Link>
      </p>
    </AuthLayout>
  );
}
