import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell, BadgeIndianRupee, CalendarCheck, CalendarDays, ChevronRight, ClipboardCheck, FileSignature, FileText, Gauge, HandCoins, KeyRound, Landmark,
  LogOut, Menu, PanelLeftClose, PanelLeftOpen, Receipt, Settings, ShieldCheck, Users, BarChart3, X, UserRound, type LucideIcon,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { Logo } from '../components/common';
import { cx } from '../components/ui';
import { get, post } from '../lib/api';
import { fdatetime, initials } from '../lib/format';

export interface NavItem { to: string; label: string; icon: LucideIcon; show: (can: (...p: string[]) => boolean, u: any, has: (f: string) => boolean) => boolean }

export const NAV: NavItem[] = [
  { to: '/', label: 'Dashboard', icon: Gauge, show: () => true },
  { to: '/employees', label: 'Employees', icon: Users, show: (can, u) => can('employees.view', 'employees.manage') || u.hasReports || !!u.employeeId },
  { to: '/attendance', label: 'Attendance', icon: CalendarCheck, show: (can, u) => !!u.employeeId || can('attendance.view_all', 'attendance.manage') || u.hasReports },
  { to: '/leave', label: 'Leave Management', icon: CalendarDays, show: (can, u) => !!u.employeeId || can('leave.view_all', 'leave.manage') },
  { to: '/payroll', label: 'Payroll', icon: BadgeIndianRupee, show: (can, _u, has) => has('payroll') && can('payroll.view', 'salary.view', 'salary.manage', 'payroll.process') },
  { to: '/reimbursements', label: 'Reimbursements', icon: Receipt, show: (can, u, has) => has('reimbursements') && (!!u.employeeId || can('reimbursements.view_all')) },
  { to: '/payslips', label: 'Payslips', icon: FileText, show: (can, u, has) => has('payslips') && (!!u.employeeId || can('payslips.view_all')) },
  { to: '/tax', label: 'Tax & Compliance', icon: Landmark, show: (can, u, has) => (has('tax_declarations') && (!!u.employeeId || can('tax.manage'))) || (has('compliance') && can('compliance.manage')) },
  { to: '/contractors', label: 'Contractors', icon: HandCoins, show: (can, _u, has) => has('contractors') && can('contractors.manage') },
  { to: '/letters', label: 'Letters & Documents', icon: FileSignature, show: (can, _u, has) => has('letters') && can('letters.manage') },
  { to: '/reports', label: 'Reports', icon: BarChart3, show: (can) => can('reports.view', 'reports.financial') },
  { to: '/approvals', label: 'Approvals', icon: ClipboardCheck, show: () => true },
  { to: '/settings', label: 'Settings', icon: Settings, show: (can) => can('settings.manage', 'users.manage', 'audit.view', 'employees.manage', 'leave.manage', 'attendance.manage', 'salary.manage') },
];

const LABELS: Record<string, string> = Object.fromEntries(NAV.map((n) => [n.to, n.label]));

function Breadcrumbs() {
  const { pathname } = useLocation();
  const parts = pathname.split('/').filter(Boolean);
  const top = parts.length ? `/${parts[0]}` : '/';
  return (
    <nav aria-label="Breadcrumb" className="hidden items-center gap-1 text-xs text-muted sm:flex">
      <Link to="/" className="hover:text-ink">Home</Link>
      {parts.length > 0 && <><ChevronRight className="size-3" /><Link to={top} className="hover:text-ink">{LABELS[top] ?? parts[0]}</Link></>}
      {parts.slice(1).map((p, i) => <span key={i} className="flex items-center gap-1"><ChevronRight className="size-3" /><span className="capitalize">{/^\d+$/.test(p) ? `#${p}` : p.replace(/-/g, ' ')}</span></span>)}
    </nav>
  );
}

function useClickOutside(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) close(); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [open, close]);
  return ref;
}

