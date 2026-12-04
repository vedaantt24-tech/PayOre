/**
 * Payroll orchestration: loads data from MariaDB, runs the pure engine and stores results.
 */
import type { PoolConnection } from 'mysql2/promise';
import { execute, pool, query, queryOne } from '../../db/pool.js';
import { D, money, sum } from '../../utils/money.js';
import { addDays, addMonths, fyRange, fyStartYear, monthEnd, monthLabel } from '../../utils/dates.js';
import { HttpError, badRequest } from '../../utils/http.js';
import { lopDaysFor, holidaysBetween, nonWorkingSet, scheduleFor } from '../attendance.js';
import { loadSettings, type SettingsMap } from '../settings.js';
import { calculateEmployeePayroll, type EmployeePayrollInput, type EmployeePayrollResult, type SalaryAssignmentInput, type StructureLine } from './engine.js';
import { EMPTY_DECLARATION, type TaxDeclarationInput } from './tax.js';
import { cid } from '../../tenancy.js';

type Exec = PoolConnection | typeof pool;

export async function structureLines(structureId: number, conn: Exec = pool): Promise<StructureLine[]> {
  const rows = await query<any>(`SELECT sc.code, sc.name, sc.type, ssc.calc_type, ssc.value, sc.is_taxable, sc.is_prorated, sc.is_pf_wage, ssc.sort_order
    FROM salary_structure_components ssc JOIN salary_components sc ON sc.id = ssc.component_id
    JOIN salary_structures st ON st.id = ssc.structure_id
    WHERE ssc.structure_id = ? AND st.company_id = ? ORDER BY ssc.sort_order, sc.sort_order`, [structureId, cid()], conn);
  return rows.map((r) => ({ code: r.code, name: r.name, type: r.type, calcType: r.calc_type, value: r.value, isTaxable: !!r.is_taxable, isProrated: !!r.is_prorated, isPfWage: !!r.is_pf_wage, sortOrder: r.sort_order }));
}

export async function assignmentsFor(employeeId: number, from: string, to: string, conn: Exec = pool): Promise<SalaryAssignmentInput[]> {
  const rows = await query<any>(`SELECT * FROM employee_salary_assignments WHERE employee_id = ? AND company_id = ? AND status = 'active'
    AND effective_from <= ? AND (effective_to IS NULL OR effective_to >= ?) ORDER BY effective_from`, [employeeId, cid(), to, from], conn);
  const out: SalaryAssignmentInput[] = [];
  for (const r of rows) out.push({ annualCtc: r.annual_ctc, effectiveFrom: r.effective_from, effectiveTo: r.effective_to, lines: await structureLines(r.structure_id, conn) });
  return out;
}

export async function declarationFor(employeeId: number, fy: number, conn: Exec = pool): Promise<{ regime: 'new' | 'old' | null; decl: TaxDeclarationInput }> {
  const d = await queryOne<any>("SELECT * FROM tax_declarations WHERE employee_id = ? AND fy_start_year = ? AND status IN ('submitted','verified')", [employeeId, fy], conn);
  if (!d) return { regime: null, decl: EMPTY_DECLARATION };
  return {
    regime: d.regime,
    decl: {
      section80C: d.section_80c, section80D: d.section_80d, section80CCD1B: d.section_80ccd_1b, homeLoanInterest: d.home_loan_interest,
      rentPaidAnnual: d.rent_paid_annual, metroCity: !!d.metro_city, otherDeductions: d.other_deductions, otherIncome: d.other_income,
      previousEmployerIncome: d.previous_employer_income, previousEmployerTds: d.previous_employer_tds,
    },
  };
}

