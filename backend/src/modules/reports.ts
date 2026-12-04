import { Router, type Request } from 'express';
import ExcelJS from 'exceljs';
import { query } from '../db/pool.js';
import { can } from '../middleware/auth.js';
import { audit } from '../services/audit.js';
import { renderTablePdf } from '../services/pdf.js';
import { getSetting } from '../services/settings.js';
import { HttpError, badRequest, forbidden } from '../utils/http.js';
import { addMonths, formatDDMMYYYY, fyRange, fyStartYear, monthEnd, monthLabel, todayIST } from '../utils/dates.js';
import { cid } from '../tenancy.js';
import { hasFeature } from '../services/entitlements.js';

/** Current company id as a SQL integer literal. Always an integer from the server-side session, never user input. */
const CO = () => { const id = cid(); if (!Number.isInteger(id)) throw new Error('bad company'); return String(id); };

const r = Router();

type Col = { key: string; label: string; money?: boolean; date?: boolean };
interface ReportDef {
  key: string; label: string; description: string; permission: 'reports.view' | 'reports.financial';
  filters: ('month' | 'from' | 'to' | 'department_id' | 'employee_id' | 'status' | 'fy')[];
  build: (f: Record<string, string>) => Promise<{ columns: Col[]; rows: any[] }>;
}

const month = (f: Record<string, string>) => `${(f.month || todayIST()).slice(0, 7)}-01`;
const deptFilter = (f: Record<string, string>, col: string, params: unknown[]) => { if (f.department_id) { params.push(Number(f.department_id)); return ` AND ${col} = ?`; } return ''; };
const empFilter = (f: Record<string, string>, col: string, params: unknown[]) => { if (f.employee_id) { params.push(Number(f.employee_id)); return ` AND ${col} = ?`; } return ''; };

