import { useEffect, useState } from 'react';
import { BarChart3, FileDown, FileSpreadsheet, FileText, Play } from 'lucide-react';
import { useApi } from '../hooks/useApi';
import { get, download, qs } from '../lib/api';
import { addMonths, currentMonth, fdate, inr, titleCase } from '../lib/format';
import { DepartmentSelect, EmployeeSelect, useAction } from '../components/common';
import { Button, Card, DataTable, EmptyState, ErrorState, Input, PageHeader, Select, Spinner, cx } from '../components/ui';

export default function Reports() {
  const { data: list, loading } = useApi<any[]>('/reports');
  const [key, setKey] = useState('');
  const [filters, setFilters] = useState<Record<string, string>>({ month: currentMonth(), from: '', to: '' });
  const [result, setResult] = useState<any>(null);
  const [err, setErr] = useState('');
  const [busyRun, setBusyRun] = useState(false);
  const { run, busy } = useAction();
  useEffect(() => { if (list?.length && !key) setKey(list[0].key); }, [list, key]);
  const def = list?.find((r) => r.key === key);
  useEffect(() => { setResult(null); setErr(''); }, [key]);
  const params = () => Object.fromEntries((def?.filters ?? []).map((f: string) => [f, filters[f] ?? '']));
  const go = async () => { setBusyRun(true); setErr(''); try { setResult(await get(`/reports/${key}${qs(params())}`)); } catch (e: any) { setErr(e.message); } finally { setBusyRun(false); } };
  const exp = (format: string) => run(format, () => download(`/reports/${key}${qs({ ...params(), format })}`));
  const set = (k: string) => (v: string) => setFilters({ ...filters, [k]: v });
  if (loading) return <Spinner />;
  if (!list?.length) return <EmptyState title="No reports available for your role" />;
  return (
    <div>
      <PageHeader title="Reports & Analytics" subtitle="Filter, preview and export as PDF, Excel or CSV" />
      <div className="grid gap-4 lg:grid-cols-4">
        <Card padded={false} className="lg:col-span-1">
          <ul className="p-2">{list.map((r) => (
            <li key={r.key}><button onClick={() => setKey(r.key)} className={cx('w-full rounded-lg px-3 py-2 text-left transition', key === r.key ? 'bg-sage-100' : 'hover:bg-cream')}>
              <p className="text-sm font-medium text-ink">{r.label}</p><p className="text-xs text-muted">{r.description}</p></button></li>
          ))}</ul>
        </Card>
        <div className="space-y-4 lg:col-span-3">
          <Card title={def?.label} subtitle={def?.description}>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {def?.filters.includes('month') && <Input label="Month" type="month" value={filters.month} onChange={(e) => set('month')(e.target.value)} />}
              {def?.filters.includes('from') && <Input label="From" type={['payroll_summary', 'payroll_history'].includes(key) ? 'month' : 'date'} value={filters.from} onChange={(e) => set('from')(e.target.value)} placeholder={addMonths(currentMonth(), -11)} />}
              {def?.filters.includes('to') && <Input label="To" type={['payroll_summary', 'payroll_history'].includes(key) ? 'month' : 'date'} value={filters.to} onChange={(e) => set('to')(e.target.value)} />}
              {def?.filters.includes('fy') && <Select label="Financial year" value={filters.fy ?? ''} onChange={(e) => set('fy')(e.target.value)} placeholder="Current FY" options={[0, 1, 2].map((i) => { const y = Number(currentMonth().slice(0, 4)) - (Number(currentMonth().slice(5)) >= 4 ? 0 : 1) - i; return { value: y, label: `FY ${y}-${String(y + 1).slice(2)}` }; })} />}
              {def?.filters.includes('department_id') && <DepartmentSelect value={filters.department_id ?? ''} onChange={set('department_id')} />}
              {def?.filters.includes('employee_id') && <EmployeeSelect includeExited value={filters.employee_id ?? ''} onChange={set('employee_id')} placeholder="All employees" />}
              {def?.filters.includes('status') && <Input label="Status" value={filters.status ?? ''} onChange={(e) => set('status')(e.target.value)} placeholder="e.g. approved" />}
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button icon={Play} loading={busyRun} onClick={go}>Run report</Button>
              <Button variant="secondary" icon={FileText} loading={busy === 'pdf'} onClick={() => exp('pdf')}>PDF</Button>
              <Button variant="secondary" icon={FileSpreadsheet} loading={busy === 'xlsx'} onClick={() => exp('xlsx')}>Excel</Button>
              <Button variant="secondary" icon={FileDown} loading={busy === 'csv'} onClick={() => exp('csv')}>CSV</Button>
            </div>
          </Card>
          {err ? <ErrorState message={err} /> : result ? (
            <Card padded={false} title={`${result.rows.length} row(s)`}>
              <DataTable rows={result.rows.map((r: any, i: number) => ({ ...r, __i: i }))} rowKey="__i" pageSize={25} empty={<EmptyState icon={BarChart3} title="No data for these filters" />}
                columns={result.columns.map((c: any) => ({ key: c.key, header: c.label, sortable: true, align: c.money ? 'right' : undefined, render: (r: any) => (r[c.key] == null ? '—' : c.money ? inr(r[c.key]) : c.date ? fdate(r[c.key]) : typeof r[c.key] === 'string' && /^[a-z_]+$/.test(r[c.key]) ? titleCase(r[c.key]) : r[c.key]) }))} />
            </Card>
          ) : <Card><EmptyState icon={BarChart3} title="Choose filters and run the report" /></Card>}
        </div>
      </div>
    </div>
  );
}
