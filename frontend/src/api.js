const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

const TOKEN_KEY = 'cd_token';
const TENANT_KEY = 'cd_active_tenant';

export function getToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function setToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export function getSavedTenantId() {
  return localStorage.getItem(TENANT_KEY) || '';
}

export function saveTenantId(tenantId) {
  if (tenantId) localStorage.setItem(TENANT_KEY, tenantId);
  else localStorage.removeItem(TENANT_KEY);
}

async function request(path, { method = 'GET', body, tenantId, isForm = false } = {}) {
  const headers = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (tenantId) headers['X-Tenant-Id'] = tenantId;
  if (body && !isForm) headers['Content-Type'] = 'application/json';

  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
  });

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : null;

  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }

  return data;
}

export const api = {
  register: (payload) => request('/api/auth/register', { method: 'POST', body: payload }),
  login: (payload) => request('/api/auth/login', { method: 'POST', body: payload }),
  me: () => request('/api/auth/me'),

  createTenant: (name) => request('/api/tenants', { method: 'POST', body: { name } }),
  joinTenant: (inviteCode) => request('/api/tenants/join', { method: 'POST', body: { inviteCode } }),
  getUsage: (tenantId) => request(`/api/tenants/${tenantId}/usage`),
  getActivity: (tenantId) => request(`/api/tenants/${tenantId}/activity`),

  listFiles: (tenantId) => request('/api/files', { tenantId }),
  uploadFile: (tenantId, file) => {
    const form = new FormData();
    form.append('file', file);
    return request('/api/files', { method: 'POST', body: form, tenantId, isForm: true });
  },
  listVersions: (tenantId, fileId) => request(`/api/files/${fileId}/versions`, { tenantId }),
  restoreVersion: (tenantId, fileId, versionId) =>
    request(`/api/files/${fileId}/versions/${versionId}/restore`, { method: 'POST', tenantId }),
  deleteFile: (tenantId, fileId) =>
    request(`/api/files/${fileId}`, { method: 'DELETE', tenantId }),
  createShareLink: (tenantId, fileId) =>
    request(`/api/files/${fileId}/share`, { method: 'POST', tenantId }),

  async downloadFile(tenantId, fileId, fileName, versionId = null) {
    const qs = versionId ? `?versionId=${encodeURIComponent(versionId)}` : '';
    const headers = { Authorization: `Bearer ${getToken()}` };
    if (tenantId) headers['X-Tenant-Id'] = tenantId;

    const res = await fetch(`${API_BASE}/api/files/${fileId}/download${qs}`, { headers });
    if (!res.ok) {
      let msg = 'Download failed.';
      try {
        const data = await res.json();
        if (data?.error) msg = data.error;
      } catch {
        // ignore JSON parse failure
      }
      throw new Error(msg);
    }

    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
};