const REPORTS: ReportDef[] = [
  {
    key: 'payroll_summary', label: 'Monthly Payroll Summary', description: 'Totals for each payroll run in a period', permission: 'reports.financial', filters: ['from', 'to'],
    build: async (f) => {
      const from = `${(f.from || addMonths(todayIST(), -11)).slice(0, 7)}-01`; const to = `${(f.to || todayIST()).slice(0, 7)}-01`;
      const rows = await query<any>(`SELECT period_month, status, employee_count, total_gross, total_deductions, total_net, total_employer_cost FROM payroll_runs
        WHERE company_id = ${CO()} AND period_month BETWEEN ? AND ? AND status <> 'reversed' ORDER BY period_month`, [from, to]);
      return { columns: [{ key: 'month', label: 'Month' }, { key: 'status', label: 'Status' }, { key: 'employee_count', label: 'Employees' }, { key: 'total_gross', label: 'Gross', money: true },
        { key: 'total_deductions', label: 'Deductions', money: true }, { key: 'total_net', label: 'Net Pay', money: true }, { key: 'total_employer_cost', label: 'Employer Cost', money: true }],
        rows: rows.map((x) => ({ ...x, month: monthLabel(x.period_month) })) };
    },
  },
  {
    key: 'salary_register', label: 'Salary Register', description: 'Employee-wise earnings, deductions and net pay for a month', permission: 'reports.financial', filters: ['month', 'department_id'],
    build: async (f) => {
      const params: unknown[] = [month(f)];
      const w = f.department_id ? ' AND e.department_id = ?' : ''; if (f.department_id) params.push(Number(f.department_id));
      const rows = await query(`SELECT pr.employee_code, pr.employee_name, pr.department_name, pr.paid_days, pr.lop_days, pr.gross_earnings, pr.total_deductions, pr.net_pay, pr.payment_status
        FROM payroll_records pr JOIN payroll_runs r ON r.id = pr.payroll_run_id JOIN employees e ON e.id = pr.employee_id
        WHERE pr.company_id = ${CO()} AND pr.period_month = ? AND pr.is_void = 0 AND r.status IN ('approved','finalized','pending_approval','calculated') ${w} ORDER BY pr.employee_code`, params);
      return { columns: [{ key: 'employee_code', label: 'Code' }, { key: 'employee_name', label: 'Name' }, { key: 'department_name', label: 'Department' }, { key: 'paid_days', label: 'Paid Days' },
        { key: 'lop_days', label: 'LOP' }, { key: 'gross_earnings', label: 'Gross', money: true }, { key: 'total_deductions', label: 'Deductions', money: true }, { key: 'net_pay', label: 'Net Pay', money: true }, { key: 'payment_status', label: 'Payment' }], rows };
    },
  },
  {
    key: 'employee_directory', label: 'Employee Directory', description: 'All employees with department, designation and status', permission: 'reports.view', filters: ['department_id', 'status'],
    build: async (f) => {
      const params: unknown[] = []; let w = `WHERE e.company_id = ${CO()}` + deptFilter(f, 'e.department_id', params);
      if (f.status) { w += ' AND e.status = ?'; params.push(f.status); }
      const rows = await query(`SELECT e.employee_code, CONCAT(e.first_name,' ',COALESCE(e.last_name,'')) AS name, d.name AS department, g.name AS designation, e.email, e.phone,
        e.date_of_joining, e.employment_type, e.status, CONCAT(m.first_name,' ',COALESCE(m.last_name,'')) AS manager FROM employees e
        LEFT JOIN departments d ON d.id = e.department_id LEFT JOIN designations g ON g.id = e.designation_id LEFT JOIN employees m ON m.id = e.manager_id ${w} ORDER BY e.employee_code`, params);
      return { columns: [{ key: 'employee_code', label: 'Code' }, { key: 'name', label: 'Name' }, { key: 'department', label: 'Department' }, { key: 'designation', label: 'Designation' }, { key: 'email', label: 'Email' },
        { key: 'phone', label: 'Phone' }, { key: 'date_of_joining', label: 'Joined', date: true }, { key: 'employment_type', label: 'Type' }, { key: 'status', label: 'Status' }, { key: 'manager', label: 'Manager' }], rows };
    },
  },
  {
    key: 'attendance', label: 'Attendance Report', description: 'Monthly attendance summary per employee', permission: 'reports.view', filters: ['month', 'department_id', 'employee_id'],
    build: async (f) => {
      const from = month(f); const to = monthEnd(from); const params: unknown[] = [from, to, to, from];
      const w = deptFilter(f, 'e.department_id', params) + empFilter(f, 'e.id', params);
      const rows = await query(`SELECT e.employee_code, CONCAT(e.first_name,' ',COALESCE(e.last_name,'')) AS name, d.name AS department,
        COALESCE(SUM(a.status='present'),0) AS present, COALESCE(SUM(a.status='half_day'),0) AS half_day, COALESCE(SUM(a.status='absent'),0) AS absent,
        COALESCE(SUM(a.status='on_leave'),0) AS on_leave, COALESCE(SUM(a.is_late),0) AS late, COALESCE(SUM(a.is_early_exit),0) AS early_exit, ROUND(COALESCE(SUM(a.work_minutes),0)/60,1) AS hours
        FROM employees e LEFT JOIN departments d ON d.id = e.department_id LEFT JOIN attendance_records a ON a.employee_id = e.id AND a.att_date BETWEEN ? AND ?
        WHERE e.company_id = ${CO()} AND e.date_of_joining <= ? AND (e.exit_date IS NULL OR e.exit_date >= ?) AND e.status <> 'inactive' ${w} GROUP BY e.id ORDER BY e.employee_code`, params);
      return { columns: [{ key: 'employee_code', label: 'Code' }, { key: 'name', label: 'Name' }, { key: 'department', label: 'Department' }, { key: 'present', label: 'Present' }, { key: 'half_day', label: 'Half Days' },
        { key: 'absent', label: 'Absent' }, { key: 'on_leave', label: 'On Leave' }, { key: 'late', label: 'Late' }, { key: 'early_exit', label: 'Early Exit' }, { key: 'hours', label: 'Hours' }], rows };
    },
  },
  {
    key: 'leave', label: 'Leave Report', description: 'Leave requests by department, employee and status', permission: 'reports.view', filters: ['from', 'to', 'department_id', 'employee_id', 'status'],
    build: async (f) => {
      const params: unknown[] = [f.to || '9999-12-31', f.from || '1900-01-01'];
      let w = deptFilter(f, 'e.department_id', params) + empFilter(f, 'e.id', params);
      if (f.status) { w += ' AND lr.status = ?'; params.push(f.status); }
      const rows = await query(`SELECT e.employee_code, CONCAT(e.first_name,' ',COALESCE(e.last_name,'')) AS name, d.name AS department, lt.name AS leave_type,
        lr.from_date, lr.to_date, lr.days, lr.status, lr.reason FROM leave_requests lr JOIN employees e ON e.id = lr.employee_id JOIN leave_types lt ON lt.id = lr.leave_type_id
        LEFT JOIN departments d ON d.id = e.department_id WHERE lr.company_id = ${CO()} AND lr.from_date <= ? AND lr.to_date >= ? ${w} ORDER BY lr.from_date DESC`, params);
      return { columns: [{ key: 'employee_code', label: 'Code' }, { key: 'name', label: 'Name' }, { key: 'department', label: 'Department' }, { key: 'leave_type', label: 'Type' },
        { key: 'from_date', label: 'From', date: true }, { key: 'to_date', label: 'To', date: true }, { key: 'days', label: 'Days' }, { key: 'status', label: 'Status' }, { key: 'reason', label: 'Reason' }], rows };
    },
  },
  {
    key: 'reimbursements', label: 'Reimbursement Report', description: 'Expense claims and their status', permission: 'reports.financial', filters: ['from', 'to', 'employee_id', 'status'],
    build: async (f) => {
      const params: unknown[] = [f.from || '1900-01-01', f.to || '9999-12-31'];
      let w = empFilter(f, 'x.employee_id', params);
      if (f.status) { w += ' AND x.status = ?'; params.push(f.status); }
      const rows = await query(`SELECT e.employee_code, CONCAT(e.first_name,' ',COALESCE(e.last_name,'')) AS name, x.expense_date, x.category, x.amount, x.status, x.payout_mode, x.paid_reference
        FROM reimbursements x JOIN employees e ON e.id = x.employee_id WHERE x.company_id = ${CO()} AND x.expense_date BETWEEN ? AND ? ${w} ORDER BY x.expense_date DESC`, params);
      return { columns: [{ key: 'employee_code', label: 'Code' }, { key: 'name', label: 'Name' }, { key: 'expense_date', label: 'Date', date: true }, { key: 'category', label: 'Category' },
        { key: 'amount', label: 'Amount', money: true }, { key: 'status', label: 'Status' }, { key: 'payout_mode', label: 'Payout' }, { key: 'paid_reference', label: 'Reference' }], rows };
    },
  },
  {
    key: 'department_salaries', label: 'Department-wise Salaries', description: 'Payroll cost grouped by department for a month', permission: 'reports.financial', filters: ['month'],
    build: async (f) => {
      const rows = await query(`SELECT COALESCE(pr.department_name, 'Unassigned') AS department, COUNT(*) AS employees, SUM(pr.gross_earnings) AS gross, SUM(pr.total_deductions) AS deductions,
        SUM(pr.net_pay) AS net, ROUND(AVG(pr.gross_earnings), 2) AS average_gross, SUM(pr.gross_earnings + pr.employer_pf + pr.employer_esi) AS employer_cost
        FROM payroll_records pr JOIN payroll_runs r ON r.id = pr.payroll_run_id WHERE pr.company_id = ${CO()} AND pr.period_month = ? AND pr.is_void = 0 AND r.status <> 'reversed'
        GROUP BY pr.department_name ORDER BY gross DESC`, [month(f)]);
      return { columns: [{ key: 'department', label: 'Department' }, { key: 'employees', label: 'Employees' }, { key: 'gross', label: 'Gross', money: true }, { key: 'deductions', label: 'Deductions', money: true },
        { key: 'net', label: 'Net', money: true }, { key: 'average_gross', label: 'Avg Gross', money: true }, { key: 'employer_cost', label: 'Employer Cost', money: true }], rows };
    },
  },
  {
    key: 'deductions', label: 'Deductions Report', description: 'PF, ESI, PT, TDS and other deductions per employee', permission: 'reports.financial', filters: ['month', 'department_id'],
    build: async (f) => {
      const params: unknown[] = [month(f)]; const w = deptFilter(f, 'e.department_id', params);
      const rows = await query(`SELECT pr.employee_code, pr.employee_name,
        SUM(CASE WHEN d.component_code='PF' THEN d.amount ELSE 0 END) AS pf, SUM(CASE WHEN d.component_code='ESI' THEN d.amount ELSE 0 END) AS esi,
        SUM(CASE WHEN d.component_code='PT' THEN d.amount ELSE 0 END) AS pt, SUM(CASE WHEN d.component_code='TDS' THEN d.amount ELSE 0 END) AS tds,
        SUM(CASE WHEN d.component_code='ADVANCE' THEN d.amount ELSE 0 END) AS advance, SUM(CASE WHEN d.component_code NOT IN ('PF','ESI','PT','TDS','ADVANCE') THEN d.amount ELSE 0 END) AS other,
        pr.total_deductions FROM payroll_records pr JOIN payroll_runs r ON r.id = pr.payroll_run_id JOIN employees e ON e.id = pr.employee_id
        LEFT JOIN payroll_deductions d ON d.payroll_record_id = pr.id WHERE pr.company_id = ${CO()} AND pr.period_month = ? AND pr.is_void = 0 AND r.status <> 'reversed' ${w} GROUP BY pr.id ORDER BY pr.employee_code`, params);
      return { columns: [{ key: 'employee_code', label: 'Code' }, { key: 'employee_name', label: 'Name' }, { key: 'pf', label: 'PF', money: true }, { key: 'esi', label: 'ESI', money: true }, { key: 'pt', label: 'PT', money: true },
        { key: 'tds', label: 'TDS', money: true }, { key: 'advance', label: 'Advance', money: true }, { key: 'other', label: 'Other', money: true }, { key: 'total_deductions', label: 'Total', money: true }], rows };
    },
  },
  {
    key: 'tax_estimates', label: 'Tax Estimates (TDS)', description: 'Projected annual tax and TDS deducted in the financial year (estimates)', permission: 'reports.financial', filters: ['fy'],
    build: async (f) => {
      const { fyStartMonth } = await getSetting('financial');
      const fy = Number(f.fy) || fyStartYear(todayIST(), fyStartMonth); const range = fyRange(fy, fyStartMonth);
      const rows = await query(`SELECT e.employee_code, CONCAT(e.first_name,' ',COALESCE(e.last_name,'')) AS name,
        (SELECT tc.regime FROM tax_calculations tc WHERE tc.employee_id = e.id AND tc.fy_start_year = ? ORDER BY tc.id DESC LIMIT 1) AS regime,
        (SELECT tc.taxable_income FROM tax_calculations tc WHERE tc.employee_id = e.id AND tc.fy_start_year = ? ORDER BY tc.id DESC LIMIT 1) AS taxable_income,
        (SELECT tc.annual_tax FROM tax_calculations tc WHERE tc.employee_id = e.id AND tc.fy_start_year = ? ORDER BY tc.id DESC LIMIT 1) AS annual_tax,
        (SELECT COALESCE(SUM(pr.tds),0) FROM payroll_records pr JOIN payroll_runs r ON r.id = pr.payroll_run_id WHERE pr.employee_id = e.id AND pr.is_void = 0 AND r.status='finalized' AND pr.period_month BETWEEN ? AND ?) AS tds_deducted
        FROM employees e WHERE e.company_id = ${CO()} AND EXISTS (SELECT 1 FROM tax_calculations tc WHERE tc.employee_id = e.id AND tc.fy_start_year = ?) ORDER BY e.employee_code`, [fy, fy, fy, range.from, range.to, fy]);
      return { columns: [{ key: 'employee_code', label: 'Code' }, { key: 'name', label: 'Name' }, { key: 'regime', label: 'Regime' }, { key: 'taxable_income', label: 'Taxable Income (proj.)', money: true },
        { key: 'annual_tax', label: 'Annual Tax (est.)', money: true }, { key: 'tds_deducted', label: 'TDS Deducted', money: true }], rows };
    },
  },
  {
    key: 'contractor_payments', label: 'Contractor Payments', description: 'Invoices, TDS and payments to contractors', permission: 'reports.financial', filters: ['from', 'to', 'status'],
    build: async (f) => {
      const params: unknown[] = [f.from || '1900-01-01', f.to || '9999-12-31']; let w = '';
      if (f.status) { w = ' AND p.status = ?'; params.push(f.status); }
      const rows = await query(`SELECT c.contractor_code, c.name, p.invoice_number, p.invoice_date, c.tds_section, p.gross_amount, p.tds_amount, p.net_amount, p.status, p.payment_reference
        FROM contractor_payments p JOIN contractors c ON c.id = p.contractor_id WHERE p.company_id = ${CO()} AND p.invoice_date BETWEEN ? AND ? ${w} ORDER BY p.invoice_date DESC`, params);
      return { columns: [{ key: 'contractor_code', label: 'Code' }, { key: 'name', label: 'Contractor' }, { key: 'invoice_number', label: 'Invoice' }, { key: 'invoice_date', label: 'Date', date: true },
        { key: 'tds_section', label: 'Section' }, { key: 'gross_amount', label: 'Gross', money: true }, { key: 'tds_amount', label: 'TDS', money: true }, { key: 'net_amount', label: 'Net', money: true },
        { key: 'status', label: 'Status' }, { key: 'payment_reference', label: 'Reference' }], rows };
    },
  },
  {
    key: 'payroll_history', label: 'Payroll History', description: 'Month-by-month pay for employees', permission: 'reports.financial', filters: ['from', 'to', 'employee_id', 'department_id'],
    build: async (f) => {
      const from = `${(f.from || addMonths(todayIST(), -11)).slice(0, 7)}-01`; const to = `${(f.to || todayIST()).slice(0, 7)}-01`;
      const params: unknown[] = [from, to]; const w = empFilter(f, 'pr.employee_id', params) + deptFilter(f, 'e.department_id', params);
      const rows = await query<any>(`SELECT pr.period_month, pr.employee_code, pr.employee_name, pr.paid_days, pr.gross_earnings, pr.total_deductions, pr.net_pay, pr.payment_status, r.status AS run_status
        FROM payroll_records pr JOIN payroll_runs r ON r.id = pr.payroll_run_id JOIN employees e ON e.id = pr.employee_id
        WHERE pr.company_id = ${CO()} AND pr.period_month BETWEEN ? AND ? AND pr.is_void = 0 ${w} ORDER BY pr.period_month DESC, pr.employee_code`, params);
      return { columns: [{ key: 'month', label: 'Month' }, { key: 'employee_code', label: 'Code' }, { key: 'employee_name', label: 'Name' }, { key: 'paid_days', label: 'Paid Days' },
        { key: 'gross_earnings', label: 'Gross', money: true }, { key: 'total_deductions', label: 'Deductions', money: true }, { key: 'net_pay', label: 'Net', money: true },
        { key: 'run_status', label: 'Payroll' }, { key: 'payment_status', label: 'Payment' }], rows: rows.map((x) => ({ ...x, month: monthLabel(x.period_month) })) };
    },
  },
];

