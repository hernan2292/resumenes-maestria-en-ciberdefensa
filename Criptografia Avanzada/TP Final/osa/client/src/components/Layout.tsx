// Shell visible en todo el portal autenticado: marca, rol/código público,
// contador de cierre de sesión por inactividad (adenda punto 9) y logout.
import { Outlet, Link } from 'react-router-dom';
import { useCryptoSession } from '../context/CryptoSessionContext';
import { useAuth } from '../context/AuthContext';
import Brand from './Brand';
import CopyButton from './CopyButton';
import Icon from './Icon';
import { formatMs } from '../ui/format';

const roleLabel: Record<string, string> = {
  patient: 'Paciente',
  doctor: 'Médico',
  clinic_admin: 'Clínica',
};

// Debajo de este umbral el contador se resalta para avisar que la sesión
// (y con ella las claves en RAM) está por cerrarse.
const AUTO_LOCK_WARNING_MS = 60 * 1000;

export default function Layout() {
  const session = useCryptoSession();
  const { logout } = useAuth();

  return (
    <div className="app-shell">
      <header className="app-header">
        <Link to={session.role === 'patient' ? '/patient' : '/doctor'} className="brand">
          <Brand />
        </Link>
        {session.isUnlocked && (
          <div className="header-session">
            <span className="badge">
              <Icon name={session.role === 'patient' ? 'user' : 'stethoscope'} size={14} />
              {session.role ? roleLabel[session.role] : ''}
            </span>
            {session.publicCode && (
              <span className="public-code-chip" title="Tu código público: compartilo para que te encuentren sin exponer tu email">
                {session.publicCode}
                <CopyButton value={session.publicCode} label="Copiar código público" />
              </span>
            )}
            <span
              className={`lock-timer${session.msUntilAutoLock < AUTO_LOCK_WARNING_MS ? ' warn' : ''}`}
              title="Tiempo hasta el cierre de sesión automático por inactividad (adenda punto 9)"
            >
              <Icon name="lock" size={14} />
              {formatMs(session.msUntilAutoLock)}
            </span>
            <button type="button" className="ghost" onClick={logout}>
              <Icon name="logout" size={16} />
              Salir
            </button>
          </div>
        )}
      </header>
      <main className="app-main">
        <Outlet />
      </main>
    </div>
  );
}