/** Year-to-date figures from finalized payroll in the same financial year, before the given month. */
export async function ytdFor(employeeId: number, fyFrom: string, beforeMonth: string, conn: Exec = pool) {
  const recs = await query<any>(`SELECT pr.id, pr.tds, pr.period_month FROM payroll_records pr JOIN payroll_runs r ON r.id = pr.payroll_run_id
    WHERE pr.employee_id = ? AND pr.is_void = 0 AND r.status = 'finalized' AND pr.period_month >= ? AND pr.period_month < ?`, [employeeId, fyFrom, beforeMonth], conn);
  if (!recs.length) return { taxable: '0', tds: '0', pf: '0', pt: '0', months: [] as string[] };
  const ids = recs.map((r) => r.id);
  const taxable = await queryOne<any>(`SELECT COALESCE(SUM(amount),0) AS s FROM payroll_earnings WHERE is_taxable = 1 AND payroll_record_id IN (?)`, [ids], conn);
  const pf = await queryOne<any>(`SELECT COALESCE(SUM(amount),0) AS s FROM payroll_deductions WHERE component_code = 'PF' AND payroll_record_id IN (?)`, [ids], conn);
  const pt = await queryOne<any>(`SELECT COALESCE(SUM(amount),0) AS s FROM payroll_deductions WHERE component_code = 'PT' AND payroll_record_id IN (?)`, [ids], conn);
  return { taxable: taxable.s, tds: sum(recs.map((r) => r.tds)).toFixed(2), pf: pf.s, pt: pt.s, months: recs.map((r) => r.period_month as string) };
}

export interface BuiltInput { input: EmployeePayrollInput; employee: any }

export async function buildEmployeeInput(conn: Exec, employee: any, periodMonth: string, settings: SettingsMap, opts: { includeOneTime?: boolean; runId?: number } = {}): Promise<EmployeePayrollInput> {
  const end = monthEnd(periodMonth);
  const s = await scheduleFor(employee.id, conn);
  const nonWorking = [...nonWorkingSet(periodMonth, end, s.weekly_offs, await holidaysBetween(periodMonth, end, conn))];
  const includeOneTime = opts.includeOneTime ?? true;
  const adjustments = includeOneTime ? await query<any>("SELECT * FROM payroll_adjustments WHERE employee_id = ? AND payroll_month = ? AND status = 'pending'", [employee.id, periodMonth], conn) : [];
  const reimbursements = includeOneTime && settings.payroll.reimbursementMode === 'payroll'
    ? await query<any>(`SELECT id, category, amount FROM reimbursements WHERE employee_id = ? AND status = 'approved' AND payout_mode = 'payroll'
        AND payroll_run_id IS NULL AND expense_date <= ?`, [employee.id, end], conn)
    : [];
  const advances = includeOneTime ? await query<any>(`SELECT id, amount, recovered_amount, monthly_recovery FROM salary_advances
      WHERE employee_id = ? AND status = 'active' AND issued_on <= ?`, [employee.id, end], conn) : [];

  const fyStart = fyStartYear(periodMonth, settings.financial.fyStartMonth);
  const fy = fyRange(fyStart, settings.financial.fyStartMonth);
  const { regime, decl } = await declarationFor(employee.id, fyStart, conn);
  const ytd = await ytdFor(employee.id, fy.from, periodMonth, conn);
  const [py, pm] = periodMonth.split('-').map(Number); const [ey, em] = fy.to.split('-').map(Number);
  const remaining = (ey - py) * 12 + (em - pm) + 1;
  // Exiting employees: no salary is projected beyond the exit month
  const remainingMonths = employee.exit_date && employee.exit_date <= fy.to ? Math.max(1, Math.min(remaining, ((Number(employee.exit_date.slice(0, 4)) - py) * 12 + (Number(employee.exit_date.slice(5, 7)) - pm) + 1))) : remaining;

  return {
    periodMonth,
    dateOfJoining: employee.date_of_joining,
    exitDate: employee.exit_date,
    assignments: await assignmentsFor(employee.id, periodMonth, end, conn),
    lopDays: await lopDaysFor(employee.id, periodMonth, end, settings.payroll.attendanceMode, conn),
    nonWorkingDates: nonWorking,
    adjustments: adjustments.map((a) => ({ id: a.id, kind: a.kind, category: a.category, description: a.description, amount: a.amount, isTaxable: !!a.is_taxable })),
    reimbursements: reimbursements.map((r) => ({ id: r.id, category: r.category, amount: r.amount })),
    advances: advances.map((a) => ({ id: a.id, remaining: D(a.amount).minus(a.recovered_amount).toFixed(2), monthlyRecovery: a.monthly_recovery })),
    pfApplicable: !!employee.pf_applicable,
    esiApplicable: !!employee.esi_applicable,
    ptApplicable: !!employee.pt_applicable,
    tax: {
      regime: regime ?? employee.tax_regime ?? 'new', declaration: decl,
      ytdTaxableSalary: ytd.taxable, ytdTds: ytd.tds, ytdEmployeePf: ytd.pf, ytdProfessionalTax: ytd.pt,
      remainingMonthsIncludingCurrent: remainingMonths,
      unrecordedPriorMonths: (() => {
        let n = 0;
        const startMonth = `${(employee.date_of_joining > fy.from ? employee.date_of_joining : fy.from).slice(0, 7)}-01`;
        for (let m = startMonth; m < periodMonth; m = addMonths(m, 1)) if (!ytd.months.includes(m)) n++;
        return n;
      })(),
    },
  };
}