const allowed = (req: Request, d: ReportDef) => can(req, d.permission);

r.get('/', (req, res) => {
  res.json(REPORTS.filter((d) => allowed(req, d)).map(({ key, label, description, filters, permission }) => ({ key, label, description, filters, permission })));
});

r.get('/:key', async (req, res) => {
  const def = REPORTS.find((d) => d.key === req.params.key);
  if (!def) throw badRequest('Unknown report');
  if (!allowed(req, def)) throw forbidden();
  if (def.permission === 'reports.financial' && !['payroll_summary', 'salary_register'].includes(def.key) && !(await hasFeature(req.user!.companyId, 'detailed_reports'))) {
    throw new HttpError(402, 'Detailed financial reports are not included in your plan. Please contact PayOre to upgrade.');
  }
  const filters = Object.fromEntries(Object.entries(req.query).map(([k, v]) => [k, String(v ?? '')])) as Record<string, string>;
  const { columns, rows } = await def.build(filters);
  const format = String(req.query.format ?? 'json');
  if (format === 'json') return res.json({ key: def.key, label: def.label, columns, rows });
  if (!(await hasFeature(req.user!.companyId, 'exports'))) throw new HttpError(402, 'Excel, PDF and CSV exports are not included in your plan. Please contact PayOre to upgrade.');

  await audit(req, { action: `export_${format}`, module: 'reports', recordId: def.key, newValue: filters });
  const fname = `${def.key}-${todayIST()}`;
  const display = (c: Col, v: any) => (v == null ? '' : c.date ? formatDDMMYYYY(String(v)) : v);
  if (format === 'csv') {
    const esc = (v: unknown) => { const s = String(v ?? ''); return /[",\n]/.test(s) || /^[=+\-@]/.test(s) ? `"${(/^[=+\-@]/.test(s) ? "'" : '') + s.replace(/"/g, '""')}"` : s; };
    const out = [columns.map((c) => esc(c.label)).join(','), ...rows.map((row) => columns.map((c) => esc(display(c, row[c.key]))).join(','))].join('\r\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${fname}.csv"`);
    return res.send('﻿' + out);
  }
  if (format === 'xlsx') {
    const wb = new ExcelJS.Workbook(); wb.creator = 'PayOre';
    const ws = wb.addWorksheet(def.label.slice(0, 31));
    ws.columns = columns.map((c) => ({ header: c.label, key: c.key, width: Math.max(12, c.label.length + 4), style: c.money ? { numFmt: '#,##0.00' } : {} }));
    rows.forEach((row) => ws.addRow(Object.fromEntries(columns.map((c) => [c.key, c.money ? Number(row[c.key] ?? 0) : display(c, row[c.key])]))));
    ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF9CAF88' } };
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${fname}.xlsx"`);
    await wb.xlsx.write(res);
    return res.end();
  }
  if (format === 'pdf') {
    const sub = Object.entries(filters).filter(([k, v]) => v && k !== 'format').map(([k, v]) => `${k.replace('_id', '')}: ${v}`).join('  ');
    const buf = await renderTablePdf(def.label, sub || `Generated ${formatDDMMYYYY(todayIST())}`, columns, rows.map((row) => Object.fromEntries(columns.map((c) => [c.key, display(c, row[c.key])]))));
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${fname}.pdf"`);
    return res.send(buf);
  }
  throw badRequest('Unknown export format');
});

export default r;
