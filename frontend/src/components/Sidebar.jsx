import { formatBytes, initials } from '../utils/format.js';
import { IconClock, IconFolder, IconLogout, IconUsers, LogoMark } from './Icons.jsx';

export default function Sidebar({
  user,
  tenants,
  activeTenantId,
  usage,
  view,
  onSelectTenant,
  onSelectView,
  onLogout,
  mobileOpen,
  onCloseMobile,
}) {
  const pct = usage ? Math.min(100, usage.percentage) : 0;
  const fillClass = pct >= 95 ? 'danger' : pct >= 80 ? 'warn' : '';

  function navClick(nextView) {
    onSelectView(nextView);
    onCloseMobile();
  }

  return (
    <>
      <div
        className={`sidebar-overlay ${mobileOpen ? 'open' : ''}`}
        onClick={onCloseMobile}
        aria-hidden="true"
      />
      <aside className={`sidebar ${mobileOpen ? 'open' : ''}`}>
        <div className="sidebar-top">
          <div className="brand-row">
            <LogoMark size={22} />
            <span className="brand-title">CampusDrive</span>
          </div>

          <div className="workspace-switcher">
            <label htmlFor="workspace-select">Workspace</label>
            <select
              id="workspace-select"
              className="select"
              value={activeTenantId}
              onChange={(e) => {
                onSelectTenant(e.target.value);
                onCloseMobile();
              }}
            >
              {tenants.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <nav className="sidebar-nav" aria-label="Main navigation">
          <button
            type="button"
            id="nav-files"
            className={`nav-item ${view === 'files' ? 'active' : ''}`}
            onClick={() => navClick('files')}
          >
            <IconFolder />
            <span>Files</span>
          </button>
          <button
            type="button"
            id="nav-activity"
            className={`nav-item ${view === 'activity' ? 'active' : ''}`}
            onClick={() => navClick('activity')}
          >
            <IconClock />
            <span>Activity</span>
          </button>
          <button
            type="button"
            id="nav-workspace"
            className={`nav-item ${view === 'workspace' ? 'active' : ''}`}
            onClick={() => navClick('workspace')}
          >
            <IconUsers />
            <span>Workspace</span>
          </button>
        </nav>

        <div className="sidebar-quota">
          <div className="quota-label-row tabular">
            <span>Storage</span>
            <span>{usage ? `${pct}%` : '—'}</span>
          </div>
          <div className="quota-track" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
            <div className={`quota-fill ${fillClass}`} style={{ width: `${pct}%` }} />
          </div>
          <div className="quota-sub tabular">
            {usage
              ? `${formatBytes(usage.used_bytes)} of ${formatBytes(usage.quota_bytes)} used`
              : 'Loading quota...'}
          </div>
        </div>

        <div className="sidebar-user">
          <div className="user-info">
            <div className="avatar">{initials(user.name)}</div>
            <div className="user-meta">
              <div className="user-name">{user.name}</div>
              <div className="user-email">{user.email}</div>
            </div>
          </div>
          <button
            type="button"
            id="btn-logout"
            className="icon-btn"
            title="Sign out"
            aria-label="Sign out"
            onClick={onLogout}
          >
            <IconLogout />
          </button>
        </div>
      </aside>
    </>
  );
}
