import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useState } from 'react';
import { Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { Crown, KeyRound, LogIn } from 'lucide-react';
import { get, post, setCsrf } from '../lib/api';
import { useForm } from '../components/common';
import { Alert, Button, Input, Spinner } from '../components/ui';
import AuthShell from '../pages/auth/AuthShell';
import OwnerLayout from './OwnerLayout';

const Overview = lazy(() => import('./pages/Overview'));
const Companies = lazy(() => import('./pages/Companies'));
const CompanyProfile = lazy(() => import('./pages/CompanyProfile'));
const Subscriptions = lazy(() => import('./pages/Subscriptions'));
const Plans = lazy(() => import('./pages/Plans'));
const Sponsored = lazy(() => import('./pages/Sponsored'));
const Finance = lazy(() => import('./pages/Finance'));
const Usage = lazy(() => import('./pages/Usage'));
const System = lazy(() => import('./pages/System'));

interface Owner { id: number; email: string; username: string | null; fullName: string; mustChangePassword: boolean }
const Ctx = createContext<{ owner: Owner | null; refresh: () => Promise<void>; logout: () => Promise<void> }>(null as any);
export const useOwner = () => useContext(Ctx);

function OwnerLogin({ onDone }: { onDone: () => Promise<void> }) {
  const f = useForm({ username: '', password: '' });
  const nav = useNavigate();
  return (
    <AuthShell title="Owner Control Center" subtitle="Private area for the PayOre owner. Customer accounts cannot sign in here.">
      <form className="space-y-4" noValidate onSubmit={async (e) => {
        e.preventDefault();
        const r = await f.submit(() => post('/owner/auth/login', f.values));
        if (r) { setCsrf(r.csrfToken); await onDone(); nav('/owner', { replace: true }); }
      }}>
        <div className="flex items-center gap-2 rounded-lg bg-tomato-50 px-3 py-2 text-sm text-tomato-700"><Crown className="size-4" />Owner access only · every action is audited</div>
        <Input label="Owner username" autoComplete="username" autoCapitalize="none" spellCheck={false} value={f.values.username} onChange={f.set('username')} error={f.errors.username} required />
        <Input label="Password" type="password" autoComplete="current-password" value={f.values.password} onChange={f.set('password')} required />
        {f.formError && <Alert tone="danger">{f.formError}</Alert>}
        <Button type="submit" className="w-full" loading={f.busy} icon={LogIn}>Sign in as owner</Button>
      </form>
    </AuthShell>
  );
}

/** Shown after the first sign-in (or a reset): the initial password must be replaced before anything else. */
function ForcePasswordChange({ onDone, onLogout }: { onDone: () => Promise<void>; onLogout: () => Promise<void> }) {
  const f = useForm({ currentPassword: '', newPassword: '', confirm: '' });
  const nav = useNavigate();
  return (
    <AuthShell title="Set your new owner password" subtitle="Your initial password must be replaced before you can open the Owner Control Center.">
      <form className="space-y-4" noValidate onSubmit={async (e) => {
        e.preventDefault();
        if (f.values.newPassword !== f.values.confirm) { f.setFormError('New passwords do not match'); return; }
        const r = await f.submit(() => post('/owner/auth/change-password', { currentPassword: f.values.currentPassword, newPassword: f.values.newPassword }));
        if (r) { setCsrf(r.csrfToken); await onDone(); nav('/owner', { replace: true }); }
      }}>
        <Input label="Current (initial) password" type="password" autoComplete="current-password" value={f.values.currentPassword} onChange={f.set('currentPassword')} required />
        <Input label="New password" type="password" autoComplete="new-password" hint="12+ characters with upper and lower case letters, a number and a symbol" value={f.values.newPassword} onChange={f.set('newPassword')} required />
        <Input label="Confirm new password" type="password" autoComplete="new-password" value={f.values.confirm} onChange={f.set('confirm')} required />
        {f.formError && <Alert tone="danger">{f.formError}</Alert>}
        <Button type="submit" className="w-full" loading={f.busy} icon={KeyRound}>Save and open dashboard</Button>
        <button type="button" onClick={async () => { await onLogout(); nav('/owner/login'); }} className="w-full text-center text-sm text-muted hover:underline">Sign out</button>
      </form>
    </AuthShell>
  );
}

export function OwnerApp() {
  const [owner, setOwner] = useState<Owner | null>(null);
  const [loading, setLoading] = useState(true);
  const refresh = useCallback(async () => {
    try { const me = await get('/owner/auth/me'); setCsrf(me.csrfToken); setOwner(me.owner); } catch { setOwner(null); } finally { setLoading(false); }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);
  const logout = async () => { try { await post('/owner/auth/logout'); } finally { setOwner(null); setCsrf(''); } };
  useEffect(() => { document.title = 'Owner Control Center · PayOre'; }, []);
  if (loading) return <div className="grid h-full place-items-center"><Spinner label="Loading Owner Control Center…" /></div>;
  return (
    <Ctx.Provider value={{ owner, refresh, logout }}>
      <Suspense fallback={<Spinner />}>
        <Routes>
          <Route path="login" element={owner ? <Navigate to="/owner" replace /> : <OwnerLogin onDone={refresh} />} />
          <Route path="change-password" element={owner?.mustChangePassword ? <ForcePasswordChange onDone={refresh} onLogout={logout} /> : <Navigate to="/owner" replace />} />
          <Route element={!owner ? <Navigate to="/owner/login" replace /> : owner.mustChangePassword ? <Navigate to="/owner/change-password" replace /> : <OwnerLayout />}>
            <Route index element={<Overview />} />
            <Route path="companies" element={<Companies />} />
            <Route path="companies/:id" element={<CompanyProfile />} />
            <Route path="subscriptions" element={<Subscriptions />} />
            <Route path="plans" element={<Plans />} />
            <Route path="sponsored" element={<Sponsored />} />
            <Route path="finance" element={<Finance />} />
            <Route path="usage" element={<Usage />} />
            <Route path="system" element={<System />} />
            <Route path="*" element={<Navigate to="/owner" replace />} />
          </Route>
        </Routes>
      </Suspense>
    </Ctx.Provider>
  );
}
