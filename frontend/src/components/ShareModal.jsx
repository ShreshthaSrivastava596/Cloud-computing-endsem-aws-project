import { useEffect, useState } from 'react';
import { IconClose } from './Icons.jsx';

function formatCountdown(seconds) {
  if (seconds <= 0) return 'Expired';
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, '0')} remaining`;
}

export default function ShareModal({ file, shareData, onClose }) {
  const [copied, setCopied] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(() =>
    Math.max(0, Math.floor((new Date(shareData.expires_at).getTime() - Date.now()) / 1000))
  );

  useEffect(() => {
    const id = setInterval(() => {
      setSecondsLeft(
        Math.max(0, Math.floor((new Date(shareData.expires_at).getTime() - Date.now()) / 1000))
      );
    }, 1000);
    return () => clearInterval(id);
  }, [shareData.expires_at]);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(shareData.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      const input = document.getElementById('share-link-input');
      if (input) {
        input.select();
        document.execCommand('copy');
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      }
    }
  }

  const expired = secondsLeft <= 0;

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Share link created</h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
            <IconClose />
          </button>
        </div>
        <div className="modal-body">
          <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '13.5px' }}>
            Anyone with this link can download <strong>{file.name}</strong> (v{shareData.version_no}).
            After 10 minutes it stops working and returns HTTP 410.
          </p>
          <div className="share-url-row">
            <input
              id="share-link-input"
              className="input"
              type="text"
              readOnly
              value={shareData.url}
              onFocus={(e) => e.target.select()}
            />
            <button type="button" id="btn-copy-share" className="btn btn-primary" onClick={handleCopy}>
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <div className={`countdown tabular ${expired ? 'expired' : ''}`}>
            {formatCountdown(secondsLeft)}
          </div>
        </div>
        <div className="modal-footer">
          <a
            href={shareData.url}
            target="_blank"
            rel="noreferrer"
            className="btn"
          >
            Open link
          </a>
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
