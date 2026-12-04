import { Link, Navigate, useNavigate } from 'react-router-dom';
import { Rocket } from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { post } from '../../lib/api';
import { useForm } from '../../components/common';
import { Alert, Button, Input } from '../../components/ui';
import AuthShell from './AuthShell';

export default function Register() {
  const { user, allowRegistration, loading } = useAuth();
  const nav = useNavigate();
  const [done, setDone] = useState<any>(null);
  const f = useForm({ companyName: '', fullName: '', email: '', phone: '', password: '', confirm: '' });
  if (user) return <Navigate to="/" replace />;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (f.values.password !== f.values.confirm) { f.setFormError('Passwords do not match'); return; }
    const r = await f.submit(() => post('/auth/register', { companyName: f.values.companyName, fullName: f.values.fullName, email: f.values.email, phone: f.values.phone || null, password: f.values.password }));
    if (r) setDone(r);
  };
  if (done) return (
    <AuthShell title="Your company is ready" subtitle={`Company ID ${done.companyCode} · ${done.plan} plan`}>
      <div className="space-y-4"><Alert tone="success">Registration complete. Sign in with the email and password you just created.</Alert><Button className="w-full" onClick={() => nav('/login')}>Go to sign in</Button></div>
    </AuthShell>
  );
  if (!loading && !allowRegistration) return (
    <AuthShell title="Registration closed"><Alert tone="info">New company registrations are currently closed. Please contact PayOre.</Alert><p className="mt-4 text-sm"><Link to="/login" className="text-tomato-600 hover:underline">Back to sign in</Link></p></AuthShell>
  );
  return (
    <AuthShell title="Register your company" subtitle="Create a private PayOre workspace for your company. You become its administrator.">
      <form onSubmit={submit} className="space-y-3.5" noValidate>
        <Input label="Company name" value={f.values.companyName} onChange={f.set('companyName')} error={f.errors.companyName} required />
        <Input label="Your full name" value={f.values.fullName} onChange={f.set('fullName')} error={f.errors.fullName} required />
        <div className="grid gap-3 sm:grid-cols-2">
          <Input label="Work email" type="email" value={f.values.email} onChange={f.set('email')} error={f.errors.email} required />
          <Input label="Phone (optional)" value={f.values.phone} onChange={f.set('phone')} />
        </div>
        <Input label="Password" type="password" hint="At least 8 characters with letters and numbers" value={f.values.password} onChange={f.set('password')} error={f.errors.password} required />
        <Input label="Confirm password" type="password" value={f.values.confirm} onChange={f.set('confirm')} required />
        {f.formError && <Alert tone="danger">{f.formError}</Alert>}
        <Button type="submit" className="w-full" loading={f.busy} icon={Rocket}>Create company account</Button>
        <p className="text-center text-sm text-muted">Already registered? <Link to="/login" className="font-medium text-tomato-600 hover:underline">Sign in</Link></p>
      </form>
    </AuthShell>
  );
}