export function payrollEmployeesSql() {
  return `SELECT e.*, d.name AS department_name, g.name AS designation_name,
    (SELECT account_last4 FROM employee_bank_accounts b WHERE b.employee_id = e.id AND b.is_primary = 1 LIMIT 1) AS bank_last4
    FROM employees e LEFT JOIN departments d ON d.id = e.department_id LEFT JOIN designations g ON g.id = e.designation_id
    WHERE e.status <> 'inactive' AND e.date_of_joining <= ? AND (e.exit_date IS NULL OR e.exit_date >= ?) AND e.company_id = ?`;
}

/** Calculates (or recalculates) every employee in a payroll run inside the given transaction. */
export async function calculateRun(conn: PoolConnection, runId: number) {
  const run = await queryOne<any>('SELECT * FROM payroll_runs WHERE id = ? AND company_id = ? FOR UPDATE', [runId, cid()], conn);
  if (!run) throw new HttpError(404, 'Payroll run not found');
  if (!['draft', 'calculated'].includes(run.status)) throw badRequest(`A ${run.status.replace('_', ' ')} payroll cannot be recalculated`);
  const settings = await loadSettings();
  const period = run.period_month; const end = monthEnd(period);
  await execute('DELETE FROM payroll_records WHERE payroll_run_id = ?', [runId], conn);

  const employees = await query<any>(payrollEmployeesSql(), [end, period, cid()], conn);
  const skipped: { employee_id: number; employee_code: string; name: string; reason: string }[] = [];
  let totals = { gross: D(0), ded: D(0), net: D(0), employer: D(0), count: 0 };
  let workingDays = 0;

  for (const emp of employees) {
    const name = `${emp.first_name} ${emp.last_name ?? ''}`.trim();
    const already = await queryOne<any>(`SELECT pr.id FROM payroll_records pr WHERE pr.employee_id = ? AND pr.period_month = ? AND pr.is_void = 0`, [emp.id, period], conn);
    if (already) { skipped.push({ employee_id: emp.id, employee_code: emp.employee_code, name, reason: 'Already paid in another payroll for this month' }); continue; }
    const input = await buildEmployeeInput(conn, emp, period, settings);
    if (!input.assignments.length) { skipped.push({ employee_id: emp.id, employee_code: emp.employee_code, name, reason: 'No salary assigned' }); continue; }
    const result = calculateEmployeePayroll(input, settings.payroll, settings.statutory, settings.tax);
    workingDays = result.workingDays;
    await storeRecord(conn, runId, period, emp, input, result);
    totals.gross = totals.gross.plus(result.grossEarnings); totals.ded = totals.ded.plus(result.totalDeductions);
    totals.net = totals.net.plus(result.netPay); totals.employer = totals.employer.plus(result.grossEarnings).plus(result.employerPf).plus(result.employerEsi);
    totals.count++;
  }
  await execute(`UPDATE payroll_runs SET status = 'calculated', employee_count = ?, total_gross = ?, total_deductions = ?, total_net = ?, total_employer_cost = ?,
      working_days = ?, calculated_at = NOW(), skipped_json = ? WHERE id = ?`,
    [totals.count, money(totals.gross), money(totals.ded), money(totals.net), money(totals.employer), workingDays, JSON.stringify(skipped), runId], conn);
  return { count: totals.count, skipped };
}

