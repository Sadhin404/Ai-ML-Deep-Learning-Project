const _raw = import.meta.env.VITE_API_URL as string | undefined;
export const API_URL = (_raw === 'same-origin' ? '' : (_raw || 'http://localhost:8000')).replace(/\/$/, '');
export const LOCAL_MODE = import.meta.env.VITE_LOCAL_MODE === 'true';
let _memoryToken: string | null = null; // guest sessions live in memory only: reload/close ends them
export const getToken = () => _memoryToken ?? localStorage.getItem('documind-token');
export const setToken = (t: string | null, ephemeral = false) => {
  if (!t) { _memoryToken = null; localStorage.removeItem('documind-token'); return; }
  if (ephemeral) { _memoryToken = t; localStorage.removeItem('documind-token'); }
  else { _memoryToken = null; localStorage.setItem('documind-token', t); }
};

export class ApiError extends Error { status: number; constructor(msg: string, status = 0) { super(msg); this.status = status; } }

function errMsg(data: any, fallback: string): string {
  if (!data) return fallback;
  if (typeof data === 'string') return data;
  const d = data.detail ?? data.message ?? data.error;
  if (typeof d === 'string') return d;
  if (Array.isArray(d)) return d.map((x: any) => x?.msg || JSON.stringify(x)).join('; ');
  return fallback;
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; form?: FormData } = {}): Promise<T> {
  if (LOCAL_MODE) {
    const { localApi } = await import('./localEngine');
    try { return await localApi(path, opts) as T; }
    catch (e: any) {
      if (e?.status === 401 && path !== '/api/auth/login') { setToken(null); window.dispatchEvent(new Event('documind-unauthorized')); }
      throw new ApiError(e?.message || 'Browser-local engine error.', e?.status || 0);
    }
  }
  const headers: Record<string, string> = {};
  const tok = getToken();
  if (tok) headers.Authorization = `Bearer ${tok}`;
  let body: BodyInit | undefined;
  if (opts.form) body = opts.form;
  else if (opts.body !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(opts.body); }
  let res: Response;
  try { res = await fetch(`${API_URL}${path}`, { method: opts.method || (body ? 'POST' : 'GET'), headers, body }); }
  catch { throw new ApiError('Cannot reach the backend. Is it running?', 0); }
  const text = await res.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    if (res.status === 401) { setToken(null); window.dispatchEvent(new Event('documind-unauthorized')); }
    throw new ApiError(errMsg(data, `Request failed (${res.status})`), res.status);
  }
  return data as T;
}

export async function apiBlob(path: string): Promise<Blob> {
  if (LOCAL_MODE) {
    const { localApiBlob } = await import('./localEngine');
    try { return await localApiBlob(path); }
    catch (e: any) { throw new ApiError(e?.message || 'Browser-local engine error.', e?.status || 0); }
  }
  const tok = getToken();
  let res: Response;
  try { res = await fetch(`${API_URL}${path}`, { headers: tok ? { Authorization: `Bearer ${tok}` } : {} }); }
  catch { throw new ApiError('Cannot reach the backend. Is it running?', 0); }
  if (!res.ok) throw new ApiError(`Request failed (${res.status})`, res.status);
  return res.blob();
}

/** Defensive list extraction: accept bare array or {key:[...]} */
export function asList<T = any>(data: any, key: string): T[] {
  if (Array.isArray(data)) return data;
  if (data && Array.isArray(data[key])) return data[key];
  if (data && Array.isArray(data.items)) return data.items;
  if (data && Array.isArray(data.results)) return data.results;
  return [];
}

export const fmtBytes = (n?: number | null) => {
  if (n == null || isNaN(Number(n))) return '—';
  const v = Number(n);
  if (v < 1024) return `${v} B`;
  if (v < 1024 ** 2) return `${(v / 1024).toFixed(1)} KB`;
  if (v < 1024 ** 3) return `${(v / 1024 ** 2).toFixed(1)} MB`;
  return `${(v / 1024 ** 3).toFixed(2)} GB`;
};
export const fmtDate = (s?: string) => {
  if (!s) return '—';
  const d = new Date(s);
  return isNaN(d.getTime()) ? s : d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
};
export const fmtMs = (n?: number | null) => n == null || isNaN(Number(n)) ? '—' : Number(n) >= 1000 ? `${(Number(n) / 1000).toFixed(2)} s` : `${Math.round(Number(n))} ms`;
export const fmtScore = (n?: number | null) => n == null || isNaN(Number(n)) ? '' : `${(Number(n) <= 1 ? Number(n) * 100 : Number(n)).toFixed(1)}%`;
