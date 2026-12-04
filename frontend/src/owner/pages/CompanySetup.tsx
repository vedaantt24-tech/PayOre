import { useState } from 'react';
import { Building2, Copy } from 'lucide-react';
import { post } from '../../lib/api';
import { useForm } from '../../components/common';
import { Alert, Button, Card, Input } from '../../components/ui';

/** One-time setup of the single company PayOre serves, with its first Super Admin. */
export default function CompanySetup({ onDone }: { onDone: () => void }) {
  const f = useForm({ companyName: '', adminName: '', adminEmail: '', phone: '' });
  const [made, setMade] = useState<{ companyCode: string; tempPassword: string; email: string } | null>(null);
  const submit = async () => {
    const r = await f.submit(() => post('/owner/company', { ...f.values, phone: f.values.phone || null }), 'Company created');
    if (r) setMade({ companyCode: r.companyCode, tempPassword: r.tempPassword, email: f.values.adminEmail });
  };
  if (made) return (
    <Card title="Your company is ready" className="max-w-xl">
      <div className="space-y-3 text-sm">
        <p>Company ID <b>{made.companyCode}</b>. Give these sign-in details to the first administrator privately:</p>
        <div className="rounded-lg bg-cream p-3">
          <p>Sign-in page: <b>{window.location.origin}/login</b></p>
          <p>Email: <b>{made.email}</b></p>
          <p className="flex items-center gap-2">Temporary password: <code className="rounded bg-white px-2 py-0.5 font-semibold">{made.tempPassword}</code>
            <button className="text-tomato-600" aria-label="Copy password" onClick={() => navigator.clipboard?.writeText(made.tempPassword)}><Copy className="size-4" /></button></p>
        </div>
        <Alert tone="warning">This password is shown only once. The administrator must change it at first sign-in.</Alert>
        <Button onClick={onDone}>Go to the dashboard</Button>
      </div>
    </Card>
  );
  return (
    <Card title="Set up your company" subtitle="PayOre serves one company. Create it and its first administrator (Super Admin)." className="max-w-xl">
      <div className="grid gap-3">
        <Input label="Company name" required value={f.values.companyName} onChange={f.set('companyName')} error={f.errors.companyName} />
        <Input label="Administrator's full name" required value={f.values.adminName} onChange={f.set('adminName')} error={f.errors.adminName} />
        <Input label="Administrator's work email" type="email" required value={f.values.adminEmail} onChange={f.set('adminEmail')} error={f.errors.adminEmail} />
        <Input label="Phone (optional)" value={f.values.phone} onChange={f.set('phone')} />
        <p className="text-xs text-muted">Address, GST, PAN/TAN, PF/ESI, logo and payroll settings are filled in by the administrator under Settings → Company after signing in.</p>
        {f.formError && !Object.keys(f.errors).length && <Alert tone="danger">{f.formError}</Alert>}
        <Button icon={Building2} loading={f.busy} onClick={submit}>Create company</Button>
      </div>
    </Card>
  );
}
