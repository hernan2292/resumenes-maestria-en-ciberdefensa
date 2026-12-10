import { useState } from 'react';
import PatientAccessPanel from './PatientAccessPanel';
import SearchPanel from './SearchPanel';
import DocumentsPanel from './DocumentsPanel';
import SecurityPanel from './SecurityPanel';
import Icon, { type IconName } from '../../components/Icon';
import { useCryptoSession } from '../../context/CryptoSessionContext';
import { formatMs, shortId } from '../../ui/format';

type Tab = 'access' | 'search' | 'documents' | 'security';

const tabs: { id: Tab; label: string; icon: IconName }[] = [
  { id: 'access', label: 'Acceso a pacientes', icon: 'key' },
  { id: 'search', label: 'Buscar', icon: 'search' },
  { id: 'documents', label: 'Subir documento', icon: 'upload' },
  { id: 'security', label: 'Seguridad', icon: 'shield' },
];

export default function DoctorDashboard() {
  const [tab, setTab] = useState<Tab>('access');
  // El contexto de sesión re-renderiza cada segundo (contador de
  // auto-bloqueo), así que la franja de accesos activos se actualiza sola.
  const activeSessions = useCryptoSession().listConsumedDelegations();

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Portal médico</h1>
          <p className="page-sub">Accedé al historial que un paciente te delegó, sólo mientras el permiso esté vigente.</p>
        </div>
      </div>
      {activeSessions.length > 0 && (
        <div className="session-strip" role="status">
          <Icon name="shieldCheck" size={16} />
          <span>Acceso vigente:</span>
          {activeSessions.map((s) => (
            <span className="chip" key={s.patientId}>
              Paciente {shortId(s.patientId)} · {formatMs(new Date(s.validUntil).getTime() - Date.now())}
            </span>
          ))}
        </div>
      )}
      <div className="tab-bar" role="tablist">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={t.id === tab}
            className={t.id === tab ? 'active' : ''}
            onClick={() => setTab(t.id)}
            type="button"
          >
            <Icon name={t.icon} size={16} />
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'access' && <PatientAccessPanel />}
      {tab === 'search' && <SearchPanel />}
      {tab === 'documents' && <DocumentsPanel />}
      {tab === 'security' && <SecurityPanel />}
    </div>
  );
}
