// Small fetch wrapper: JSON, session cookie, CSRF token and friendly errors.
let csrfToken = '';
export const setCsrf = (t: string) => { if (t) csrfToken = t; };

export class ApiError extends Error {
  constructor(public status: number, message: string, public fields?: Record<string, string>) { super(message); }
}

type Opts = { method?: string; body?: unknown; form?: FormData; signal?: AbortSignal };

async function ensureCsrf() {
  if (!csrfToken) {
    const r = await fetch('/api/auth/csrf', { credentials: 'same-origin' });
    setCsrf((await r.json()).csrfToken);
  }
}

export async function api<T = any>(url: string, opts: Opts = {}): Promise<T> {
  const method = opts.method ?? (opts.body || opts.form ? 'POST' : 'GET');
  if (method !== 'GET') await ensureCsrf();
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (method !== 'GET') headers['X-CSRF-Token'] = csrfToken;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  let res: Response;
  try {
    res = await fetch(`/api${url}`, { method, headers, credentials: 'same-origin', signal: opts.signal, body: opts.form ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined) });
  } catch (e: any) {
    if (e?.name === 'AbortError') throw e;
    throw new ApiError(0, 'Cannot reach the PayOre server. Check that the backend is running.');
  }
  const type = res.headers.get('content-type') ?? '';
  const data = type.includes('application/json') ? await res.json() : null;
  if (!res.ok) {
    if (res.status === 401 && !url.startsWith('/auth/')) window.dispatchEvent(new Event('payore:unauthorized'));
    if (res.status === 403 && data?.error?.includes('Security token')) csrfToken = '';
    throw new ApiError(res.status, data?.error ?? `Request failed (${res.status})`, data?.fields);
  }
  return data as T;
}

export const get = <T = any>(url: string) => api<T>(url);
export const post = <T = any>(url: string, body: unknown = {}) => api<T>(url, { method: 'POST', body });
export const put = <T = any>(url: string, body: unknown = {}) => api<T>(url, { method: 'PUT', body });
export const del = <T = any>(url: string) => api<T>(url, { method: 'DELETE' });
export const upload = <T = any>(url: string, form: FormData) => api<T>(url, { method: 'POST', form });

/** Downloads a file from an authenticated endpoint and saves it with the server-provided name. */
export async function download(url: string, fallbackName = 'download') {
  const res = await fetch(`/api${url}`, { credentials: 'same-origin' });
  if (!res.ok) {
    let msg = `Download failed (${res.status})`;
    try { msg = (await res.json()).error ?? msg; } catch { /* not json */ }
    throw new ApiError(res.status, msg);
  }
  const cd = res.headers.get('content-disposition') ?? '';
  const m = cd.match(/filename="?([^";]+)"?/);
  const name = m ? decodeURIComponent(m[1]) : fallbackName;
  const blob = await res.blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export function qs(params: Record<string, unknown>) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
}
