import type { ReactNode } from 'react';
import { Logo } from '../../components/common';

export default function AuthShell({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <div className="grid min-h-full lg:grid-cols-2">
      <div className="relative hidden overflow-hidden bg-sage-900 p-12 lg:flex lg:flex-col lg:justify-between">
        <Logo light />
        <div className="relative z-10 max-w-md">
          <h2 className="text-3xl font-semibold leading-tight text-white">Payroll and people operations, <span className="text-sage-300">simply done.</span></h2>
          <p className="mt-4 text-sage-200">Employees, attendance, leave, payroll, payslips, reimbursements and compliance — in one place, on your own server.</p>
          <ul className="mt-8 space-y-2 text-sm text-sage-100">
            {['Accurate, auditable payroll runs', 'Self-service for every employee', 'Approval workflows with full history'].map((t) => (
              <li key={t} className="flex items-center gap-2"><span className="size-1.5 rounded-full bg-tomato-500" />{t}</li>
            ))}
          </ul>
        </div>
        <p className="relative z-10 text-xs text-sage-300">PayOre · Open-source stack · Your data stays with you</p>
        <div className="absolute -bottom-32 -right-32 size-96 rounded-full bg-sage-700/40" />
        <div className="absolute -right-10 top-24 size-40 rounded-full bg-tomato-500/20" />
      </div>
      <div className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden"><Logo /></div>
          <h1 className="text-2xl font-semibold text-ink">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
          <div className="mt-6">{children}</div>
        </div>
      </div>
    </div>
  );
}
