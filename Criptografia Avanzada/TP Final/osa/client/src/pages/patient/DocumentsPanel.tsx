// Historial del paciente: listado (con título/tipo descifrados en el
// cliente), subida de documentos propios, visor bajo demanda y cola de
// "por indexar" (adenda punto 16) para documentos que un tercero subió sin
// tener K_idx en ese momento.
import { useCallback, useEffect, useState } from 'react';
import { useCryptoSession } from '../../context/CryptoSessionContext';
import { useAuth } from '../../context/AuthContext';
import type { DocumentResponse, PendingIndexItemResponse } from '../../api/types';
import { ApiError } from '../../api/client';
import { base64ToBytes } from '../../crypto/encoding';
import { decryptSmall } from '../../crypto/aesGcm';
import { eciesDecrypt } from '../../crypto/keyExchange';
import {
  uploadDocument,
  fetchAndDecryptOwnDocument,
  DOCUMENT_KEY_ENVELOPE_TAG,
  type DecryptedDocument,
} from '../../services/documentCrypto';
import { processPendingIndexItem } from '../../services/indexing';
import Icon from '../../components/Icon';
import Notice, { ResultNotice } from '../../components/Notice';
import { DOC_TYPES, docTypeInfo } from '../../ui/docTypes';
import { formatDateTime } from '../../ui/format';

interface ListItem {
  doc: DocumentResponse;
  title: string;
  docType: string;
}

