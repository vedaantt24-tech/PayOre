import { useState } from 'react';
import { Download, Eye, FileText, History, RefreshCw } from 'lucide-react';
import { useApi } from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { download, get, post, qs } from '../lib/api';
import { fdatetime, inr, monthLabel } from '../lib/format';
import { useAction } from '../components/common';
import { Badge, Button, Card, DataTable, EmptyState, Input, Modal, PageHeader, Tabs } from '../components/ui';

export default function Payslips() {
  const { can, user } = useAuth();
  const tabs = [...(user?.employeeId ? [{ key: 'mine', label: 'My payslips' }] : []), ...(can('payslips.view_all') ? [{ key: 'all', label: 'All payslips' }] : [])];
  const [tab, setTab] = useState(tabs[0]?.key ?? 'mine');
  const [month, setMonth] = useState('');
  const { data, loading, reload } = useApi<any[]>(`/payslips${qs({ scope: tab === 'all' ? 'all' : undefined, month })}`);
  const { run, busy } = useAction();
  const [versions, setVersions] = useState<any[] | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  return (
    <div>
      <PageHeader title="Payslips" subtitle="Payslips are generated automatically when payroll is finalized" />
      {tabs.length > 1 && <Tabs tabs={tabs} value={tab} onChange={setTab} />}
      <Card padded={false} actions={<Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Filter month" />} title={tab === 'all' ? 'All payslips' : 'My payslips'}>
        <DataTable loading={loading} rows={data ?? []} pageSize={20} empty={<EmptyState icon={FileText} title="No payslips yet" text="They appear here after payroll for a month is finalized." />} columns={[
          { key: 'period_month', header: 'Month', sortable: true, render: (r) => <b>{monthLabel(r.period_month)}</b> },
          ...(tab === 'all' ? [{ key: 'employee_name', header: 'Employee', sortable: true, render: (r: any) => `${r.employee_name} (${r.employee_code})` }, { key: 'department_name', header: 'Department' }] : []),
          { key: 'gross_earnings', header: 'Gross', align: 'right', render: (r) => inr(r.gross_earnings) }, { key: 'total_deductions', header: 'Deductions', align: 'right', render: (r) => inr(r.total_deductions) },
          { key: 'net_pay', header: 'Net pay', align: 'right', sortable: true, render: (r) => <b>{inr(r.net_pay)}</b> }, { key: 'payment_status', header: 'Payment', render: (r) => <Badge status={r.payment_status} /> },
          { key: 'version', header: 'Version', render: (r) => `v${r.version}` },
          { key: 'a', header: '', render: (r) => <div className="flex gap-1">
            <Button size="sm" variant="ghost" icon={Eye} onClick={() => setPreview(`/api/payslips/${r.id}/download?inline=1`)} aria-label="Preview" />
            <Button size="sm" variant="secondary" icon={Download} loading={busy === `d${r.id}`} onClick={() => run(`d${r.id}`, () => download(`/payslips/${r.id}/download`))}>PDF</Button>
            {can('payslips.view_all') && tab === 'all' && <Button size="sm" variant="ghost" icon={History} onClick={async () => setVersions(await get(`/payslips/${r.id}/versions`))} aria-label="Versions" />}
            {can('payslips.regenerate') && tab === 'all' && <Button size="sm" variant="ghost" icon={RefreshCw} loading={busy === `r${r.id}`} onClick={() => run(`r${r.id}`, () => post(`/payslips/${r.id}/regenerate`), 'New payslip version generated').then(reload)} aria-label="Regenerate" />}
          </div> },
        ]} />
      </Card>
      <Modal open={!!versions} onClose={() => setVersions(null)} title="Payslip versions">
        <ul className="divide-y divide-line text-sm">{versions?.map((v) => <li key={v.id} className="flex items-center justify-between py-2"><span>v{v.version} · {fdatetime(v.generated_at)} · {v.generated_by_name ?? 'system'} {v.is_current ? <Badge status="active">Current</Badge> : null}{v.is_void ? <Badge status="reversed">Void</Badge> : null}</span>
          <Button size="sm" variant="secondary" icon={Download} onClick={() => run(`v${v.id}`, () => download(`/payslips/${v.id}/download`))}>PDF</Button></li>)}</ul>
      </Modal>
      <Modal open={!!preview} onClose={() => setPreview(null)} title="Payslip preview" size="xl">{preview && <iframe title="Payslip" src={preview} className="h-[75vh] w-full rounded-lg border border-line" />}</Modal>
    </div>
  );
}
