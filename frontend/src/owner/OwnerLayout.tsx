import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Bell, Building2, CreditCard, Crown, Gauge, Gift, Layers, LogOut, Menu, Activity, Settings2, Wallet, X } from 'lucide-react';
import { Logo } from '../components/common';
import { cx } from '../components/ui';
import { get, post } from '../lib/api';
import { fdatetime, initials } from '../lib/format';
import { useOwner } from './OwnerApp';

const NAV = [
  { to: '/owner', label: 'Overview', icon: Gauge, end: true },
  { to: '/owner/companies', label: 'Companies', icon: Building2 },
  { to: '/owner/subscriptions', label: 'Subscriptions', icon: CreditCard },
  { to: '/owner/sponsored', label: 'My Sponsored Companies', icon: Gift },
  { to: '/owner/plans', label: 'Plans & Discounts', icon: Layers },
  { to: '/owner/finance', label: 'Payments & Revenue', icon: Wallet },
  { to: '/owner/usage', label: 'Product Usage', icon: Activity },
  { to: '/owner/system', label: 'Notifications & System', icon: Settings2 },
];

function Nav({ onNav }: { onNav?: () => void }) {
  return (
    <nav className="flex-1 space-y-0.5 overflow-y-auto px-2 py-3" aria-label="Owner">
      {NAV.map((n) => (
        <NavLink key={n.to} to={n.to} end={n.end} onClick={onNav}
          className={({ isActive }) => cx('flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition', isActive ? 'bg-tomato-500 text-white shadow-sm' : 'text-sage-100/85 hover:bg-white/8 hover:text-white')}>
          <n.icon className="size-[18px] shrink-0" /><span className="truncate">{n.label}</span>
        </NavLink>
      ))}
    </nav>
  );
}

function Notifications() {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<{ items: any[]; unread: number }>({ items: [], unread: 0 });
  const nav = useNavigate();
  const ref = useRef<HTMLDivElement>(null);
  const load = () => get('/owner/notifications').then(setData).catch(() => undefined);
  useEffect(() => { load(); const t = setInterval(load, 60000); return () => clearInterval(t); }, []);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h);
  }, [open]);
  return (
    <div className="relative" ref={ref}>
      <button onClick={() => { setOpen(!open); load(); }} className="relative rounded-lg p-2 text-muted hover:bg-cream-200" aria-label={`Owner notifications (${data.unread} unread)`}>
        <Bell className="size-5" />{data.unread > 0 && <span className="absolute right-1 top-1 grid min-w-4 place-items-center rounded-full bg-tomato-500 px-1 text-[10px] font-bold text-white">{data.unread > 9 ? '9+' : data.unread}</span>}
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-2 w-[min(92vw,380px)] overflow-hidden rounded-xl border border-line bg-white shadow-[var(--shadow-pop)]">
          <div className="flex items-center justify-between border-b border-line px-4 py-2.5"><span className="text-sm font-semibold">Owner notifications</span>
            {data.unread > 0 && <button className="text-xs font-medium text-tomato-600" onClick={async () => { await post('/owner/notifications/read-all'); load(); }}>Mark all read</button>}</div>
          <div className="max-h-96 overflow-y-auto">
            {!data.items.length && <p className="px-4 py-8 text-center text-sm text-muted">No notifications yet.</p>}
            {data.items.slice(0, 30).map((n) => (
              <button key={n.id} onClick={async () => { if (!n.is_read) await post(`/owner/notifications/${n.id}/read`); setOpen(false); load(); if (n.link) nav(n.link); }}
                className={cx('block w-full border-b border-line px-4 py-3 text-left last:border-0 hover:bg-cream', !n.is_read && 'bg-tomato-50/50')}>
                <p className="text-sm font-medium">{n.title}</p>{n.message && <p className="text-xs text-muted">{n.message}</p>}<p className="mt-1 text-[11px] text-muted">{fdatetime(n.created_at)}</p>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default function OwnerLayout() {
  const { owner, logout } = useOwner();
  const [mobile, setMobile] = useState(false);
  const loc = useLocation(); const nav = useNavigate();
  useEffect(() => setMobile(false), [loc.pathname]);
  const title = NAV.find((n) => (n.end ? loc.pathname === n.to : loc.pathname.startsWith(n.to)))?.label ?? 'Owner Control Center';
  return (
    <div className="flex h-full">
      <aside className="hidden w-64 shrink-0 flex-col bg-sage-900 lg:flex">
        <div className="border-b border-white/10 px-4 py-4"><Logo light /><p className="mt-2 inline-flex items-center gap-1 rounded-full bg-tomato-500 px-2 py-0.5 text-[10px] font-bold tracking-wider text-white"><Crown className="size-3" />OWNER CONTROL CENTER</p></div>
        <Nav />
        <div className="border-t border-white/10 p-3 text-[11px] text-sage-300">Private · all actions audited</div>
      </aside>
      {mobile && (
        <div className="fixed inset-0 z-40 lg:hidden"><div className="absolute inset-0 bg-sage-900/50" onClick={() => setMobile(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-72 flex-col bg-sage-900"><div className="flex items-center justify-between border-b border-white/10 p-4"><Logo light /><button onClick={() => setMobile(false)} className="text-sage-100" aria-label="Close"><X className="size-5" /></button></div><Nav onNav={() => setMobile(false)} /></aside>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-line bg-cream/90 px-4 backdrop-blur md:px-6">
          <button className="rounded-lg p-2 lg:hidden" onClick={() => setMobile(true)} aria-label="Menu"><Menu className="size-5" /></button>
          <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{title}</p><p className="text-xs text-muted">PayOre business management</p></div>
          <Notifications />
          <div className="flex items-center gap-2">
            <span className="grid size-8 place-items-center rounded-full bg-tomato-500 text-xs font-bold text-white">{initials(owner?.fullName ?? 'O')}</span>
            <span className="hidden text-left md:block"><span className="block text-sm font-medium leading-tight">{owner?.fullName}</span><span className="block text-[11px] text-muted">Owner</span></span>
            <button onClick={async () => { await logout(); nav('/owner/login'); }} className="ml-1 rounded-lg p-2 text-muted hover:bg-tomato-50 hover:text-tomato-600" aria-label="Sign out" title="Sign out"><LogOut className="size-4" /></button>
          </div>
        </header>
        <main className="flex-1 overflow-y-auto px-4 py-5 md:px-6"><div className="mx-auto max-w-[1400px]"><Outlet /></div></main>
      </div>
    </div>
  );
}
