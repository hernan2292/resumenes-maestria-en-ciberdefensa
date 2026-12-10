import { useState } from 'react';
import DocumentsPanel from './DocumentsPanel';
import SearchPanel from './SearchPanel';
import DelegationsPanel from './DelegationsPanel';
import SecurityPanel from './SecurityPanel';
import Icon, { type IconName } from '../../components/Icon';

type Tab = 'documents' | 'search' | 'delegations' | 'security';

const tabs: { id: Tab; label: string; icon: IconName }[] = [
  { id: 'documents', label: 'Historial', icon: 'note' },
  { id: 'search', label: 'Buscar', icon: 'search' },
  { id: 'delegations', label: 'Accesos médicos', icon: 'users' },
  { id: 'security', label: 'Seguridad', icon: 'shield' },
];

export default function PatientDashboard() {
  const [tab, setTab] = useState<Tab>('documents');

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Mi historial clínico</h1>
          <p className="page-sub">Todo se descifra sólo en este navegador. El servidor guarda datos que no puede leer.</p>
        </div>
      </div>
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
      {tab === 'documents' && <DocumentsPanel />}
      {tab === 'search' && <SearchPanel />}
      {tab === 'delegations' && <DelegationsPanel />}
      {tab === 'security' && <SecurityPanel />}
    </div>
  );
}
