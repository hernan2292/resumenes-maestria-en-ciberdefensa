// Búsqueda SSE-2 sobre el historial de un paciente delegado. Usa las
// K_idx/K_enc que ya se descifraron localmente al consumir la delegación
// (PatientAccessPanel) — nunca se vuelven a pedir al servidor.
import { useState } from 'react';
import { useCryptoSession } from '../../context/CryptoSessionContext';
import { useAuth } from '../../context/AuthContext';
import { ApiError } from '../../api/client';
import { searchWords, type SearchWordsResult } from '../../services/indexing';
import { fetchAndDecryptDocumentAsDoctor, type DecryptedDocument } from '../../services/documentCrypto';
import Icon from '../../components/Icon';
import Notice from '../../components/Notice';
import SearchResults from '../../components/SearchResults';
import { shortId } from '../../ui/format';

export default function SearchPanel() {
  const session = useCryptoSession();
  const { api } = useAuth();
  const sessions = session.listConsumedDelegations();

  const [patientId, setPatientId] = useState(sessions[0]?.patientId ?? '');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<SearchWordsResult[]>([]);
  const [opened, setOpened] = useState<Record<string, DecryptedDocument | 'loading' | 'error'>>({});

  const active = sessions.find((s) => s.patientId === patientId);

  const onSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!active) return;
    setBusy(true);
    setError(null);
    try {
      const words = query
        .split(/[\s,]+/)
        .map((w) => w.trim())
        .filter(Boolean);
      const out = await searchWords({
        api,
        kIdx: active.kIdx,
        kEnc: active.kEnc,
        patientId: active.patientId,
        delegationId: active.delegationId,
        words,
        dummyCount: 3,
      });
      setResults(out);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Error al buscar');
    } finally {
      setBusy(false);
    }
  };

  const onOpen = async (documentId: string) => {
    if (!active) return;
    if (opened[documentId] && opened[documentId] !== 'error') {
      setOpened((prev) => {
        const next = { ...prev };
        delete next[documentId];
        return next;
      });
      return;
    }
    setOpened((prev) => ({ ...prev, [documentId]: 'loading' }));
    try {
      const decrypted = await fetchAndDecryptDocumentAsDoctor(api, active.patientId, documentId, active.delegationId, active.kEnc);
      setOpened((prev) => ({ ...prev, [documentId]: decrypted }));
    } catch (err) {
      setOpened((prev) => ({ ...prev, [documentId]: 'error' }));
      setError(err instanceof Error ? err.message : 'No se pudo descifrar el documento');
    }
  };

  if (sessions.length === 0) {
    return (
      <div className="panel">
        <div className="empty-state">
          <div className="empty-state-icon">
            <Icon name="lock" size={24} />
          </div>
          <strong>No tenés acceso a ningún historial</strong>
          <p>Primero consumí una delegación activa en la pestaña «Acceso a pacientes».</p>
        </div>
      </div>
    );
  }

  return (
    <div className="panel">
      <div className="panel-head">
        <div className="panel-head-main">
          <span className="panel-icon">
            <Icon name="search" size={20} />
          </span>
          <div>
            <h2>Buscar en el historial delegado</h2>
            <p>Cada búsqueda se envía junto con 3 trapdoors señuelo y queda registrada en la auditoría del paciente.</p>
          </div>
        </div>
      </div>
      <form onSubmit={onSearch} className="inline-form">
        <label>
          Paciente
          <select value={patientId} onChange={(e) => setPatientId(e.target.value)}>
            {sessions.map((s) => (
              <option key={s.patientId} value={s.patientId}>
                {shortId(s.patientId)}
              </option>
            ))}
          </select>
        </label>
        <div className="search-field">
          <Icon name="search" size={16} />
          <input
            aria-label="Palabras clave"
            placeholder="ej: glucosa, resonancia"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <button type="submit" disabled={busy || !query.trim()}>
          {busy ? 'Buscando…' : 'Buscar'}
        </button>
      </form>
      {error && <Notice kind="error">{error}</Notice>}
      <SearchResults
        results={results}
        opened={opened}
        onOpen={onOpen}
        openErrorText="No se pudo descifrar (¿todavía no fue indexado por el paciente?)."
      />
    </div>
  );
}