export default function DocumentsPanel() {
  const session = useCryptoSession();
  const { api } = useAuth();
  const keys = session.patientKeys!;

  const [items, setItems] = useState<ListItem[]>([]);
  const [pending, setPending] = useState<PendingIndexItemResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Record<string, DecryptedDocument | 'loading' | 'error'>>({});

  const [title, setTitle] = useState('');
  const [docType, setDocType] = useState('nota_general');
  const [content, setContent] = useState('');
  const [categories, setCategories] = useState('');
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadMsg, setUploadMsg] = useState<string | null>(null);
  const [showUpload, setShowUpload] = useState(false);

  const [processingId, setProcessingId] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [docs, pendingItems] = await Promise.all([
        api.get<DocumentResponse[]>('/api/v1/patients/me/documents'),
        api.get<PendingIndexItemResponse[]>('/api/v1/patients/me/pending-index'),
      ]);
      const decorated: ListItem[] = [];
      for (const doc of docs) {
        try {
          const kDoc = await eciesDecrypt(keys.identity.secretKey, base64ToBytes(doc.encrypted_key_envelope_base64), DOCUMENT_KEY_ENVELOPE_TAG);
          const title = new TextDecoder().decode(await decryptSmall(kDoc, base64ToBytes(doc.title_encrypted_base64)));
          const docType = new TextDecoder().decode(await decryptSmall(kDoc, base64ToBytes(doc.doc_type_encrypted_base64)));
          kDoc.fill(0);
          decorated.push({ doc, title, docType });
        } catch {
          decorated.push({ doc, title: '(no se pudo descifrar el título)', docType: '' });
        }
      }
      setItems(decorated);
      setPending(pendingItems);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Error cargando el historial');
    } finally {
      setLoading(false);
    }
  }, [api, keys]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const onUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    setUploadMsg(null);
    setUploadBusy(true);
    try {
      await uploadDocument({
        api,
        patientId: session.userId!,
        patientPublicKey: keys.identity.publicKey,
        title,
        docType,
        contentText: content,
        categories: categories
          .split(',')
          .map((c) => c.trim())
          .filter(Boolean),
        liveKeys: { kIdx: keys.kIdx, kEnc: keys.kEnc },
      });
      setTitle('');
      setContent('');
      setCategories('');
      setShowUpload(false);
      setUploadMsg('Documento subido e indexado.');
      await refresh();
    } catch (err) {
      setUploadMsg(err instanceof ApiError ? `Error: ${err.message}` : 'Error al subir el documento');
    } finally {
      setUploadBusy(false);
    }
  };

  const onToggleExpand = async (documentId: string) => {
    if (expanded[documentId] && expanded[documentId] !== 'error') {
      setExpanded((prev) => {
        const next = { ...prev };
        delete next[documentId];
        return next;
      });
      return;
    }
    setExpanded((prev) => ({ ...prev, [documentId]: 'loading' }));
    try {
      const decrypted = await fetchAndDecryptOwnDocument(api, session.userId!, documentId, keys.identity.secretKey);
      setExpanded((prev) => ({ ...prev, [documentId]: decrypted }));
    } catch {
      setExpanded((prev) => ({ ...prev, [documentId]: 'error' }));
    }
  };

  const onProcessPending = async (documentId: string) => {
    setProcessingId(documentId);
    try {
      await processPendingIndexItem({
        api,
        patientId: session.userId!,
        identitySecretKey: keys.identity.secretKey,
        kIdx: keys.kIdx,
        kEnc: keys.kEnc,
        documentId,
      });
      await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Error procesando el documento pendiente');
    } finally {
      setProcessingId(null);
    }
  };

  const sortedItems = [...items].sort((a, b) => b.doc.created_at.localeCompare(a.doc.created_at));
  const uploadedByOthers = items.filter((i) => i.doc.uploaded_by_id !== session.userId).length;
  const initialLoading = loading && items.length === 0;

  return (
    <div>
      <div className="stats">
        <div className="stat">
          <span className="panel-icon">
            <Icon name="note" size={20} />
          </span>
          <div>
            <div className="stat-value">{initialLoading ? '–' : items.length}</div>
            <div className="stat-label">Documentos en tu historial</div>
          </div>
        </div>
        <div className="stat">
          <span className="panel-icon">
            <Icon name="stethoscope" size={20} />
          </span>
          <div>
            <div className="stat-value">{initialLoading ? '–' : uploadedByOthers}</div>
            <div className="stat-label">Subidos por profesionales</div>
          </div>
        </div>
        <div className="stat">
          <span className={`panel-icon${pending.length > 0 ? ' warning' : ''}`}>
            <Icon name="inbox" size={20} />
          </span>
          <div>
            <div className="stat-value">{initialLoading ? '–' : pending.length}</div>
            <div className="stat-label">Pendientes de indexar</div>
          </div>
        </div>
      </div>

      {pending.length > 0 && (
        <div className="panel">
          <div className="panel-head">
            <div className="panel-head-main">
              <span className="panel-icon warning">
                <Icon name="inbox" size={20} />
              </span>
              <div>
                <h2>Por indexar ({pending.length})</h2>
                <p>
                  Un médico o clínica los subió sin tener acceso vigente a tu índice. Procesalos para poder buscarlos y
                  para que un futuro médico delegado pueda leerlos directamente.
                </p>
              </div>
            </div>
          </div>
          <div className="entry-list">
            {pending.map((item) => (
              <div className="entry" key={item.document_id}>
                <div className="entry-header">
                  <div className="entry-main">
                    <span className="doc-icon pending">
                      <Icon name="file" size={20} />
                    </span>
                    <div className="entry-text">
                      <div className="entry-title">Documento recibido</div>
                      <div className="entry-meta">Subido el {formatDateTime(item.created_at)}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="small"
                    disabled={processingId === item.document_id}
                    onClick={() => onProcessPending(item.document_id)}
                  >
                    <Icon name="refresh" size={14} />
                    {processingId === item.document_id ? 'Procesando…' : 'Procesar'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="panel">
        <div className="panel-head">
          <div className="panel-head-main">
            <span className="panel-icon">
              <Icon name="note" size={20} />
            </span>
            <div>
              <h2>Tu historial</h2>
              <p>Títulos y contenido se descifran en tu navegador al abrirlos.</p>
            </div>
          </div>
          {!showUpload && (
            <button type="button" onClick={() => setShowUpload(true)}>
              <Icon name="plus" size={16} />
              Nuevo documento
            </button>
          )}
        </div>

        {showUpload && (
          <div className="entry open" style={{ marginBottom: 18 }}>
            <div className="entry-header" style={{ marginBottom: 14 }}>
              <h3 style={{ margin: 0 }}>Subir un documento</h3>
              <button type="button" className="ghost" onClick={() => setShowUpload(false)} aria-label="Cerrar">
                <Icon name="x" size={16} />
              </button>
            </div>
            <form onSubmit={onUpload}>
              <div className="panel-row">
                <label>
                  Título
                  <input required placeholder="ej: Hemograma completo" value={title} onChange={(e) => setTitle(e.target.value)} />
                </label>
                <label>
                  Tipo
                  <select value={docType} onChange={(e) => setDocType(e.target.value)}>
                    {DOC_TYPES.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label>
                Contenido
                <textarea required rows={5} value={content} onChange={(e) => setContent(e.target.value)} />
              </label>
              <label>
                Categorías (opcional)
                <input
                  placeholder="cardiología, endocrinología"
                  value={categories}
                  onChange={(e) => setCategories(e.target.value)}
                />
                <span className="field-hint">
                  Separadas por coma. Te permiten dar a un médico acceso sólo a una categoría; vacío = sin restricción.
                </span>
              </label>
              {uploadMsg?.startsWith('Error') && <ResultNotice msg={uploadMsg} />}
              <div className="form-actions">
                <button type="button" className="secondary" onClick={() => setShowUpload(false)}>
                  Cancelar
                </button>
                <button type="submit" disabled={uploadBusy}>
                  <Icon name="lock" size={16} />
                  {uploadBusy ? 'Cifrando y subiendo…' : 'Cifrar y subir'}
                </button>
              </div>
            </form>
          </div>
        )}

        {!showUpload && uploadMsg && !uploadMsg.startsWith('Error') && <ResultNotice msg={uploadMsg} />}
        {error && <Notice kind="error">{error}</Notice>}

        {initialLoading && (
          <div className="entry-list">
            <div className="skeleton" />
            <div className="skeleton" />
            <div className="skeleton" />
          </div>
        )}

        {!loading && items.length === 0 && !showUpload && (
          <div className="empty-state">
            <div className="empty-state-icon">
              <Icon name="note" size={24} />
            </div>
            <strong>Todavía no hay documentos</strong>
            <p>Subí tu primer documento: se cifra en tu navegador antes de salir hacia el servidor.</p>
            <button type="button" onClick={() => setShowUpload(true)}>
              <Icon name="upload" size={16} />
              Subir mi primer documento
            </button>
          </div>
        )}

        <div className="entry-list">
          {sortedItems.map(({ doc, title, docType }) => {
            const type = docTypeInfo(docType);
            const state = expanded[doc.document_id];
            const isOpen = state !== undefined && state !== 'error';
            return (
              <div className={`entry${isOpen ? ' open' : ''}`} key={doc.document_id}>
                <div className="entry-header">
                  <div className="entry-main">
                    <span className={`doc-icon ${type.value}`}>
                      <Icon name={type.icon} size={20} />
                    </span>
                    <div className="entry-text">
                      <div className="entry-title">{title}</div>
                      <div className="entry-meta">
                        <span>{type.label}</span>
                        <span className="dot-sep" />
                        <span>{formatDateTime(doc.created_at)}</span>
                        {doc.uploaded_by_id !== session.userId && (
                          <span className="chip neutral">
                            <Icon name="stethoscope" size={12} />
                            Profesional
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <button type="button" className="secondary small" onClick={() => onToggleExpand(doc.document_id)}>
                    <Icon name={isOpen ? 'chevronUp' : 'eye'} size={14} />
                    {isOpen ? 'Ocultar' : 'Ver'}
                  </button>
                </div>
                {state === 'loading' && <p className="progress-note">Descifrando…</p>}
                {state === 'error' && <Notice kind="error">No se pudo descifrar el documento.</Notice>}
                {isOpen && state !== 'loading' && <div className="entry-content">{(state as DecryptedDocument).content}</div>}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