function Notifications() {
  const { unread, setUnread } = useAuth();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<any[]>([]);
  const nav = useNavigate();
  const ref = useClickOutside(open, () => setOpen(false));
  useEffect(() => {
    const t = setInterval(() => get('/notifications').then((d) => setUnread(d.unread)).catch(() => undefined), 60000);
    return () => clearInterval(t);
  }, [setUnread]);
  const toggle = async () => {
    setOpen(!open);
    if (!open) { const d = await get('/notifications'); setItems(d.items); setUnread(d.unread); }
  };
  const readAll = async () => { await post('/notifications/read-all'); setUnread(0); setItems((x) => x.map((i) => ({ ...i, is_read: 1 }))); };
  return (
    <div className="relative" ref={ref}>
      <button onClick={toggle} className="relative rounded-lg p-2 text-muted hover:bg-cream-200 hover:text-ink" aria-label={`Notifications (${unread} unread)`}>
        <Bell className="size-5" />
        {unread > 0 && <span className="absolute right-1 top-1 grid min-w-4 place-items-center rounded-full bg-tomato-500 px-1 text-[10px] font-bold text-white">{unread > 9 ? '9+' : unread}</span>}
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-2 w-[min(92vw,360px)] overflow-hidden rounded-xl border border-line bg-white shadow-[var(--shadow-pop)]">
          <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
            <span className="text-sm font-semibold">Notifications</span>
            {unread > 0 && <button onClick={readAll} className="text-xs font-medium text-tomato-600 hover:underline">Mark all read</button>}
          </div>
          <div className="scrollbar-thin max-h-96 overflow-y-auto">
            {!items.length && <p className="px-4 py-8 text-center text-sm text-muted">You're all caught up.</p>}
            {items.map((n) => (
              <button key={n.id} onClick={async () => { if (!n.is_read) { await post(`/notifications/${n.id}/read`); setUnread(Math.max(0, unread - 1)); } setOpen(false); if (n.link) nav(n.link); }}
                className={cx('block w-full border-b border-line px-4 py-3 text-left last:border-0 hover:bg-cream', !n.is_read && 'bg-sage-50')}>
                <p className="flex items-center gap-2 text-sm font-medium text-ink">{!n.is_read && <span className="size-1.5 rounded-full bg-tomato-500" />}{n.title}</p>
                {n.message && <p className="mt-0.5 line-clamp-2 text-xs text-muted">{n.message}</p>}
                <p className="mt-1 text-[11px] text-muted">{fdatetime(n.created_at)}</p>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function ProfileMenu() {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const nav = useNavigate();
  const ref = useClickOutside(open, () => setOpen(false));
  if (!user) return null;
  const role = user.roles.map((r) => r.replace('_', ' ')).join(', ');
  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen(!open)} className="flex items-center gap-2 rounded-lg p-1 pr-2 hover:bg-cream-200" aria-label="Account menu">
        <span className="grid size-8 place-items-center rounded-full bg-sage-400 text-xs font-bold text-sage-900">{initials(user.fullName)}</span>
        <span className="hidden text-left md:block"><span className="block text-sm font-medium leading-tight text-ink">{user.fullName}</span><span className="block text-[11px] capitalize leading-tight text-muted">{role}</span></span>
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-2 w-60 overflow-hidden rounded-xl border border-line bg-white py-1 shadow-[var(--shadow-pop)]">
          <div className="border-b border-line px-4 py-2.5"><p className="truncate text-sm font-medium">{user.fullName}</p><p className="truncate text-xs text-muted">{user.email}</p></div>
          {user.employeeId && <button onClick={() => { setOpen(false); nav(`/employees/${user.employeeId}`); }} className="flex w-full items-center gap-2 px-4 py-2 text-sm hover:bg-cream"><UserRound className="size-4 text-muted" />My profile</button>}
          <button onClick={() => { setOpen(false); nav('/change-password'); }} className="flex w-full items-center gap-2 px-4 py-2 text-sm hover:bg-cream"><KeyRound className="size-4 text-muted" />Change password</button>
          <button onClick={async () => { await logout(); nav('/login'); }} className="flex w-full items-center gap-2 px-4 py-2 text-sm text-tomato-600 hover:bg-tomato-50"><LogOut className="size-4" />Sign out</button>
        </div>
      )}
    </div>
  );
}

function SideNav({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  const { can, user, has } = useAuth();
  const items = NAV.filter((n) => n.show(can, user, has));
  return (
    <nav className="scrollbar-thin flex-1 space-y-0.5 overflow-y-auto px-2 py-3" aria-label="Main">
      {items.map((n) => (
        <NavLink key={n.to} to={n.to} end={n.to === '/'} onClick={onNavigate} title={collapsed ? n.label : undefined}
          className={({ isActive }) => cx('group flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition',
            isActive ? 'bg-sage-400 text-sage-900 shadow-sm' : 'text-sage-100/85 hover:bg-white/8 hover:text-white', collapsed && 'justify-center px-2')}>
          <n.icon className="size-[18px] shrink-0" />
          {!collapsed && <span className="truncate">{n.label}</span>}
        </NavLink>
      ))}
    </nav>
  );
}

export default function AppLayout() {
  const { companyName, plan } = useAuth();
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('payore.sidebar') === '1');
  const [mobile, setMobile] = useState(false);
  const loc = useLocation();
  useEffect(() => { localStorage.setItem('payore.sidebar', collapsed ? '1' : '0'); }, [collapsed]);
  useEffect(() => setMobile(false), [loc.pathname]);
  const title = LABELS[`/${loc.pathname.split('/')[1]}`] ?? 'PayOre';
  useEffect(() => { document.title = `${title} · PayOre`; }, [title]);

  return (
    <div className="flex h-full">
      {/* Desktop sidebar */}
      <aside className={cx('hidden shrink-0 flex-col bg-sage-900 transition-[width] duration-200 lg:flex', collapsed ? 'w-[68px]' : 'w-64')}>
        <div className={cx('flex h-16 items-center border-b border-white/10 px-4', collapsed && 'justify-center px-0')}><Logo collapsed={collapsed} light /></div>
        <SideNav collapsed={collapsed} />
        <div className="border-t border-white/10 p-2">
          <button onClick={() => setCollapsed(!collapsed)} className="flex w-full items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs text-sage-200 hover:bg-white/8" aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
            {collapsed ? <PanelLeftOpen className="size-4" /> : <><PanelLeftClose className="size-4" />Collapse</>}
          </button>
        </div>
      </aside>

      {/* Mobile drawer */}
      {mobile && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-sage-900/50" onClick={() => setMobile(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-72 flex-col bg-sage-900">
            <div className="flex h-16 items-center justify-between border-b border-white/10 px-4"><Logo light /><button onClick={() => setMobile(false)} className="text-sage-100" aria-label="Close menu"><X className="size-5" /></button></div>
            <SideNav collapsed={false} onNavigate={() => setMobile(false)} />
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-line bg-cream/90 px-4 backdrop-blur md:px-6">
          <button className="rounded-lg p-2 text-ink hover:bg-cream-200 lg:hidden" onClick={() => setMobile(true)} aria-label="Open menu"><Menu className="size-5" /></button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-ink">{title}</p>
            <Breadcrumbs />
          </div>
          <span className="hidden items-center gap-1.5 rounded-full border border-line bg-white px-3 py-1 text-xs text-muted md:flex"><ShieldCheck className="size-3.5 text-sage-600" />{companyName}</span>
          {plan && <Link to="/settings/subscription" className={cx('hidden rounded-full px-2.5 py-1 text-[11px] font-semibold sm:inline-block', plan.sponsored ? 'bg-tomato-50 text-tomato-700' : 'bg-sage-100 text-sage-800')} title="Your PayOre plan">{plan.sponsored ? 'Sponsored' : plan.name}{plan.fallback ? ' (limited)' : ''}</Link>}
          <Notifications />
          <ProfileMenu />
        </header>
        <main className="scrollbar-thin flex-1 overflow-y-auto px-4 py-5 md:px-6 md:py-6">
          <div className="mx-auto max-w-[1400px]"><Outlet /></div>
        </main>
      </div>
    </div>
  );
}
