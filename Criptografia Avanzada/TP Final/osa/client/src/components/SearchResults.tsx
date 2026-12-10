// Resultados de una búsqueda SSE-2 (paciente o médico delegado). El servidor
// sólo devuelve IDs (tras descifrar la posting list en el cliente); el
// título se conoce recién al abrir y descifrar cada documento.
import type { SearchWordsResult } from '../services/indexing';
import type { DecryptedDocument } from '../services/documentCrypto';
import Icon from './Icon';
import Notice from './Notice';
import { docTypeInfo } from '../ui/docTypes';
import { shortId } from '../ui/format';

export default function SearchResults({
  results,
  opened,
  onOpen,
  openErrorText,
}: {
  results: SearchWordsResult[];
  opened: Record<string, DecryptedDocument | 'loading' | 'error'>;
  onOpen: (documentId: string) => void;
  openErrorText: string;
}) {
  if (results.length === 0) return null;
  const allDocumentIds = Array.from(new Set(results.flatMap((r) => r.documentIds)));

  return (
    <div>
      <div className="hit-summary">
        {results.map((r) => (
          <span key={r.word} className={`chip${r.documentIds.length === 0 ? ' neutral' : ''}`}>
            {r.word} · {r.documentIds.length}
          </span>
        ))}
      </div>

      {allDocumentIds.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-icon">
            <Icon name="search" size={24} />
          </div>
          <strong>Sin coincidencias</strong>
          <p>La búsqueda es por palabra exacta (sin distinguir mayúsculas ni acentos). Probá con otro término.</p>
        </div>
      ) : (
        <div className="entry-list">
          {allDocumentIds.map((docId, idx) => {
            const state = opened[docId];
            const doc = state && state !== 'loading' && state !== 'error' ? state : null;
            const type = doc ? docTypeInfo(doc.docType) : null;
            return (
              <div className={`entry${doc ? ' open' : ''}`} key={docId}>
                <div className="entry-header">
                  <div className="entry-main">
                    <span className={`doc-icon ${type?.value ?? ''}`}>
                      <Icon name={type?.icon ?? 'lock'} size={20} />
                    </span>
                    <div className="entry-text">
                      <div className="entry-title">{doc ? doc.title : `Coincidencia ${idx + 1}`}</div>
                      <div className="entry-meta">
                        {type ? <span>{type.label}</span> : <span>Cifrado · abrilo para ver el título</span>}
                        <span className="dot-sep" />
                        <span className="chip neutral mono">{shortId(docId)}</span>
                      </div>
                    </div>
                  </div>
                  <button type="button" className="secondary small" onClick={() => onOpen(docId)}>
                    <Icon name={doc ? 'chevronUp' : 'eye'} size={14} />
                    {state && state !== 'error' ? 'Ocultar' : 'Abrir'}
                  </button>
                </div>
                {state === 'loading' && <p className="progress-note">Descifrando…</p>}
                {state === 'error' && <Notice kind="error">{openErrorText}</Notice>}
                {doc && <div className="entry-content">{doc.content}</div>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
