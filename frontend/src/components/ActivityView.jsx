import { formatBytes, formatDateTime } from '../utils/format.js';

const ACTION_META = {
  create_tenant: { label: 'Created workspace', cls: '' },
  join_tenant: { label: 'Joined workspace', cls: '' },
  upload_file: { label: 'Uploaded file', cls: 'upload' },
  upload_version: { label: 'New version', cls: 'upload' },
  restore_version: { label: 'Restored version', cls: 'restore' },
  delete_file: { label: 'Deleted file', cls: 'delete' },
  create_share_link: { label: 'Created share link', cls: 'share' },
};

function summarizeDetails(entry) {
  const d = entry.details || {};
  switch (entry.action) {
    case 'upload_file':
      return `v${d.version_no || 1} · ${formatBytes(d.size_bytes)}`;
    case 'upload_version': {
      const pruned = Array.isArray(d.pruned_versions) && d.pruned_versions.length > 0
        ? ` (removed v${d.pruned_versions.join(', v')})`
        : '';
      return `v${d.version_no} · ${formatBytes(d.size_bytes)}${pruned}`;
    }
    case 'restore_version':
      return `v${d.restored_from_version} restored as v${d.new_version_no}`;
    case 'delete_file':
      return `Freed ${formatBytes(d.freed_bytes)} (${d.versions_deleted || 0} versions)`;
    case 'create_share_link':
      return `v${d.version_no} · expires in 10 min`;
    case 'create_tenant':
      return `Quota: ${formatBytes(d.quota_bytes)}`;
    case 'join_tenant':
      return `Role: ${d.role || 'member'}`;
    default:
      return '';
  }
}

export default function ActivityView({ activity, loading, onRefresh }) {
  return (
    <section aria-label="Activity log">
      <div className="page-header">
        <div>
          <h1>Activity</h1>
          <p className="page-subtitle">Recent file and member actions inside this workspace.</p>
        </div>
        <div className="header-actions">
          <button type="button" className="btn" onClick={onRefresh} disabled={loading}>
            Refresh
          </button>
        </div>
      </div>

      <div className="panel">
        {loading ? (
          <div className="empty-state">
            <p>Loading activity...</p>
          </div>
        ) : activity.length === 0 ? (
          <div className="empty-state">
            <p>No activity recorded yet.</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Action</th>
                  <th>Target</th>
                  <th>Details</th>
                  <th>User</th>
                  <th>Time</th>
                </tr>
              </thead>
              <tbody>
                {activity.map((entry) => {
                  const meta = ACTION_META[entry.action] || { label: entry.action, cls: '' };
                  return (
                    <tr key={entry.id}>
                      <td>
                        <span className={`action-tag ${meta.cls}`}>{meta.label}</span>
                      </td>
                      <td style={{ fontWeight: 500 }}>{entry.target_name || '—'}</td>
                      <td className="tabular" style={{ color: 'var(--text-secondary)', fontSize: '13px' }}>
                        {summarizeDetails(entry) || '—'}
                      </td>
                      <td>{entry.user ? entry.user.name : 'Deleted user'}</td>
                      <td className="tabular" style={{ color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                        {formatDateTime(entry.created_at)}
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
