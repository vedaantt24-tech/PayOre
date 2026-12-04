import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useApi } from '../hooks/useApi';
import { qs } from '../lib/api';
import { addMonths, hours, monthLabel, todayIST } from '../lib/format';
import { Button, Spinner, cx } from './ui';

const STYLE: Record<string, string> = {
  present: 'bg-sage-100 text-sage-800', half_day: 'bg-sage-50 text-sage-700 ring-1 ring-inset ring-sage-300', absent: 'bg-tomato-50 text-tomato-700',
  on_leave: 'bg-sage-800 text-white', holiday: 'bg-cream-300 text-ink', weekly_off: 'bg-cream-200 text-muted', leave_pending: 'bg-white text-ink ring-1 ring-inset ring-dashed ring-tomato-300',
};

export default function AttendanceCalendar({ employeeId, month, onMonth }: { employeeId?: number; month: string; onMonth: (m: string) => void }) {
  const { data, loading } = useApi<any>(`/attendance/records${qs({ employeeId, month })}`);
  const [y, m] = month.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const today = todayIST();
  const cell = (d: number) => {
    const date = `${month}-${String(d).padStart(2, '0')}`;
    const rec = data?.records.find((r: any) => r.att_date === date);
    const hol = data?.holidays.find((h: any) => h.holiday_date === date);
    const leave = data?.leaves.find((l: any) => date >= l.from_date && date <= l.to_date);
    const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    let status = rec?.status ?? (leave ? (leave.status === 'approved' ? 'on_leave' : 'leave_pending') : hol ? 'holiday' : data?.weeklyOffs?.includes(dow) ? 'weekly_off' : null);
    if (rec && leave?.status === 'approved' && rec.status === 'absent') status = 'on_leave';
    const label = rec?.check_in ? `${rec.check_in.slice(11, 16)}${rec.check_out ? '–' + rec.check_out.slice(11, 16) : ''}` : leave ? leave.leave_type : hol?.name ?? (status === 'weekly_off' ? 'Off' : '');
    return { date, status, label, late: rec?.is_late, title: [date.split('-').reverse().join('-'), status?.replace('_', ' '), hol?.name, leave && `${leave.leave_type} (${leave.status.replace('_', ' ')})`, rec?.work_minutes ? hours(rec.work_minutes) : null].filter(Boolean).join(' · ') };
  };
  return (
    <div>
      <div className="mb-3 flex items-center justify-between">
        <Button size="sm" variant="secondary" icon={ChevronLeft} onClick={() => onMonth(addMonths(month, -1))} aria-label="Previous month" />
        <p className="text-sm font-semibold">{monthLabel(month)}</p>
        <Button size="sm" variant="secondary" icon={ChevronRight} onClick={() => onMonth(addMonths(month, 1))} disabled={month >= today.slice(0, 7)} aria-label="Next month" />
      </div>
      {loading && !data ? <Spinner /> : (
        <>
          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-muted">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => <div key={d} className="py-1">{d}</div>)}</div>
          <div className="grid grid-cols-7 gap-1">
            {Array.from({ length: first }).map((_, i) => <div key={`b${i}`} />)}
            {Array.from({ length: days }, (_, i) => cell(i + 1)).map((c, i) => (
              <div key={c.date} title={c.title} className={cx('flex min-h-14 flex-col rounded-lg p-1.5 text-left text-[11px] sm:min-h-16', c.status ? STYLE[c.status] : 'bg-white ring-1 ring-inset ring-line', c.date === today && 'outline-2 outline-tomato-500')}>
                <span className="flex items-center justify-between font-semibold">{i + 1}{c.late ? <span className="size-1.5 rounded-full bg-tomato-500" title="Late" /> : null}</span>
                <span className="mt-auto hidden truncate sm:block">{c.label}</span>
              </div>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap gap-3 text-[11px] text-muted">
            {[['present', 'Present'], ['half_day', 'Half day'], ['absent', 'Absent'], ['on_leave', 'On leave'], ['holiday', 'Holiday'], ['weekly_off', 'Weekly off']].map(([k, l]) => <span key={k} className="flex items-center gap-1.5"><span className={cx('size-3 rounded', STYLE[k])} />{l}</span>)}
            <span className="flex items-center gap-1.5"><span className="size-1.5 rounded-full bg-tomato-500" />Late</span>
          </div>
          {data?.summary && <p className="mt-2 text-xs text-muted">Present {data.summary.present} · Half days {data.summary.half_day} · Absent {data.summary.absent} · Late {data.summary.late} · Worked {hours(data.summary.minutes)}</p>}
        </>
      )}
    </div>
  );
}
