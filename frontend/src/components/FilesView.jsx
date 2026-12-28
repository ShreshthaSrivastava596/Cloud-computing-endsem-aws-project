import { useRef, useState } from 'react';
import { fileExt, formatBytes, formatDateTime, formatRelative } from '../utils/format.js';
import {
  IconDownload,
  IconHistory,
  IconShare,
  IconTrash,
  IconUpload,
} from './Icons.jsx';

export default function FilesView({
  files,
  loading,
  uploading,
  onUpload,
  onDownload,
  onOpenVersions,
  onShare,
  onRequestDelete,
}) {
  const inputRef = useRef(null);
  const [search, setSearch] = useState('');
  const [dragging, setDragging] = useState(false);

  const filtered = files.filter((f) =>
    f.name.toLowerCase().includes(search.trim().toLowerCase())
  );

  function pickFile(fileList) {
    if (!fileList || fileList.length === 0) return;
    onUpload(fileList[0]);
    if (inputRef.current) inputRef.current.value = '';
  }

  function handleDrop(e) {
    e.preventDefault();
    setDragging(false);
    pickFile(e.dataTransfer.files);
  }

  return (
    <section aria-label="Files">
      <div className="page-header">
        <div>
          <h1>Files</h1>
          <p className="page-subtitle">
            Upload PDF, PNG, JPG, or DOCX. Re-uploading the same filename creates a new version.
          </p>
        </div>
        <div className="header-actions">
          <input
            id="file-search"
            className="input search-input"
            type="search"
            placeholder="Filter files..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <button
            type="button"
            id="btn-upload"
            className="btn btn-primary"
            disabled={uploading}
            onClick={() => inputRef.current?.click()}
          >
            <IconUpload />
            <span>{uploading ? 'Uploading...' : 'Upload file'}</span>
          </button>
          <input
            ref={inputRef}
            id="file-input"
            type="file"
            accept=".pdf,.png,.jpg,.jpeg,.docx"
            style={{ display: 'none' }}
            onChange={(e) => pickFile(e.target.files)}
          />
        </div>
      </div>

      <div
        className={`dropzone ${dragging ? 'dragging' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
      >
        <div className="dropzone-text">
          <strong>Drop a file here</strong> to upload it to this workspace (PDF, PNG, JPG, DOCX).
        </div>
        <button
          type="button"
          className="btn btn-sm"
          disabled={uploading}
          onClick={() => inputRef.current?.click()}
        >
          Browse computer
        </button>
      </div>

      <div className="panel">
        {loading ? (
          <div className="empty-state">
            <p>Loading files...</p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="empty-state">
            <p>
              {search.trim()
                ? 'No files match your filter.'
                : 'No files in this workspace yet. Upload a PDF, PNG, JPG, or DOCX to get started.'}
            </p>
            {!search.trim() && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => inputRef.current?.click()}
              >
                Upload your first file
              </button>
            )}
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Version</th>
                  <th>Size</th>
                  <th>Uploaded by</th>
                  <th>Updated</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((file) => {
                  const ext = fileExt(file.name);
                  const extClass = `ext-${ext.toLowerCase()}`;
                  return (
                    <tr key={file.id}>
                      <td>
                        <div className="file-cell">
                          <span className={`ext-badge ${extClass}`}>{ext}</span>
                          <span className="file-name">{file.name}</span>
                        </div>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="ver-pill tabular"
                          title="View version history"
                          onClick={() => onOpenVersions(file)}
                          style={{ cursor: 'pointer' }}
                        >
                          v{file.current_version_no}
                          {file.version_count > 1 ? ` (${file.version_count} kept)` : ''}
                        </button>
                      </td>
                      <td className="tabular">
                        <span>{formatBytes(file.size_bytes)}</span>
                        {file.version_count > 1 && (
                          <span className="size-sub">
                            {formatBytes(file.total_stored_bytes)} total
                          </span>
                        )}
                      </td>
                      <td>{file.uploaded_by}</td>
                      <td title={formatDateTime(file.updated_at)}>
                        {formatRelative(file.updated_at)}
                      </td>
                      <td>
                        <div className="row-actions">
                          <button
                            type="button"
                            className="icon-btn"
                            title="Download latest"
                            aria-label={`Download ${file.name}`}
                            onClick={() => onDownload(file)}
                          >
                            <IconDownload />
                          </button>
                          <button
                            type="button"
                            className="icon-btn"
                            title="Version history"
                            aria-label={`Versions for ${file.name}`}
                            onClick={() => onOpenVersions(file)}
                          >
                            <IconHistory />
                          </button>
                          <button
                            type="button"
                            className="icon-btn"
                            title="Create 10-minute share link"
                            aria-label={`Share ${file.name}`}
                            onClick={() => onShare(file)}
                          >
                            <IconShare />
                          </button>
                          <button
                            type="button"
                            className="icon-btn danger"
                            title="Delete file"
                            aria-label={`Delete ${file.name}`}
                            onClick={() => onRequestDelete(file)}
                          >
                            <IconTrash />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
