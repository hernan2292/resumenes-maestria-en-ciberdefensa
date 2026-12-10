// Búsqueda SSE-2 sobre el propio historial, con trapdoors señuelo
// opcionales (adenda punto 8) para que el servidor no pueda contar cuántos
// términos reales se buscaron.
import { useState } from 'react';
import { useCryptoSession } from '../../context/CryptoSessionContext';
import { useAuth } from '../../context/AuthContext';
import { ApiError } from '../../api/client';
import { searchWords, type SearchWordsResult } from '../../services/indexing';
import { fetchAndDecryptOwnDocument, type DecryptedDocument } from '../../services/documentCrypto';
import Icon from '../../components/Icon';
import Notice from '../../components/Notice';
import SearchResults from '../../components/SearchResults';

export default function SearchPanel() {
  const session = useCryptoSession();
  const { api } = useAuth();
  const keys = session.patientKeys!;

  const [query, setQuery] = useState('');
  const [useDummies, setUseDummies] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<SearchWordsResult[]>([]);
  const [opened, setOpened] = useState<Record<string, DecryptedDocument | 'loading' | 'error'>>({});

  const onSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const words = query
        .split(/[\s,]+/)
        .map((w) => w.trim())
        .filter(Boolean);
      const out = await searchWords({
        api,
        kIdx: keys.kIdx,
        kEnc: keys.kEnc,
        patientId: session.userId!,
        words,
        dummyCount: useDummies ? 3 : 0,
      });
      setResults(out);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Error al buscar');
    } finally {
      setBusy(false);
    }
  };

  const onOpen = async (documentId: string) => {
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
      const decrypted = await fetchAndDecryptOwnDocument(api, session.userId!, documentId, keys.identity.secretKey);
      setOpened((prev) => ({ ...prev, [documentId]: decrypted }));
    } catch {
      setOpened((prev) => ({ ...prev, [documentId]: 'error' }));
    }
  };

  return (
    <div className="panel">
      <div className="panel-head">
        <div className="panel-head-main">
          <span className="panel-icon">
            <Icon name="search" size={20} />
          </span>
          <div>
            <h2>Buscar en tu historial</h2>
            <p>Tu navegador convierte cada palabra en un trapdoor HMAC; el servidor nunca ve qué buscás.</p>
          </div>
        </div>
      </div>
      <form onSubmit={onSearch}>
        <div className="inline-form">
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
        </div>
        <label className="checkbox-row">
          <input type="checkbox" checked={useDummies} onChange={(e) => setUseDummies(e.target.checked)} />
          Agregar búsquedas señuelo para ocultar cuántos términos reales consultás
        </label>
      </form>
      {error && <Notice kind="error">{error}</Notice>}
      <SearchResults results={results} opened={opened} onOpen={onOpen} openErrorText="No se pudo descifrar." />
    </div>
  );
}
