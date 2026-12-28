import { useState } from 'react';
import { formatBytes } from '../utils/format.js';

export default function WorkspaceView({
  tenant,
  usage,
  onCreateTenant,
  onJoinTenant,
}) {
  const [newName, setNewName] = useState('');
  const [inviteInput, setInviteInput] = useState('');
  const [copied, setCopied] = useState(false);
  const [busyCreate, setBusyCreate] = useState(false);
  const [busyJoin, setBusyJoin] = useState(false);
  const [feedback, setFeedback] = useState(null);

  async function copyInvite() {
    const code = usage?.invite_code || tenant?.invite_code;
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  }

  async function handleCreate(e) {
    e.preventDefault();
    setFeedback(null);
    setBusyCreate(true);
    try {
      const created = await onCreateTenant(newName.trim());
      setNewName('');
      setFeedback({ type: 'success', text: `Created workspace "${created.name}".` });
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setBusyCreate(false);
    }
  }

  async function handleJoin(e) {
    e.preventDefault();
    setFeedback(null);
    setBusyJoin(true);
    try {
      const joined = await onJoinTenant(inviteInput.trim());
      setInviteInput('');
      setFeedback({
        type: 'success',
        text: joined.already_member
          ? `Switched to "${joined.name}" (already a member).`
          : `Joined workspace "${joined.name}".`,
      });
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setBusyJoin(false);
    }
  }

  return (
    <section aria-label="Workspace settings">
      <div className="page-header">
        <div>
          <h1>{tenant.name}</h1>
          <p className="page-subtitle">
            Role: <strong style={{ textTransform: 'capitalize' }}>{usage?.role || tenant.role}</strong>
            {' · '}Tenant ID: <span className="tabular">{tenant.id}</span>
          </p>
        </div>
      </div>

      {feedback && (
        <div
          className={`alert ${feedback.type === 'error' ? 'alert-error' : 'alert-success'}`}
          style={{ marginBottom: '16px' }}
          role="status"
        >
          <span>{feedback.text}</span>
        </div>
      )}

      <div className="stats-row">
        <div className="stat-box">
          <div className="stat-label">Used storage</div>
          <div className="stat-value tabular">{usage ? formatBytes(usage.used_bytes) : '—'}</div>
        </div>
        <div className="stat-box">
          <div className="stat-label">Remaining</div>
          <div className="stat-value tabular">{usage ? formatBytes(usage.remaining_bytes) : '—'}</div>
        </div>
        <div className="stat-box">
          <div className="stat-label">Files / versions</div>
          <div className="stat-value tabular">
            {usage ? `${usage.file_count} / ${usage.version_count}` : '—'}
          </div>
        </div>
        <div className="stat-box">
          <div className="stat-label">Members</div>
          <div className="stat-value tabular">{usage ? usage.member_count : '—'}</div>
        </div>
      </div>

      <div className="panel panel-pad">
        <h2>Invite code</h2>
        <p className="desc">
          Share this code with teammates so they can join <strong>{tenant.name}</strong> as a member.
        </p>
        <div className="invite-box">
          <span className="invite-code" id="workspace-invite-code">
            {usage?.invite_code || tenant.invite_code}
          </span>
          <button type="button" className="btn" onClick={copyInvite}>
            {copied ? 'Copied' : 'Copy code'}
          </button>
        </div>
      </div>

      <div className="two-col">
        <div className="panel panel-pad">
          <h2>Create another workspace</h2>
          <p className="desc">Starts with a fresh 15 MB quota and its own invite code.</p>
          <form className="inline-form" onSubmit={handleCreate}>
            <input
              id="create-workspace-name"
              className="input"
              type="text"
              placeholder="e.g. DBMS Lab Team"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              minLength={2}
              required
            />
            <button type="submit" className="btn btn-primary" disabled={busyCreate}>
              {busyCreate ? 'Creating...' : 'Create'}
            </button>
          </form>
        </div>

        <div className="panel panel-pad">
          <h2>Join with invite code</h2>
          <p className="desc">Enter an existing workspace invite code to join as a member.</p>
          <form className="inline-form" onSubmit={handleJoin}>
            <input
              id="join-workspace-code"
              className="input"
              type="text"
              placeholder="ABCD-1234"
              value={inviteInput}
              onChange={(e) => setInviteInput(e.target.value.toUpperCase())}
              required
            />
            <button type="submit" className="btn" disabled={busyJoin}>
              {busyJoin ? 'Joining...' : 'Join'}
            </button>
          </form>
        </div>
      </div>
    </section>
  );
}
