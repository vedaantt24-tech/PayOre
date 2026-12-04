import { useState } from 'react';
import { todayIST } from '../lib/format';
import { Input, cx } from '../components/ui';

export const RANGES = [['today', 'Today'], ['7d', 'Last 7 days'], ['30d', 'Last 30 days'], ['90d', 'Last 90 days'], ['year', 'This year'], ['all', 'All time'], ['custom', 'Custom']] as const;
export function useRange(initial = '30d') {
  const [range, setRange] = useState(initial);
  const [from, setFrom] = useState(''); const [to, setTo] = useState(todayIST());
  const qs = range === 'custom' ? (from && to ? `range=custom&from=${from}&to=${to}` : 'range=30d') : `range=${range}`;
  const control = (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex flex-wrap gap-1 rounded-lg border border-line bg-white p-1" role="radiogroup" aria-label="Date range">
        {RANGES.map(([k, l]) => <button key={k} role="radio" aria-checked={range === k} onClick={() => setRange(k)} className={cx('rounded-md px-2.5 py-1 text-xs font-medium', range === k ? 'bg-sage-400 text-sage-900' : 'text-muted hover:bg-cream')}>{l}</button>)}
      </div>
      {range === 'custom' && <><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From" /><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="To" /></>}
    </div>
  );
  return { qs, control };
}
