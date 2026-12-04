import { useEffect, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { Download, Plus, Users } from 'lucide-react';
import { useApi } from '../../hooks/useApi';
import { useAuth } from '../../context/AuthContext';
import { download, qs } from '../../lib/api';
import { fdate, initials, titleCase } from '../../lib/format';
import { DepartmentSelect, useAction } from '../../components/common';
import { Badge, Button, Card, EmptyState, ErrorState, PageHeader, Pagination, SearchInput, Select, Spinner } from '../../components/ui';

export default function EmployeeList() {
  const { can, user } = useAuth();
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const [q, setQ] = useState(sp.get('q') ?? '');
  const [debounced, setDebounced] = useState(q);
  const { run, busy } = useAction();
  useEffect(() => { const t = setTimeout(() => setDebounced(q), 300); return () => clearTimeout(t); }, [q]);
  const filters = { q: debounced, status: sp.get('status') ?? '', department_id: sp.get('department_id') ?? '', employment_type: sp.get('employment_type') ?? '', sort: sp.get('sort') ?? 'code', dir: sp.get('dir') ?? 'asc', page: sp.get('page') ?? '1' };
  const allowed = can('employees.view') || user?.hasReports;
  const { data, loading, error, reload } = useApi<any>(allowed ? `/employees${qs({ ...filters, pageSize: 20 })}` : null);
  if (!allowed) return user?.employeeId ? <Navigate to={`/employees/${user.employeeId}`} replace /> : <EmptyState title="No access" />;
  const setF = (k: string, v: string) => { const n = new URLSearchParams(sp); v ? n.set(k, v) : n.delete(k); if (k !== 'page') n.delete('page'); setSp(n, { replace: true }); };
  const sortBy = (k: string) => { const n = new URLSearchParams(sp); n.set('dir', filters.sort === k && filters.dir === 'asc' ? 'desc' : 'asc'); n.set('sort', k); setSp(n, { replace: true }); };
  const Th = ({ k, children }: { k?: string; children: string }) => <th className="th">{k ? <button onClick={() => sortBy(k)} className="uppercase hover:text-ink">{children}{filters.sort === k ? (filters.dir === 'asc' ? ' ↑' : ' ↓') : ''}</button> : children}</th>;

  return (
    <div>
      <PageHeader title={can('employees.view') ? 'Employees' : 'My team'} subtitle={data ? `${data.total} employee${data.total === 1 ? '' : 's'}` : undefined}
        actions={<>
          {can('reports.view') && <Button variant="secondary" icon={Download} loading={busy === 'x'} onClick={() => run('x', () => download(`/reports/employee_directory${qs({ format: 'xlsx', department_id: filters.department_id, status: filters.status })}`))}>Export</Button>}
          {can('employees.manage') && <Button icon={Plus} onClick={() => nav('/employees/new')}>Add employee</Button>}
        </>} />
      <Card padded={false}>
        <div className="grid gap-3 border-b border-line p-4 md:grid-cols-4">
          <SearchInput value={q} onChange={(v) => { setQ(v); setF('q', v); }} placeholder="Search name, code or email" className="md:col-span-1" />
          <DepartmentSelect value={filters.department_id} onChange={(v) => setF('department_id', v)} label="" />
          <Select value={filters.status} onChange={(e) => setF('status', e.target.value)} placeholder="All statuses" options={['onboarding', 'active', 'on_notice', 'exited', 'inactive'].map((s) => ({ value: s, label: titleCase(s) }))} />
          <Select value={filters.employment_type} onChange={(e) => setF('employment_type', e.target.value)} placeholder="All employment types" options={['full_time', 'part_time', 'contract', 'intern', 'probation'].map((s) => ({ value: s, label: titleCase(s) }))} />
        </div>
        {loading && !data ? <Spinner /> : error ? <ErrorState message={error} onRetry={reload} /> : !data.data.length ? (
          <EmptyState icon={Users} title={debounced || filters.status || filters.department_id ? 'No employees match these filters' : 'No employees yet'}
            text={can('employees.manage') ? 'Add your first employee to get started.' : undefined} action={can('employees.manage') && <Button icon={Plus} onClick={() => nav('/employees/new')}>Add employee</Button>} />
        ) : (
          <>
            <div className="scrollbar-thin overflow-x-auto">
              <table className="min-w-full">
                <thead className="border-b border-line bg-cream/70"><tr><Th k="name">Employee</Th><Th k="code">ID</Th><Th k="department">Department</Th><Th>Designation</Th><Th>Manager</Th><Th k="joining">Joined</Th><Th k="status">Status</Th></tr></thead>
                <tbody className="divide-y divide-line">
                  {data.data.map((e: any) => (
                    <tr key={e.id} onClick={() => nav(`/employees/${e.id}`)} className="cursor-pointer hover:bg-sage-50">
                      <td className="td"><div className="flex items-center gap-3"><span className="grid size-8 place-items-center rounded-full bg-sage-100 text-xs font-semibold text-sage-800">{initials(e.full_name)}</span><div><p className="font-medium">{e.full_name}</p><p className="text-xs text-muted">{e.email}</p></div></div></td>
                      <td className="td font-mono text-xs">{e.employee_code}</td>
                      <td className="td">{e.department_name ?? '—'}</td>
                      <td className="td">{e.designation_name ?? '—'}</td>
                      <td className="td">{e.manager_name?.trim() || '—'}</td>
                      <td className="td">{fdate(e.date_of_joining)}</td>
                      <td className="td"><Badge status={e.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={data.page} pages={Math.max(1, Math.ceil(data.total / data.pageSize))} total={data.total} onChange={(p) => setF('page', String(p))} />
          </>
        )}
      </Card>
    </div>
  );
}
