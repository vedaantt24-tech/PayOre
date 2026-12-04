import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { LogIn } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { post, setCsrf } from '../../lib/api';
import { useForm } from '../../components/common';
import { Alert, Button, Input } from '../../components/ui';
import AuthShell from './AuthShell';

export default function Login() {
  const { user, refresh, setupRequired } = useAuth();
  const nav = useNavigate();
  const loc = useLocation() as any;
  const f = useForm({ email: '', password: '' });
  if (user) return <Navigate to={loc.state?.from ?? '/'} replace />;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = await f.submit(() => post('/auth/login', f.values));
    if (r) { setCsrf(r.csrfToken); await refresh(); nav(loc.state?.from ?? '/', { replace: true }); }
  };
  return (
    <AuthShell title="Sign in" subtitle="Welcome back to PayOre">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Input label="Work email" type="email" autoComplete="username" value={f.values.email} onChange={f.set('email')} error={f.errors.email} required />
        <Input label="Password" type="password" autoComplete="current-password" value={f.values.password} onChange={f.set('password')} error={f.errors.password} required />
        {f.formError && !Object.keys(f.errors).length && <Alert tone="danger">{f.formError}</Alert>}
        <Button type="submit" className="w-full" loading={f.busy} icon={LogIn}>Sign in</Button>
        <p className="text-center text-xs text-muted">Forgot your password? Ask your company administrator to reset it.</p>
        {setupRequired && <Alert tone="info">PayOre has not been set up yet. The owner creates your company and its first administrator from the Owner Control Center.</Alert>}
      </form>
    </AuthShell>
  );
}
