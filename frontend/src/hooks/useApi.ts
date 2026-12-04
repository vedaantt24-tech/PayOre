import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';

/** Loads JSON from the API, re-fetching whenever the URL changes. Pass null to skip. */
export function useApi<T = any>(url: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(!!url);
  const [error, setError] = useState<string | null>(null);
  const ctrl = useRef<AbortController | null>(null);
  const load = useCallback(async () => {
    if (!url) { setLoading(false); return; }
    ctrl.current?.abort();
    const c = new AbortController(); ctrl.current = c;
    setLoading(true); setError(null);
    try { const d = await api<T>(url, { signal: c.signal }); if (!c.signal.aborted) setData(d); }
    catch (e: any) { if (e?.name !== 'AbortError') setError(e.message); }
    finally { if (!c.signal.aborted) setLoading(false); }
  }, [url]);
  useEffect(() => { load(); return () => ctrl.current?.abort(); }, [load]);
  return { data, loading, error, reload: load, setData };
}
