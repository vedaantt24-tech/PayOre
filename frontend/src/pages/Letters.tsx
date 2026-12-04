import { useEffect, useState } from 'react';
import { Download, FilePlus2, FileSignature, Pencil } from 'lucide-react';
import { useApi } from '../hooks/useApi';
import { download, post, put } from '../lib/api';
import { fdatetime } from '../lib/format';
import { EmployeeSelect, useAction, useForm } from '../components/common';
import { Alert, Badge, Button, Card, Checkbox, DataTable, EmptyState, Input, Modal, PageHeader, Select, Spinner, Tabs, Textarea } from '../components/ui';

export default function Letters() {
  const [tab, setTab] = useState('generate');
  return (
    <div>
      <PageHeader title="Letters & Documents" subtitle="Generate branded PDF letters from employee records" />
      <Tabs tabs={[{ key: 'generate', label: 'Generate letter' }, { key: 'history', label: 'Generated letters' }, { key: 'templates', label: 'Templates' }]} value={tab} onChange={setTab} />
      {tab === 'generate' && <Generate onDone={() => setTab('history')} />}
      {tab === 'history' && <History />}
      {tab === 'templates' && <Templates />}
    </div>
  );
}

function Generate({ onDone }: { onDone: () => void }) {
  const { data } = useApi<any>('/letters/templates');
  const [tpl, setTpl] = useState('');
  const [emp, setEmp] = useState('');
  const [eff, setEff] = useState('');
  const [preview, setPreview] = useState<any>(null);
  const [body, setBody] = useState('');
  const { run, busy } = useAction();
  useEffect(() => { setPreview(null); }, [tpl, emp, eff]);
  const load = () => run('p', async () => { const p = await post('/letters/preview', { template_id: Number(tpl), employee_id: Number(emp), effective_date: eff || null }); setPreview(p); setBody(p.body); });
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card title="1. Choose">
        <div className="space-y-3">
          <Select label="Letter template" value={tpl} onChange={(e) => setTpl(e.target.value)} placeholder="Select" options={(data?.templates ?? []).filter((t: any) => t.is_active).map((t: any) => ({ value: t.id, label: t.name }))} />
          <EmployeeSelect includeExited value={emp} onChange={setEmp} />
          <Input label="Effective date (optional)" type="date" value={eff} onChange={(e) => setEff(e.target.value)} hint="Used by confirmation and revision letters" />
          <Button variant="secondary" disabled={!tpl || !emp} loading={busy === 'p'} onClick={load}>Preview</Button>
        </div>
      </Card>
      <Card title="2. Review & generate" className="lg:col-span-2">
        {!preview ? <EmptyState icon={FileSignature} title="Select a template and employee, then preview" /> : (
          <div className="space-y-3">
            <p className="text-sm font-semibold">Subject: {preview.subject}</p>
            <Textarea label="Letter body (you can edit before generating)" rows={14} value={body} onChange={(e) => setBody(e.target.value)} />
            <Button icon={FilePlus2} loading={busy === 'g'} onClick={() => run('g', () => post('/letters/generate', { template_id: Number(tpl), employee_id: Number(emp), effective_date: eff || null, body }), 'Letter generated').then((ok) => { if (ok) onDone(); })}>Generate PDF</Button>
          </div>
        )}
      </Card>
    </div>
  );
}

function History() {
  const { data, loading } = useApi<any[]>('/letters/generated');
  const { run, busy } = useAction();
  return (
    <Card padded={false}><DataTable loading={loading} rows={data ?? []} empty={<EmptyState icon={FileSignature} title="No letters generated yet" />} columns={[
      { key: 'title', header: 'Letter' }, { key: 'name', header: 'Employee', render: (r) => `${r.name} (${r.employee_code})` }, { key: 'template_name', header: 'Template' },
      { key: 'generated_at', header: 'Generated', render: (r) => `${fdatetime(r.generated_at)} · ${r.generated_by_name ?? ''}` },
      { key: 'a', header: '', render: (r) => <Button size="sm" variant="secondary" icon={Download} loading={busy === `d${r.id}`} onClick={() => run(`d${r.id}`, () => download(`/letters/generated/${r.id}/download`))}>PDF</Button> }]} /></Card>
  );
}

function Templates() {
  const { data, loading, reload } = useApi<any>('/letters/templates');
  const [edit, setEdit] = useState<any>(null);
  const f = useForm({ name: '', subject: '', body: '', is_active: true });
  useEffect(() => { if (edit) f.setValues({ name: edit.name, subject: edit.subject, body: edit.body.replace(/\\n/g, '\n'), is_active: !!edit.is_active }); /* eslint-disable-next-line */ }, [edit]);
  if (loading) return <Spinner />;
  return (
    <>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {data.templates.map((t: any) => (
          <Card key={t.id} title={<span className="flex items-center gap-2">{t.name}{!t.is_active && <Badge tone="gray">Inactive</Badge>}</span>} subtitle={t.subject} actions={<Button size="sm" variant="secondary" icon={Pencil} onClick={() => setEdit(t)}>Edit</Button>}>
            <p className="line-clamp-4 whitespace-pre-line text-sm text-muted">{t.body.replace(/\\n/g, '\n')}</p>
          </Card>
        ))}
      </div>
      <Modal open={!!edit} onClose={() => setEdit(null)} size="lg" title={`Edit template · ${edit?.name ?? ''}`} footer={<><Button variant="secondary" onClick={() => setEdit(null)}>Cancel</Button>
        <Button loading={f.busy} onClick={async () => { if (await f.submit(() => put(`/letters/templates/${edit.id}`, f.values), 'Template saved')) { setEdit(null); reload(); } }}>Save</Button></>}>
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2"><Input label="Name" value={f.values.name} onChange={f.set('name')} /><Input label="Subject" value={f.values.subject} onChange={f.set('subject')} /></div>
          <Textarea label="Body" rows={14} value={f.values.body} onChange={f.set('body')} error={f.errors.body} />
          <p className="text-xs text-muted">Placeholders: {data.placeholders.map((p: string) => `{{${p}}}`).join(' ')}</p>
          <Checkbox label="Active" checked={f.values.is_active} onChange={(v) => f.setValues({ ...f.values, is_active: v })} />
          {f.formError && <Alert tone="danger">{f.formError}</Alert>}
        </div>
      </Modal>
    </>
  );
}
