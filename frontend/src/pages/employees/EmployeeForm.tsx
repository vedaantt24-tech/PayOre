import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Save } from 'lucide-react';
import { useApi } from '../../hooks/useApi';
import { post, put } from '../../lib/api';
import { titleCase } from '../../lib/format';
import { EmployeeSelect, useForm } from '../../components/common';
import { Alert, Button, Card, Checkbox, Input, Modal, PageHeader, Select, Spinner, Textarea } from '../../components/ui';

const EMPTY = {
  employee_code: '', first_name: '', last_name: '', email: '', phone: '', date_of_birth: '', gender: '', marital_status: '', blood_group: '',
  department_id: '', designation_id: '', manager_id: '', work_schedule_id: '', employment_type: 'full_time', date_of_joining: '', confirmation_date: '', work_location: '',
  pan: '', aadhaar: '', uan: '', esi_number: '', pf_applicable: true, esi_applicable: true, pt_applicable: true, tax_regime: 'new',
  current_address: '', permanent_address: '', city: '', state: '', pincode: '', emergency_name: '', emergency_relation: '', emergency_phone: '', create_login: true,
};

export default function EmployeeForm() {
  const { id } = useParams();
  const editing = !!id;
  const nav = useNavigate();
  const existing = useApi<any>(editing ? `/employees/${id}` : null);
  const depts = useApi<any[]>('/org/departments');
  const desigs = useApi<any[]>('/org/designations');
  const schedules = useApi<any[]>('/org/work-schedules');
  const f = useForm<any>(EMPTY);
  const [created, setCreated] = useState<any>(null);

  useEffect(() => {
    if (existing.data) {
      const e = existing.data;
      f.setValues({ ...EMPTY, ...Object.fromEntries(Object.keys(EMPTY).map((k) => [k, e[k] ?? (typeof (EMPTY as any)[k] === 'boolean' ? (EMPTY as any)[k] : '')])),
        pf_applicable: !!e.pf_applicable, esi_applicable: !!e.esi_applicable, pt_applicable: !!e.pt_applicable, pan: '', aadhaar: '' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existing.data]);

  if (editing && existing.loading) return <Spinner />;
  const v = f.values;
  const toNull = (x: any) => (x === '' ? null : x);
  const payload = () => ({
    ...Object.fromEntries(Object.entries(v).map(([k, x]) => [k, typeof x === 'string' ? toNull(x.trim()) : x])),
    department_id: v.department_id ? Number(v.department_id) : null, designation_id: v.designation_id ? Number(v.designation_id) : null,
    manager_id: v.manager_id ? Number(v.manager_id) : null, work_schedule_id: v.work_schedule_id ? Number(v.work_schedule_id) : null,
    employment_type: v.employment_type, tax_regime: v.tax_regime, date_of_joining: v.date_of_joining,
  });
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = await f.submit(() => (editing ? put(`/employees/${id}`, payload()) : post('/employees', payload())), editing ? 'Employee updated' : 'Employee added');
    if (!r) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    if (editing) nav(`/employees/${id}`);
    else if (r.tempPassword) setCreated(r); else nav(`/employees/${r.id}`);
  };
  const E = f.errors;

  return (
    <form onSubmit={submit} noValidate>
      <PageHeader title={editing ? `Edit ${existing.data?.full_name}` : 'Add employee'} subtitle="Fields marked * are required. Sensitive identifiers are encrypted when stored."
        actions={<><Button type="button" variant="secondary" onClick={() => nav(-1)}>Cancel</Button><Button type="submit" icon={Save} loading={f.busy}>{editing ? 'Save changes' : 'Add employee'}</Button></>} />
      {f.formError && <div className="mb-4"><Alert tone="danger">{f.formError}</Alert></div>}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Basic details">
          <div className="grid gap-3 sm:grid-cols-2">
            <Input label="First name" required value={v.first_name} onChange={f.set('first_name')} error={E.first_name} />
            <Input label="Last name" value={v.last_name} onChange={f.set('last_name')} error={E.last_name} />
            <Input label="Work email" type="email" required value={v.email} onChange={f.set('email')} error={E.email} />
            <Input label="Phone" value={v.phone} onChange={f.set('phone')} error={E.phone} />
            <Input label="Employee ID" hint={editing ? undefined : 'Leave blank to auto-generate (EMP0001…)'} value={v.employee_code} onChange={f.set('employee_code')} error={E.employee_code} />
            <Input label="Date of birth" type="date" value={v.date_of_birth} onChange={f.set('date_of_birth')} error={E.date_of_birth} />
            <Select label="Gender" value={v.gender} onChange={f.set('gender')} placeholder="Select" options={['male', 'female', 'other', 'undisclosed'].map((x) => ({ value: x, label: titleCase(x) }))} />
            <Select label="Marital status" value={v.marital_status} onChange={f.set('marital_status')} placeholder="Select" options={['single', 'married', 'other'].map((x) => ({ value: x, label: titleCase(x) }))} />
            <Input label="Blood group" value={v.blood_group} onChange={f.set('blood_group')} />
          </div>
        </Card>
        <Card title="Employment">
          <div className="grid gap-3 sm:grid-cols-2">
            <Input label="Date of joining" type="date" required value={v.date_of_joining} onChange={f.set('date_of_joining')} error={E.date_of_joining} />
            <Select label="Employment type" value={v.employment_type} onChange={f.set('employment_type')} options={['full_time', 'part_time', 'contract', 'intern', 'probation'].map((x) => ({ value: x, label: titleCase(x) }))} />
            <Select label="Department" value={v.department_id} onChange={f.set('department_id')} placeholder="Select" options={(depts.data ?? []).filter((d) => d.is_active || String(d.id) === String(v.department_id)).map((d) => ({ value: d.id, label: d.name }))} />
            <Select label="Designation" value={v.designation_id} onChange={f.set('designation_id')} placeholder="Select" options={(desigs.data ?? []).filter((d) => d.is_active || String(d.id) === String(v.designation_id)).map((d) => ({ value: d.id, label: d.name }))} />
            <EmployeeSelect label="Reporting manager" value={v.manager_id} onChange={(x) => f.setValues({ ...v, manager_id: x })} placeholder="No manager" error={E.manager_id} />
            <Select label="Work schedule" value={v.work_schedule_id} onChange={f.set('work_schedule_id')} placeholder="Default schedule" options={(schedules.data ?? []).map((s) => ({ value: s.id, label: s.name }))} />
            <Input label="Confirmation date" type="date" value={v.confirmation_date} onChange={f.set('confirmation_date')} />
            <Input label="Work location" value={v.work_location} onChange={f.set('work_location')} />
          </div>
          {!editing && <div className="mt-4"><Checkbox label="Create a PayOre login for this employee" hint="A temporary password will be shown once. The employee must change it at first sign-in." checked={v.create_login} onChange={(x) => f.setValues({ ...v, create_login: x })} /></div>}
        </Card>
        <Card title="Statutory & tax">
          <div className="grid gap-3 sm:grid-cols-2">
            <Input label="PAN" placeholder={editing && existing.data?.pan_masked ? `${existing.data.pan_masked} (leave blank to keep)` : 'ABCDE1234F'} value={v.pan} onChange={f.set('pan')} error={E.pan} />
            <Input label="Aadhaar" hint="Collect only where lawfully required" placeholder={editing && existing.data?.aadhaar_masked ? `${existing.data.aadhaar_masked} (leave blank to keep)` : '12 digits'} value={v.aadhaar} onChange={f.set('aadhaar')} error={E.aadhaar} />
            <Input label="UAN (PF)" value={v.uan} onChange={f.set('uan')} />
            <Input label="ESI number" value={v.esi_number} onChange={f.set('esi_number')} />
            <Select label="Default tax regime" value={v.tax_regime} onChange={f.set('tax_regime')} options={[{ value: 'new', label: 'New regime' }, { value: 'old', label: 'Old regime' }]} />
          </div>
          <div className="mt-4 grid gap-2 sm:grid-cols-3">
            <Checkbox label="PF applicable" checked={v.pf_applicable} onChange={(x) => f.setValues({ ...v, pf_applicable: x })} />
            <Checkbox label="ESI applicable" checked={v.esi_applicable} onChange={(x) => f.setValues({ ...v, esi_applicable: x })} />
            <Checkbox label="Professional tax" checked={v.pt_applicable} onChange={(x) => f.setValues({ ...v, pt_applicable: x })} />
          </div>
        </Card>
        <Card title="Address & emergency contact">
          <div className="grid gap-3 sm:grid-cols-2">
            <Textarea label="Current address" className="sm:col-span-2" value={v.current_address} onChange={f.set('current_address')} />
            <Textarea label="Permanent address" className="sm:col-span-2" value={v.permanent_address} onChange={f.set('permanent_address')} />
            <Input label="City" value={v.city} onChange={f.set('city')} />
            <Input label="State" value={v.state} onChange={f.set('state')} />
            <Input label="PIN code" value={v.pincode} onChange={f.set('pincode')} error={E.pincode} />
            <Input label="Emergency contact name" value={v.emergency_name} onChange={f.set('emergency_name')} />
            <Input label="Relation" value={v.emergency_relation} onChange={f.set('emergency_relation')} />
            <Input label="Emergency phone" value={v.emergency_phone} onChange={f.set('emergency_phone')} />
          </div>
        </Card>
      </div>
      <Modal open={!!created} onClose={() => nav(`/employees/${created.id}`)} title="Employee added" footer={<Button onClick={() => nav(`/employees/${created.id}`)}>Open profile</Button>}>
        <div className="space-y-3 text-sm">
          <p>Employee <b>{created?.employee_code}</b> was created with a login.</p>
          <Alert tone="warning" title="Temporary password (shown only once)"><code className="mt-1 block rounded bg-white px-2 py-1 font-mono text-base text-ink">{created?.tempPassword}</code></Alert>
          <p className="text-muted">Share it privately with the employee. They will be asked to set a new password when they first sign in.</p>
        </div>
      </Modal>
    </form>
  );
}
