export interface ApiError {
  status: number;
  message: string;
  code?: string;
}

export function formatInr(value: number | string | null | undefined): string {
  if (value === null || value === undefined) return '₹0';
  const num = typeof value === 'string' ? Number(value) : value;
  if (!Number.isFinite(num)) return '₹0';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(num);
}

const API_BASE = '/api';

async function rawFetch(path: string, init: RequestInit = {}) {
  const token =
    typeof window !== 'undefined' ? localStorage.getItem('shopgen_access_token') : null;
  const orgId =
    typeof window !== 'undefined' ? localStorage.getItem('shopgen_org_id') : null;

  const headers = new Headers(init.headers || {});
  if (!(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (orgId) {
    headers.set('x-organization-id', orgId);
  }

  return fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
    credentials: 'include',
  });
}

export async function apiFetch<T = any>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  let res = await rawFetch(path, init);

  if (res.status === 401 && !path.startsWith('/auth/login') && !path.startsWith('/auth/refresh')) {
    const refreshToken =
      typeof window !== 'undefined' ? localStorage.getItem('shopgen_refresh_token') : null;
    const refreshRes = await rawFetch('/auth/refresh', {
      method: 'POST',
      body: JSON.stringify(refreshToken ? { refreshToken } : {}),
    });
    if (refreshRes.ok) {
      const data = await refreshRes.json();
      if (typeof window !== 'undefined' && data.accessToken) {
        localStorage.setItem('shopgen_access_token', data.accessToken);
        if (data.refreshToken) {
          localStorage.setItem('shopgen_refresh_token', data.refreshToken);
        }
      }
      res = await rawFetch(path, init);
    }
  }

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    let code: string | undefined;
    try {
      const errBody = await res.json();
      message = Array.isArray(errBody.message)
        ? errBody.message.join(', ')
        : errBody.message || message;
      code = errBody.code;
    } catch {
      // ignore JSON parse failure
    }
    const error: ApiError = { status: res.status, message, code };
    throw error;
  }

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    return res.json();
  }
  return (await res.text()) as unknown as T;
}

export function saveClientTokens(accessToken: string, refreshToken: string) {
  if (typeof window !== 'undefined') {
    localStorage.setItem('shopgen_access_token', accessToken);
    localStorage.setItem('shopgen_refresh_token', refreshToken);
  }
}

export function clearClientTokens() {
  if (typeof window !== 'undefined') {
    localStorage.removeItem('shopgen_access_token');
    localStorage.removeItem('shopgen_refresh_token');
    localStorage.removeItem('shopgen_org_id');
  }
}

export async function fetchAuthenticatedBlob(path: string): Promise<Blob> {
  let res = await rawFetch(path, { method: 'GET' });
  if (res.status === 401) {
    const refreshToken =
      typeof window !== 'undefined' ? localStorage.getItem('shopgen_refresh_token') : null;
    const refreshRes = await rawFetch('/auth/refresh', {
      method: 'POST',
      body: JSON.stringify(refreshToken ? { refreshToken } : {}),
    });
    if (refreshRes.ok) {
      const data = await refreshRes.json();
      if (typeof window !== 'undefined' && data.accessToken) {
        localStorage.setItem('shopgen_access_token', data.accessToken);
        if (data.refreshToken) {
          localStorage.setItem('shopgen_refresh_token', data.refreshToken);
        }
      }
      res = await rawFetch(path, { method: 'GET' });
    }
  }
  if (!res.ok) {
    throw new Error(`Request failed (${res.status})`);
  }
  return res.blob();
}

export async function downloadAuthenticatedFile(path: string, filename: string): Promise<void> {
  const blob = await fetchAuthenticatedBlob(path);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