async function storeRecord(conn: PoolConnection, runId: number, period: string, emp: any, input: EmployeePayrollInput, res: EmployeePayrollResult) {
  const messages = [...res.errors, ...res.warnings];
  if (!emp.bank_last4) messages.push('No bank account on file');
  if (!emp.pan_last4) messages.push('PAN not recorded (TDS may need to be deducted at a higher rate)');
  const status = res.errors.length ? 'error' : messages.length ? 'warning' : 'ok';
  const ins = await execute(`INSERT INTO payroll_records (payroll_run_id, employee_id, period_month, employee_code, employee_name, department_name, designation_name,
      pan_last4, bank_last4, annual_ctc, calendar_days, working_days, eligible_days, lop_days, paid_days, gross_earnings, total_deductions, net_pay,
      employer_pf, employer_esi, tds, lop_amount, calculation_json, validation_status, validation_messages)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [runId, emp.id, period, emp.employee_code, `${emp.first_name} ${emp.last_name ?? ''}`.trim(), emp.department_name, emp.designation_name,
      emp.pan_last4, emp.bank_last4, res.annualCtc, res.calendarDays, res.workingDays, res.eligibleDays, res.lopDays, res.paidDays,
      res.grossEarnings, res.totalDeductions, res.netPay, res.employerPf, res.employerEsi, res.tds, res.lopAmount,
      JSON.stringify({ lopDays: input.lopDays, taxRegime: input.tax?.regime, tax: res.tax, employerEps: res.employerEps, taxableThisMonth: res.taxableThisMonth,
        refs: { adjustments: input.adjustments.map((a) => a.id), reimbursements: input.reimbursements.map((r) => r.id) } }),
      status, messages.join('\n') || null], conn);
  for (const e of res.earnings) {
    await execute('INSERT INTO payroll_earnings (payroll_record_id, component_code, component_name, amount, full_amount, is_taxable, source) VALUES (?,?,?,?,?,?,?)',
      [ins.insertId, e.code, e.name, e.amount, e.fullAmount ?? e.amount, e.isTaxable ? 1 : 0, e.source], conn);
  }
  for (const d of res.deductions) {
    await execute('INSERT INTO payroll_deductions (payroll_record_id, component_code, component_name, amount, source) VALUES (?,?,?,?,?)',
      [ins.insertId, d.code, d.name, d.amount, d.source], conn);
  }
  // advance recoveries are tracked by id for finalization
  const adv = res.deductions.filter((d) => d.source === 'advance').map((d) => ({ id: d.refId, amount: d.amount }));
  if (adv.length) {
    const cur = JSON.parse((await queryOne<any>('SELECT calculation_json FROM payroll_records WHERE id = ?', [ins.insertId], conn)).calculation_json);
    cur.refs.advances = adv;
    await execute('UPDATE payroll_records SET calculation_json = ? WHERE id = ?', [JSON.stringify(cur), ins.insertId], conn);
  }
  return ins.insertId;
}

function dueDate(period: string, day: number) {
  const next = addMonths(period, 1);
  const last = Number(monthEnd(next).slice(8, 10));
  return `${next.slice(0, 8)}${String(Math.min(day, last)).padStart(2, '0')}`;
}

/** Locks a payroll run: applies one-time items, recovers advances, records tax and compliance estimates. */
export async function finalizeRun(conn: PoolConnection, runId: number, userId: number) {
  const run = await queryOne<any>('SELECT * FROM payroll_runs WHERE id = ? AND company_id = ? FOR UPDATE', [runId, cid()], conn);
  if (!run) throw new HttpError(404, 'Payroll run not found');
  if (run.status !== 'approved') throw badRequest('Only an approved payroll can be finalized');
  const settings = await loadSettings();
  const records = await query<any>('SELECT * FROM payroll_records WHERE payroll_run_id = ? AND is_void = 0', [runId], conn);
  if (records.some((r) => r.validation_status === 'error')) throw badRequest('Resolve records with errors before finalizing');
  const fy = fyStartYear(run.period_month, settings.financial.fyStartMonth);

  for (const rec of records) {
    const calc = JSON.parse(rec.calculation_json ?? '{}');
    const refs = calc.refs ?? {};
    if (refs.adjustments?.length) await execute(`UPDATE payroll_adjustments SET status = 'applied', payroll_run_id = ? WHERE id IN (?)`, [runId, refs.adjustments], conn);
    if (refs.reimbursements?.length) await execute(`UPDATE reimbursements SET payroll_run_id = ? WHERE id IN (?)`, [runId, refs.reimbursements], conn);
    for (const a of refs.advances ?? []) {
      await execute(`UPDATE salary_advances SET recovered_amount = recovered_amount + ?, status = IF(recovered_amount + ? >= amount, 'closed', status) WHERE id = ?`, [a.amount, a.amount, a.id], conn);
    }
    if (calc.tax) {
      await execute(`INSERT INTO tax_calculations (employee_id, fy_start_year, payroll_record_id, regime, projected_gross, exemptions, deductions, taxable_income, annual_tax, monthly_tds, calculation_json)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)`, [rec.employee_id, fy, rec.id, calc.tax.regime, calc.tax.grossIncome, calc.tax.exemptions, calc.tax.deductions, calc.tax.taxableIncome, calc.tax.annualTax, calc.tax.monthlyTds, JSON.stringify(calc.tax)], conn);
    }
  }

  const ids = records.map((r) => r.id);
  const dsum = async (code: string) => ids.length ? D((await queryOne<any>('SELECT COALESCE(SUM(amount),0) AS s FROM payroll_deductions WHERE component_code = ? AND payroll_record_id IN (?)', [code, ids], conn)).s) : D(0);
  const st = settings.statutory;
  const items: [string, ReturnType<typeof D>, number][] = [
    ['PF', (await dsum('PF')).plus(sum(records.map((r) => r.employer_pf))), st.pf.dueDay],
    ['ESI', (await dsum('ESI')).plus(sum(records.map((r) => r.employer_esi))), st.esi.dueDay],
    ['PT', await dsum('PT'), st.pt.dueDay],
    ['TDS', await dsum('TDS'), st.tds.dueDay],
  ];
  for (const [type, amt, day] of items) {
    if (amt.gt(0)) {
      await execute(`INSERT INTO compliance_records (company_id, compliance_type, period_month, due_date, amount_estimated, payroll_run_id, remarks) VALUES (?,?,?,?,?,?,?)`,
        [cid(), type, run.period_month, dueDate(run.period_month, day), amt.toFixed(2), runId, `Estimated from payroll for ${monthLabel(run.period_month)}`], conn);
    }
  }
  await execute("UPDATE payroll_runs SET status = 'finalized', finalized_by = ?, finalized_at = NOW() WHERE id = ?", [userId, runId], conn);
  return records.map((r) => r.id as number);
}

/** Controlled reversal of a finalized run. Everything it applied is undone and records are voided (kept for audit). */
export async function reverseRun(conn: PoolConnection, runId: number, userId: number, reason: string) {
  const run = await queryOne<any>('SELECT * FROM payroll_runs WHERE id = ? AND company_id = ? FOR UPDATE', [runId, cid()], conn);
  if (!run) throw new HttpError(404, 'Payroll run not found');
  if (run.status !== 'finalized') throw badRequest('Only a finalized payroll can be reversed');
  const paid = await queryOne<{ n: number }>("SELECT COUNT(*) AS n FROM payroll_records WHERE payroll_run_id = ? AND payment_status = 'paid'", [runId], conn);
  if (Number(paid?.n) > 0) throw badRequest('Some salaries are already marked as paid. Mark them as failed/unpaid before reversing.');
  const compPaid = await queryOne<{ n: number }>("SELECT COUNT(*) AS n FROM compliance_records WHERE payroll_run_id = ? AND status IN ('paid','filed')", [runId], conn);
  if (Number(compPaid?.n) > 0) throw badRequest('Statutory payments for this payroll are already recorded as paid. Reverse those first.');
  const records = await query<any>('SELECT * FROM payroll_records WHERE payroll_run_id = ? AND is_void = 0', [runId], conn);
  for (const rec of records) {
    const refs = JSON.parse(rec.calculation_json ?? '{}').refs ?? {};
    for (const a of refs.advances ?? []) {
      await execute(`UPDATE salary_advances SET recovered_amount = GREATEST(0, recovered_amount - ?), status = 'active' WHERE id = ?`, [a.amount, a.id], conn);
    }
  }
  await execute("UPDATE payroll_adjustments SET status = 'pending', payroll_run_id = NULL WHERE payroll_run_id = ?", [runId], conn);
  await execute("UPDATE reimbursements SET payroll_run_id = NULL WHERE payroll_run_id = ? AND status = 'approved'", [runId], conn);
  await execute("UPDATE compliance_records SET status = 'cancelled', remarks = CONCAT(COALESCE(remarks,''), ' [payroll reversed]') WHERE payroll_run_id = ?", [runId], conn);
  if (records.length) {
    await execute('DELETE FROM tax_calculations WHERE payroll_record_id IN (?)', [records.map((r) => r.id)], conn);
    await execute('UPDATE payslips SET is_void = 1, is_current = 0 WHERE payroll_record_id IN (?)', [records.map((r) => r.id)], conn);
  }
  await execute('UPDATE payroll_records SET is_void = 1 WHERE payroll_run_id = ?', [runId], conn);
  await execute("UPDATE payroll_runs SET status = 'reversed', reversed_by = ?, reversed_at = NOW(), reversal_reason = ? WHERE id = ?", [userId, reason, runId], conn);
}

/**
 * Salary arrears for a back-dated revision: for each finalized month on/after the effective date,
 * the difference between structure earnings under the new salary and what was paid becomes an arrears adjustment.
 */
export async function createArrearsForRevision(conn: PoolConnection, assignmentId: number, userId: number) {
  const a = await queryOne<any>('SELECT * FROM employee_salary_assignments WHERE id = ? AND company_id = ?', [assignmentId, cid()], conn);
  if (!a) return { total: '0.00', months: 0 };
  const settings = await loadSettings();
  const emp = await queryOne<any>('SELECT * FROM employees WHERE id = ? AND company_id = ?', [a.employee_id, cid()], conn);
  const recs = await query<any>(`SELECT pr.* FROM payroll_records pr JOIN payroll_runs r ON r.id = pr.payroll_run_id
    WHERE pr.employee_id = ? AND pr.is_void = 0 AND r.status = 'finalized' AND pr.period_month >= ? ORDER BY pr.period_month`, [a.employee_id, `${a.effective_from.slice(0, 7)}-01`], conn);
  if (!recs.length) return { total: '0.00', months: 0 };
  let total = D(0);
  const parts: string[] = [];
  for (const rec of recs) {
    const input = await buildEmployeeInput(conn, emp, rec.period_month, settings, { includeOneTime: false });
    input.lopDays = JSON.parse(rec.calculation_json ?? '{}').lopDays ?? input.lopDays;
    input.tax = null;
    const newRes = calculateEmployeePayroll(input, settings.payroll, settings.statutory, settings.tax);
    const newStructure = sum(newRes.earnings.filter((e) => e.source === 'structure').map((e) => e.amount));
    const paid = D((await queryOne<any>("SELECT COALESCE(SUM(amount),0) AS s FROM payroll_earnings WHERE payroll_record_id = ? AND source = 'structure'", [rec.id], conn)).s);
    const diff = newStructure.minus(paid);
    if (diff.gt(0)) { total = total.plus(diff); parts.push(`${monthLabel(rec.period_month)}: ${diff.toFixed(2)}`); }
  }
  if (total.gt(0)) {
    const lastFinal = await queryOne<any>("SELECT MAX(period_month) AS m FROM payroll_runs WHERE status = 'finalized' AND company_id = ?", [cid()], conn);
    const target = addMonths(lastFinal?.m ?? recs[recs.length - 1].period_month, 1);
    await execute(`INSERT INTO payroll_adjustments (employee_id, payroll_month, kind, category, description, amount, is_taxable, created_by)
      VALUES (?, ?, 'earning', 'arrears', ?, ?, 1, ?)`, [a.employee_id, target, `Salary arrears (${parts.join('; ')})`.slice(0, 255), total.toFixed(2), userId], conn);
  }
  await execute('UPDATE employee_salary_assignments SET arrears_processed = 1 WHERE id = ?', [assignmentId], conn);
  return { total: total.toFixed(2), months: recs.length };
}

