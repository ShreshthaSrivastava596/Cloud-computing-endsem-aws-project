import { useCallback, useEffect, useState } from 'react';
import { api, getSavedTenantId, getToken, saveTenantId, setToken } from './api.js';
import AuthPage from './components/AuthPage.jsx';
import Sidebar from './components/Sidebar.jsx';
import FilesView from './components/FilesView.jsx';
import ActivityView from './components/ActivityView.jsx';
import WorkspaceView from './components/WorkspaceView.jsx';
import VersionsModal from './components/VersionsModal.jsx';
import ShareModal from './components/ShareModal.jsx';
import ConfirmModal from './components/ConfirmModal.jsx';
import { IconClose, IconMenu, LogoMark } from './components/Icons.jsx';

function Onboarding({ user, onCreate, onJoin, onLogout }) {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

  async function handleCreate(e) {
    e.preventDefault();
    setError('');
    setBusy('create');
    try {
      await onCreate(name.trim());
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  async function handleJoin(e) {
    e.preventDefault();
    setError('');
    setBusy('join');
    try {
      await onJoin(code.trim());
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  return (
    <main className="onboarding-page">
      <div className="onboarding-header">
        <div className="brand-row" style={{ marginBottom: 0 }}>
          <LogoMark size={24} />
          <span className="brand-title">CampusDrive</span>
        </div>
        <button type="button" className="btn btn-sm" onClick={onLogout}>
          Sign out ({user.name})
        </button>
      </div>

      <div className="onboarding-intro">
        <h1>Set up your workspace</h1>
        <p>Create a private vault for your team or join an existing one with an invite code.</p>
      </div>

      {error && (
        <div className="alert alert-error" style={{ width: '100%', maxWidth: '720px', marginBottom: '16px' }}>
          <span>{error}</span>
        </div>
      )}

      <div className="onboarding-grid">
        <form className="panel panel-pad" onSubmit={handleCreate}>
          <h2>Create a workspace</h2>
          <p className="desc">You become the owner. Comes with 15 MB storage and an invite code.</p>
          <div className="field" style={{ marginBottom: '12px' }}>
            <label htmlFor="onboard-ws-name">Workspace name</label>
            <input
              id="onboard-ws-name"
              className="input"
              type="text"
              placeholder="e.g. Cloud Project Group"
              value={name}
              onChange={(e) => setName(e.target.value)}
              minLength={2}
              required
            />
          </div>
          <button type="submit" id="onboard-create-btn" className="btn btn-primary" disabled={Boolean(busy)}>
            {busy === 'create' ? 'Creating...' : 'Create workspace'}
          </button>
        </form>

        <form className="panel panel-pad" onSubmit={handleJoin}>
          <h2>Join with invite code</h2>
          <p className="desc">Ask a workspace owner for their 8-character invite code.</p>
          <div className="field" style={{ marginBottom: '12px' }}>
            <label htmlFor="onboard-invite-code">Invite code</label>
            <input
              id="onboard-invite-code"
              className="input"
              type="text"
              placeholder="ABCD-1234"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              required
            />
          </div>
          <button type="submit" id="onboard-join-btn" className="btn" disabled={Boolean(busy)}>
            {busy === 'join' ? 'Joining...' : 'Join workspace'}
          </button>
        </form>
      </div>
    </main>
  );
}

export default function App() {
  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState(null);
  const [tenants, setTenants] = useState([]);
  const [activeTenantId, setActiveTenantId] = useState('');
  const [view, setView] = useState('files');
  const [mobileOpen, setMobileOpen] = useState(false);

  const [files, setFiles] = useState([]);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [usage, setUsage] = useState(null);
  const [activity, setActivity] = useState([]);
  const [loadingActivity, setLoadingActivity] = useState(false);

  const [banner, setBanner] = useState(null);
  const [versionsFile, setVersionsFile] = useState(null);
  const [shareState, setShareState] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const pickActiveTenant = useCallback((list) => {
    if (!list || list.length === 0) {
      saveTenantId('');
      setActiveTenantId('');
      return;
    }
    const saved = getSavedTenantId();
    const match = list.find((t) => t.id === saved) || list[0];
    saveTenantId(match.id);
    setActiveTenantId(match.id);
  }, []);

  useEffect(() => {
    async function restoreSession() {
      if (!getToken()) {
        setBooting(false);
        return;
      }
      try {
        const data = await api.me();
        setUser(data.user);
        setTenants(data.tenants);
        pickActiveTenant(data.tenants);
      } catch {
        setToken('');
        saveTenantId('');
      } finally {
        setBooting(false);
      }
    }
    restoreSession();
  }, [pickActiveTenant]);

  const refreshWorkspaceData = useCallback(async (tenantId) => {
    if (!tenantId) return;
    setLoadingFiles(true);
    setLoadingActivity(true);
    try {
      const [filesRes, usageRes, actRes] = await Promise.all([
        api.listFiles(tenantId),
        api.getUsage(tenantId),
        api.getActivity(tenantId),
      ]);
      setFiles(filesRes.files);
      setUsage(usageRes);
      setActivity(actRes.activity);
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    } finally {
      setLoadingFiles(false);
      setLoadingActivity(false);
    }
  }, []);

  const refreshActivity = useCallback(async () => {
    if (!activeTenantId) return;
    setLoadingActivity(true);
    try {
      const actRes = await api.getActivity(activeTenantId);
      setActivity(actRes.activity);
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    } finally {
      setLoadingActivity(false);
    }
  }, [activeTenantId]);

  useEffect(() => {
    if (activeTenantId && user) {
      refreshWorkspaceData(activeTenantId);
    }
  }, [activeTenantId, user, refreshWorkspaceData]);

  function handleAuth(result) {
    setToken(result.token);
    setUser(result.user);
    setTenants(result.tenants);
    pickActiveTenant(result.tenants);
    setBanner(null);
    setView('files');
  }

  function handleLogout() {
    setToken('');
    saveTenantId('');
    setUser(null);
    setTenants([]);
    setActiveTenantId('');
    setFiles([]);
    setUsage(null);
    setActivity([]);
    setBanner(null);
    setVersionsFile(null);
    setShareState(null);
    setDeleteTarget(null);
  }

  function handleSelectTenant(tenantId) {
    setBanner(null);
    saveTenantId(tenantId);
    setActiveTenantId(tenantId);
  }

  async function handleCreateTenant(name) {
    const created = await api.createTenant(name);
    setTenants((prev) => [...prev, created]);
    saveTenantId(created.id);
    setActiveTenantId(created.id);
    setView('files');
    setBanner({ type: 'success', text: `Workspace "${created.name}" created. Invite code: ${created.invite_code}` });
    return created;
  }

  async function handleJoinTenant(code) {
    const joined = await api.joinTenant(code);
    setTenants((prev) => (prev.some((t) => t.id === joined.id) ? prev : [...prev, joined]));
    saveTenantId(joined.id);
    setActiveTenantId(joined.id);
    setView('files');
    return joined;
  }

  async function handleUpload(file) {
    if (!activeTenantId || !file) return;
    setUploading(true);
    setBanner(null);
    try {
      const res = await api.uploadFile(activeTenantId, file);
      let msg = res.is_new_version
        ? `Uploaded v${res.version.version_no} of "${res.file.name}".`
        : `Uploaded "${res.file.name}".`;
      if (res.pruned_count > 0) {
        msg += ` Oldest version was automatically removed to keep 3 versions.`;
      }
      setBanner({ type: 'success', text: msg });
      await refreshWorkspaceData(activeTenantId);
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    } finally {
      setUploading(false);
    }
  }

  async function handleDownload(file) {
    setBanner(null);
    try {
      await api.downloadFile(activeTenantId, file.id, file.name);
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  }

  async function handleShare(file) {
    setBanner(null);
    try {
      const shareData = await api.createShareLink(activeTenantId, file.id);
      setShareState({ file, shareData });
      refreshActivity();
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setBanner(null);
    try {
      await api.deleteFile(activeTenantId, deleteTarget.id);
      setBanner({ type: 'success', text: `Deleted "${deleteTarget.name}" and freed its storage.` });
      setDeleteTarget(null);
      await refreshWorkspaceData(activeTenantId);
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    } finally {
      setDeleting(false);
    }
  }

  if (booting) {
    return <div className="loading-screen">Loading CampusDrive...</div>;
  }

  if (!user) {
    return <AuthPage onAuth={handleAuth} />;
  }

  const activeTenant = tenants.find((t) => t.id === activeTenantId) || null;

  if (!activeTenant) {
    return (
      <Onboarding
        user={user}
        onCreate={handleCreateTenant}
        onJoin={handleJoinTenant}
        onLogout={handleLogout}
      />
    );
  }

  return (
    <div className="app-shell">
      <header className="mobile-header">
        <div className="brand-row" style={{ marginBottom: 0 }}>
          <LogoMark size={20} />
          <span className="brand-title">CampusDrive</span>
        </div>
        <button
          type="button"
          className="icon-btn"
          aria-label="Open menu"
          onClick={() => setMobileOpen(true)}
        >
          <IconMenu />
        </button>
      </header>

      <Sidebar
        user={user}
        tenants={tenants}
        activeTenantId={activeTenantId}
        usage={usage}
        view={view}
        onSelectTenant={handleSelectTenant}
        onSelectView={setView}
        onLogout={handleLogout}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />

      <main className="main-area">
        {banner && (
          <div
            className={`alert ${banner.type === 'error' ? 'alert-error' : banner.type === 'success' ? 'alert-success' : 'alert-info'}`}
            style={{ marginBottom: '16px' }}
            role={banner.type === 'error' ? 'alert' : 'status'}
          >
            <span>{banner.text}</span>
            <button
              type="button"
              className="icon-btn"
              style={{ width: 22, height: 22, color: 'inherit' }}
              aria-label="Dismiss message"
              onClick={() => setBanner(null)}
            >
              <IconClose />
            </button>
          </div>
        )}

        {view === 'files' && (
          <FilesView
            files={files}
            loading={loadingFiles}
            uploading={uploading}
            onUpload={handleUpload}
            onDownload={handleDownload}
            onOpenVersions={(file) => setVersionsFile(file)}
            onShare={handleShare}
            onRequestDelete={(file) => setDeleteTarget(file)}
          />
        )}

        {view === 'activity' && (
          <ActivityView
            activity={activity}
            loading={loadingActivity}
            onRefresh={refreshActivity}
          />
        )}

        {view === 'workspace' && (
          <WorkspaceView
            tenant={activeTenant}
            usage={usage}
            onCreateTenant={handleCreateTenant}
            onJoinTenant={handleJoinTenant}
          />
        )}
      </main>

      {versionsFile && (
        <VersionsModal
          tenantId={activeTenantId}
          file={versionsFile}
          onRestored={(name, versionNo) => {
            setBanner({ type: 'success', text: `Restored v${versionNo} of "${name}" as the latest version.` });
            refreshWorkspaceData(activeTenantId);
          }}
          onClose={() => setVersionsFile(null)}
        />
      )}

      {shareState && (
        <ShareModal
          file={shareState.file}
          shareData={shareState.shareData}
          onClose={() => setShareState(null)}
        />
      )}

      {deleteTarget && (
        <ConfirmModal
          title="Delete file"
          message={`Delete "${deleteTarget.name}" and all ${deleteTarget.version_count} stored version(s)? This frees its storage immediately and invalidates active share links.`}
          confirmLabel="Delete"
          busy={deleting}
          onConfirm={handleConfirmDelete}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </div>
  );
}
