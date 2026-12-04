import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { post } from '../../lib/api';
import { useForm } from '../../components/common';
import { Alert, Button, Card, Input, PageHeader } from '../../components/ui';

export default function ChangePassword() {
  const { user, refresh } = useAuth();
  const nav = useNavigate();
  const f = useForm({ currentPassword: '', newPassword: '', confirm: '' });
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (f.values.newPassword !== f.values.confirm) { f.setFormError('New passwords do not match'); return; }
    const ok = await f.submit(() => post('/auth/change-password', { currentPassword: f.values.currentPassword, newPassword: f.values.newPassword }), 'Password changed');
    if (ok) { await refresh(); nav('/'); }
  };
  return (
    <div className="mx-auto max-w-md">
      <PageHeader title="Change password" subtitle={user?.mustChangePassword ? 'For your security, set a new password before continuing.' : 'Choose a strong password you do not use elsewhere.'} />
      <Card>
        <form onSubmit={submit} className="space-y-4">
          <Input label="Current / temporary password" type="password" autoComplete="current-password" value={f.values.currentPassword} onChange={f.set('currentPassword')} required />
          <Input label="New password" type="password" autoComplete="new-password" hint="At least 8 characters with letters and numbers" value={f.values.newPassword} onChange={f.set('newPassword')} required />
          <Input label="Confirm new password" type="password" autoComplete="new-password" value={f.values.confirm} onChange={f.set('confirm')} required />
          {f.formError && <Alert tone="danger">{f.formError}</Alert>}
          <Button type="submit" loading={f.busy} className="w-full">Update password</Button>
        </form>
      </Card>
    </div>
  );
}
