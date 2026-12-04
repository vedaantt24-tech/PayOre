import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { get, post, setCsrf } from '../lib/api';

export interface Plan { name: string; code: string; status: string; sponsored: boolean; features: string[]; employeeLimit: number | null; userLimit: number | null; expiryDate: string | null; fallback: boolean }
export interface User { id: number; email: string; fullName: string; employeeId: number | null; roles: string[]; permissions: string[]; mustChangePassword: boolean; hasReports: boolean }
interface AuthState {
  user: User | null; loading: boolean; companyName: string; allowRegistration: boolean; unread: number; plan: Plan | null;
  can: (...perms: string[]) => boolean; has: (feature: string) => boolean; refresh: () => Promise<void>; logout: () => Promise<void>; setUnread: (n: number) => void;
}
const Ctx = createContext<AuthState>(null as any);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [companyName, setCompanyName] = useState('PayOre');
  const [allowRegistration, setAllowRegistration] = useState(true);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [unread, setUnread] = useState(0);

  const refresh = useCallback(async () => {
    try {
      const status = await get('/auth/status').catch(() => ({ allowRegistration: true, csrfToken: '' }));
      setCsrf(status.csrfToken); setAllowRegistration(status.allowRegistration);
      try {
        const me = await get('/auth/me');
        setCsrf(me.csrfToken); setUser(me.user); setCompanyName(me.companyName); setUnread(me.unreadNotifications); setPlan(me.plan);
      } catch { setUser(null); setPlan(null); }
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => {
    const h = () => setUser(null);
    window.addEventListener('payore:unauthorized', h);
    return () => window.removeEventListener('payore:unauthorized', h);
  }, []);

  const logout = async () => { try { await post('/auth/logout'); } finally { setUser(null); setCsrf(''); } };
  const can = (...perms: string[]) => !!user && perms.some((p) => user.permissions.includes(p));
  const has = (feature: string) => !!plan?.features.includes(feature);
  return <Ctx.Provider value={{ user, loading, companyName, allowRegistration, unread, plan, can, has, refresh, logout, setUnread }}>{children}</Ctx.Provider>;
}
export const useAuth = () => useContext(Ctx);
