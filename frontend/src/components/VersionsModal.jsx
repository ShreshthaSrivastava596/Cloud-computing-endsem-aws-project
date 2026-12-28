import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { formatBytes, formatDateTime } from '../utils/format.js';
import { IconClose, IconDownload } from './Icons.jsx';

export default function VersionsModal({ tenantId, file, onRestored, onClose }) {
  const [versions, setVersions] = useState([]);
  const [maxVersions, setMaxVersions] = useState(3);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [restoringId, setRestoringId] = useState('');

  async function loadVersions() {
    setLoading(true);
    setError('');
    try {
      const data = await api.listVersions(tenantId, file.id);
      setVersions(data.versions);
      setMaxVersions(data.max_versions || 3);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadVersions();
  }, [tenantId, file.id]);

  async function handleRestore(version) {
    setRestoringId(version.id);
    setError('');
    try {
      await api.restoreVersion(tenantId, file.id, version.id);
      await loadVersions();
      onRestored(file.name, version.version_no);
    } catch (err) {
      setError(err.message);
    } finally {
      setRestoringId('');
    }
  }

  async function handleDownload(version) {
    setError('');
    try {
      await api.downloadFile(tenantId, file.id, file.name, version.id);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Version history — {file.name}</h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
            <IconClose />
          </button>
        </div>
        <div className="modal-body">
          <p style={{ margin: '0 0 12px', fontSize: '13px', color: 'var(--text-secondary)' }}>
            Up to {maxVersions} versions are kept per file. Uploading or restoring beyond that
            automatically removes the oldest version and frees its space.
          </p>

          {error && (
            <div className="alert alert-error" style={{ marginBottom: '12px' }} role="alert">
              <span>{error}</span>
            </div>
          )}

          {loading ? (
            <div style={{ padding: '20px 0', textAlign: 'center', color: 'var(--text-muted)' }}>
              Loading versions...
            </div>
          ) : (
            <div className="version-list">
              {versions.map((v) => (
                <div key={v.id} className="version-row">
                  <div className="version-meta">
                    <div className="version-top">
                      <span className={`ver-pill tabular ${v.is_current ? 'current' : ''}`}>
                        v{v.version_no}
                      </span>
                      {v.is_current && (
                        <span style={{ fontSize: '12px', fontWeight: 500, color: 'var(--accent)' }}>
                          Current
                        </span>
                      )}
                      <span className="tabular" style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
                        {formatBytes(v.size_bytes)}
                      </span>
                    </div>
                    <div className="version-sub">
                      {formatDateTime(v.created_at)} · {v.uploaded_by}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '6px', flexShrink: 0 }}>
                    <button
                      type="button"
                      className="icon-btn"
                      title={`Download v${v.version_no}`}
                      aria-label={`Download version ${v.version_no}`}
                      onClick={() => handleDownload(v)}
                    >
                      <IconDownload />
                    </button>
                    {!v.is_current && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={Boolean(restoringId)}
                        onClick={() => handleRestore(v)}
                      >
                        {restoringId === v.id ? 'Restoring...' : 'Restore'}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
