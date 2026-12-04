/**
 * PayOre payroll calculation engine.
 *
 * Pure functions only: no database access, so every rule can be unit tested.
 * All money uses decimal.js (never JavaScript floating point).
 */
import { D, Decimal, max0, rupee, sum } from '../../utils/money.js';
import { daysInMonth, eachDay, maxDate, minDate, monthEnd, dayOfWeek } from '../../utils/dates.js';
import type { PayrollConfig, StatutoryConfig, TaxConfig } from './config.js';
import { computeAnnualTax, monthlyTds, type AnnualTaxResult, type TaxDeclarationInput } from './tax.js';

export type CalcType = 'fixed' | 'percent_of_ctc' | 'percent_of_basic' | 'balancing';

export interface StructureLine {
  code: string;
  name: string;
  type: 'earning' | 'deduction';
  calcType: CalcType;
  value: string | number;
  isTaxable: boolean;
  isProrated: boolean;
  isPfWage: boolean;
  sortOrder?: number;
}

export interface SalaryAssignmentInput {
  annualCtc: string | number;
  effectiveFrom: string;
  effectiveTo: string | null;
  lines: StructureLine[];
}

export interface AdjustmentInput { id?: number; kind: 'earning' | 'deduction'; category: string; description: string; amount: string | number; isTaxable: boolean }
export interface ReimbursementInput { id?: number; category: string; amount: string | number }
export interface AdvanceInput { id?: number; remaining: string | number; monthlyRecovery: string | number }

export interface TaxContext {
  regime: 'new' | 'old';
  declaration: TaxDeclarationInput;
  ytdTaxableSalary: string | number;   // taxable salary already paid in this FY (finalized months)
  ytdTds: string | number;
  ytdEmployeePf: string | number;
  ytdProfessionalTax: string | number;
  remainingMonthsIncludingCurrent: number;
  /** Employed months earlier in this FY with no payroll in PayOre (e.g. PayOre adopted mid-year). Projected at the current rate. */
  unrecordedPriorMonths?: number;
}

export interface EmployeePayrollInput {
  periodMonth: string;               // YYYY-MM-01
  dateOfJoining: string;
  exitDate: string | null;
  assignments: SalaryAssignmentInput[];
  /** date -> LOP fraction (1 = full day, 0.5 = half day) from absences and unpaid leave */
  lopDays: Record<string, number>;
  /** non-working dates in the month (weekly offs + holidays); used for working-day counts */
  nonWorkingDates: string[];
  adjustments: AdjustmentInput[];
  reimbursements: ReimbursementInput[];
  advances: AdvanceInput[];
  pfApplicable: boolean;
  esiApplicable: boolean;
  ptApplicable: boolean;
  tax: TaxContext | null;
}

export interface Line { code: string; name: string; amount: string; fullAmount?: string; isTaxable?: boolean; source: string; refId?: number }

export interface EmployeePayrollResult {
  calendarDays: number;
  workingDays: number;
  eligibleDays: number;
  lopDays: number;
  paidDays: number;
  annualCtc: string;
  earnings: Line[];
  deductions: Line[];
  grossEarnings: string;
  totalDeductions: string;
  netPay: string;
  employerPf: string;
  employerEps: string;
  employerEsi: string;
  tds: string;
  lopAmount: string;
  taxableThisMonth: string;
  tax: (AnnualTaxResult & { monthlyTds: string; projectedAnnualSalary: string }) | null;
  warnings: string[];
  errors: string[];
}

export interface FullMonthBreakup {
  monthlyCtc: Decimal;
  earnings: { line: StructureLine; amount: Decimal }[];
  deductions: { line: StructureLine; amount: Decimal }[];
  employerPf: Decimal;
  warnings: string[];
}

const ORDER: Record<CalcType, number> = { fixed: 0, percent_of_ctc: 0, percent_of_basic: 1, balancing: 2 };

/** Full-month salary breakup for a given annual CTC and structure, before attendance and statutory deductions. */
export function computeFullMonth(annualCtc: string | number, lines: StructureLine[], stat: StatutoryConfig, pfApplicable: boolean): FullMonthBreakup {
  const monthlyCtc = D(annualCtc).dividedBy(12);
  const warnings: string[] = [];
  const sorted = [...lines].sort((a, b) => ORDER[a.calcType] - ORDER[b.calcType] || (a.sortOrder ?? 100) - (b.sortOrder ?? 100));
  const amounts = new Map<string, Decimal>();
  const basicLine = lines.find((l) => l.code === 'BASIC') ?? lines.find((l) => l.isPfWage && l.type === 'earning');

  const valueOf = (l: StructureLine): Decimal => {
    switch (l.calcType) {
      case 'fixed': return D(l.value);
      case 'percent_of_ctc': return monthlyCtc.times(D(l.value)).dividedBy(100);
      case 'percent_of_basic': {
        const basic = basicLine ? amounts.get(basicLine.code) : undefined;
        if (!basic) { warnings.push(`${l.name} is a % of Basic but no Basic component exists`); return new Decimal(0); }
        return basic.times(D(l.value)).dividedBy(100);
      }
      default: return new Decimal(0);
    }
  };

  for (const l of sorted) if (l.calcType !== 'balancing') amounts.set(l.code, valueOf(l).toDecimalPlaces(2));

  const pfWageFull = sum(lines.filter((l) => l.type === 'earning' && l.isPfWage).map((l) => amounts.get(l.code) ?? 0));
  const employerPf = stat.pf.enabled && pfApplicable && stat.pf.employerInCtc
    ? pfContribution(pfWageFull, stat, stat.pf.employerRate)
    : new Decimal(0);

  const balancing = sorted.filter((l) => l.calcType === 'balancing');
  if (balancing.length) {
    const fixedEarnings = sum(lines.filter((l) => l.type === 'earning' && l.calcType !== 'balancing').map((l) => amounts.get(l.code) ?? 0));
    let remainder = monthlyCtc.minus(fixedEarnings).minus(employerPf).toDecimalPlaces(2);
    if (remainder.isNegative()) {
      warnings.push('Salary components exceed the CTC; balancing allowance set to zero');
      remainder = new Decimal(0);
    }
    // the first balancing earning takes the remainder; others are zero
    balancing.forEach((l, i) => amounts.set(l.code, i === 0 && l.type === 'earning' ? remainder : new Decimal(0)));
  }

  return {
    monthlyCtc,
    earnings: lines.filter((l) => l.type === 'earning').map((line) => ({ line, amount: amounts.get(line.code) ?? new Decimal(0) })),
    deductions: lines.filter((l) => l.type === 'deduction').map((line) => ({ line, amount: amounts.get(line.code) ?? new Decimal(0) })),
    employerPf,
    warnings,
  };
}

export function pfContribution(pfWage: Decimal, stat: StatutoryConfig, rate: number): Decimal {
  const base = stat.pf.restrictToCeiling ? Decimal.min(pfWage, stat.pf.wageCeiling) : pfWage;
  return rupee(base.times(rate).dividedBy(100));
}

export function professionalTax(gross: Decimal, stat: StatutoryConfig, month: number): Decimal {
  for (const s of stat.pt.slabs) {
    if (gross.gte(s.min) && (s.max === null || gross.lte(s.max))) {
      return D(month === 2 && s.februaryAmount != null ? s.februaryAmount : s.amount);
    }
  }
  return new Decimal(0);
}

/** Count of days in [from,to] that count towards the proration basis. */
function basisUnits(from: string, to: string, basis: PayrollConfig['prorationBasis'], nonWorking: Set<string>, dim: number): Decimal {
  if (from > to) return new Decimal(0);
  const days = eachDay(from, to);
  if (basis === 'working') return new Decimal(days.filter((d) => !nonWorking.has(d)).length);
  if (basis === 'fixed30') return new Decimal(days.length).times(30).dividedBy(dim);
  return new Decimal(days.length);
}

export function calculateEmployeePayroll(
  input: EmployeePayrollInput,
  cfg: PayrollConfig,
  stat: StatutoryConfig,
  taxCfg: TaxConfig,
): EmployeePayrollResult {
  const warnings: string[] = [];
  const errors: string[] = [];
  const start = input.periodMonth;
  const end = monthEnd(start);
  const [year, month] = start.split('-').map(Number);
  const dim = daysInMonth(year, month);
  const nonWorking = new Set(input.nonWorkingDates);
  const workingDays = eachDay(start, end).filter((d) => !nonWorking.has(d)).length;
  const basisTotal = cfg.prorationBasis === 'working' ? new Decimal(workingDays) : cfg.prorationBasis === 'fixed30' ? new Decimal(30) : new Decimal(dim);
  const r = (v: Decimal) => (cfg.roundToRupee ? rupee(v) : v.toDecimalPlaces(2));

  // Employment window within the month
  const winFrom = maxDate(start, input.dateOfJoining);
  const winTo = input.exitDate ? minDate(end, input.exitDate) : end;
  const eligibleDays = winFrom <= winTo ? eachDay(winFrom, winTo).length : 0;

  // LOP limited to the employment window
  const lopEntries = Object.entries(input.lopDays).filter(([d]) => d >= winFrom && d <= winTo);
  const lopTotal = lopEntries.reduce((a, [, f]) => a + f, 0);

  const empty = (): EmployeePayrollResult => ({
    calendarDays: dim, workingDays, eligibleDays, lopDays: lopTotal, paidDays: Math.max(0, eligibleDays - lopTotal), annualCtc: '0.00',
    earnings: [], deductions: [], grossEarnings: '0.00', totalDeductions: '0.00', netPay: '0.00', employerPf: '0.00', employerEps: '0.00',
    employerEsi: '0.00', tds: '0.00', lopAmount: '0.00', taxableThisMonth: '0.00', tax: null, warnings, errors,
  });

  if (eligibleDays === 0) { errors.push('Employee is not employed during this payroll month'); return empty(); }

  // Effective-dated salary segments overlapping the employment window
  const segments = input.assignments
    .map((a) => ({ a, from: maxDate(winFrom, a.effectiveFrom), to: minDate(winTo, a.effectiveTo ?? '9999-12-31') }))
    .filter((s) => s.from <= s.to)
    .sort((x, y) => (x.from < y.from ? -1 : 1));
  if (!segments.length) { errors.push('No active salary assignment for this month'); return empty(); }

  const coveredDays = segments.reduce((a, s) => a + eachDay(s.from, s.to).length, 0);
  if (coveredDays < eligibleDays) warnings.push(`Salary assignment covers only ${coveredDays} of ${eligibleDays} employed days`);

  // Accumulate structure earnings / deductions per component across segments
  const earnAcc = new Map<string, { line: StructureLine; amount: Decimal; full: Decimal }>();
  const dedAcc = new Map<string, { line: StructureLine; amount: Decimal }>();
  let lopAmount = new Decimal(0);
  let latest: FullMonthBreakup | null = null;

  for (const seg of segments) {
    const fm = computeFullMonth(seg.a.annualCtc, seg.a.lines, stat, input.pfApplicable);
    latest = fm;
    fm.warnings.forEach((w) => warnings.includes(w) || warnings.push(w));
    const segUnits = basisUnits(seg.from, seg.to, cfg.prorationBasis, nonWorking, dim);
    const segLop = lopEntries
      .filter(([d]) => d >= seg.from && d <= seg.to && (cfg.prorationBasis !== 'working' || !nonWorking.has(d)))
      .reduce((a, [, f]) => a.plus(f), new Decimal(0));
    const segLopUnits = cfg.prorationBasis === 'fixed30' ? segLop.times(30).dividedBy(dim) : segLop;
    const paidUnits = max0(segUnits.minus(segLopUnits));

    for (const { line, amount } of fm.earnings) {
      const factor = (line.isProrated ? paidUnits : segUnits).dividedBy(basisTotal);
      const earned = amount.times(factor);
      if (line.isProrated) lopAmount = lopAmount.plus(amount.times(Decimal.min(segLopUnits, segUnits)).dividedBy(basisTotal));
      const prev = earnAcc.get(line.code);
      earnAcc.set(line.code, { line, amount: (prev?.amount ?? new Decimal(0)).plus(earned), full: amount });
    }
    for (const { line, amount } of fm.deductions) {
      const factor = (line.isProrated ? paidUnits : segUnits).dividedBy(basisTotal);
      const prev = dedAcc.get(line.code);
      dedAcc.set(line.code, { line, amount: (prev?.amount ?? new Decimal(0)).plus(amount.times(factor)) });
    }
  }

  const earnings: Line[] = [];
  const deductions: Line[] = [];
  let pfWage = new Decimal(0);
  let taxableThisMonth = new Decimal(0);
  let esiBase = new Decimal(0);
  let recurringTaxableFull = new Decimal(0);
  let annualBasicFull = new Decimal(0);
  let annualHraFull = new Decimal(0);

  for (const { line, amount, full } of earnAcc.values()) {
    const amt = r(amount);
    earnings.push({ code: line.code, name: line.name, amount: amt.toFixed(2), fullAmount: r(full).toFixed(2), isTaxable: line.isTaxable, source: 'structure' });
    if (line.isPfWage) pfWage = pfWage.plus(amt);
    if (line.isTaxable) taxableThisMonth = taxableThisMonth.plus(amt);
    esiBase = esiBase.plus(amt);
  }
  if (latest) {
    for (const { line, amount } of latest.earnings) {
      if (line.isTaxable) recurringTaxableFull = recurringTaxableFull.plus(amount);
      if (line.code === 'BASIC') annualBasicFull = amount.times(12);
      if (line.code === 'HRA') annualHraFull = amount.times(12);
    }
  }

  // One-time earnings (bonus, incentive, overtime, arrears, one-time payment)
  for (const a of input.adjustments.filter((x) => x.kind === 'earning')) {
    const amt = D(a.amount).toDecimalPlaces(2);
    earnings.push({ code: a.category.toUpperCase(), name: a.description, amount: amt.toFixed(2), isTaxable: a.isTaxable, source: a.category === 'arrears' ? 'arrears' : 'adjustment', refId: a.id });
    if (a.isTaxable) taxableThisMonth = taxableThisMonth.plus(amt);
    if (a.category === 'overtime') esiBase = esiBase.plus(amt);
  }
  // Approved reimbursements paid through payroll (non-taxable, excluded from statutory wages)
  for (const rb of input.reimbursements) {
    earnings.push({ code: 'REIMB', name: `Reimbursement - ${rb.category}`, amount: D(rb.amount).toFixed(2), isTaxable: false, source: 'reimbursement', refId: rb.id });
  }

  const gross = sum(earnings.map((e) => e.amount));
  const statutoryGross = sum(earnings.filter((e) => e.source !== 'reimbursement').map((e) => e.amount));

  // Structure deductions (e.g. LWF or custom recurring deductions)
  for (const { line, amount } of dedAcc.values()) {
    const amt = r(amount);
    if (amt.gt(0)) deductions.push({ code: line.code, name: line.name, amount: amt.toFixed(2), source: 'structure' });
  }

  // Provident Fund
  let employeePf = new Decimal(0), employerPf = new Decimal(0), employerEps = new Decimal(0);
  if (stat.pf.enabled && input.pfApplicable && pfWage.gt(0)) {
    employeePf = pfContribution(pfWage, stat, stat.pf.employeeRate);
    employerPf = pfContribution(pfWage, stat, stat.pf.employerRate);
    employerEps = rupee(Decimal.min(pfWage, stat.pf.wageCeiling).times(stat.pf.epsRate).dividedBy(100));
    if (employerEps.gt(employerPf)) employerEps = employerPf;
    deductions.push({ code: 'PF', name: 'Provident Fund (Employee)', amount: employeePf.toFixed(2), source: 'statutory' });
  }

  // ESI: eligibility based on full-month gross rate
  let employerEsi = new Decimal(0);
  if (stat.esi.enabled && input.esiApplicable && latest) {
    const fullGross = sum(latest.earnings.map((e) => e.amount));
    if (fullGross.lte(stat.esi.wageLimit) && esiBase.gt(0)) {
      const emp = esiBase.times(stat.esi.employeeRate).dividedBy(100).toDecimalPlaces(0, Decimal.ROUND_UP);
      employerEsi = esiBase.times(stat.esi.employerRate).dividedBy(100).toDecimalPlaces(0, Decimal.ROUND_UP);
      deductions.push({ code: 'ESI', name: 'ESI (Employee)', amount: emp.toFixed(2), source: 'statutory' });
    }
  }

  // Professional Tax
  let pt = new Decimal(0);
  if (stat.pt.enabled && input.ptApplicable) {
    pt = professionalTax(statutoryGross, stat, month);
    if (pt.gt(0)) deductions.push({ code: 'PT', name: 'Professional Tax', amount: pt.toFixed(2), source: 'statutory' });
  }

  // TDS (estimate)
  let tds = new Decimal(0);
  let taxResult: EmployeePayrollResult['tax'] = null;
  if (stat.tds.enabled && input.tax) {
    const t = input.tax;
    const remainingAfter = Math.max(0, t.remainingMonthsIncludingCurrent - 1);
    // Months earlier in the FY without PayOre payroll are assumed paid at the current rate,
    // unless the employee declared that income separately (previous employer / before PayOre).
    const prior = D(t.declaration.previousEmployerIncome).gt(0) ? 0 : Math.max(0, t.unrecordedPriorMonths ?? 0);
    const projected = D(t.ytdTaxableSalary).plus(taxableThisMonth).plus(recurringTaxableFull.times(remainingAfter + prior));
    const annualPf = D(t.ytdEmployeePf).plus(employeePf).plus(employeePf.times(remainingAfter + prior));
    const annualPt = D(t.ytdProfessionalTax).plus(pt).plus(pt.times(remainingAfter + prior));
    const annual = computeAnnualTax({
      regime: t.regime, annualSalary: projected, annualBasic: annualBasicFull, annualHra: annualHraFull,
      annualEmployeePf: annualPf, annualProfessionalTax: annualPt, declaration: t.declaration,
    }, taxCfg);
    tds = monthlyTds(D(annual.annualTax), D(t.ytdTds).plus(D(t.declaration.previousEmployerTds)), t.remainingMonthsIncludingCurrent);
    taxResult = { ...annual, monthlyTds: tds.toFixed(2), projectedAnnualSalary: projected.toFixed(2) };
    if (tds.gt(0)) deductions.push({ code: 'TDS', name: 'Income Tax (TDS)', amount: tds.toFixed(2), source: 'statutory' });
  }

  // Other one-time deductions
  for (const a of input.adjustments.filter((x) => x.kind === 'deduction')) {
    deductions.push({ code: 'OTHER_DED', name: a.description, amount: D(a.amount).toFixed(2), source: 'adjustment', refId: a.id });
  }

  // Salary advance recovery, never recovering more than what is left of net pay
  const preAdvanceNet = gross.minus(sum(deductions.map((d) => d.amount)));
  let available = max0(preAdvanceNet);
  for (const adv of input.advances) {
    const want = Decimal.min(D(adv.monthlyRecovery), D(adv.remaining));
    const take = Decimal.min(want, available);
    if (take.gt(0)) {
      deductions.push({ code: 'ADVANCE', name: 'Salary Advance Recovery', amount: take.toFixed(2), source: 'advance', refId: adv.id });
      available = available.minus(take);
    }
    if (take.lt(want)) warnings.push('Advance recovery reduced because net pay was insufficient');
  }

  const totalDeductions = sum(deductions.map((d) => d.amount));
  const net = gross.minus(totalDeductions);
  if (net.isNegative()) errors.push('Net pay is negative. Review deductions before approving.');
  if (lopTotal > 0) warnings.push(`${lopTotal} day(s) loss of pay applied`);

  return {
    calendarDays: dim,
    workingDays,
    eligibleDays,
    lopDays: lopTotal,
    paidDays: Math.max(0, eligibleDays - lopTotal),
    annualCtc: D(segments[segments.length - 1].a.annualCtc).toFixed(2),
    earnings,
    deductions,
    grossEarnings: gross.toFixed(2),
    totalDeductions: totalDeductions.toFixed(2),
    netPay: net.toFixed(2),
    employerPf: employerPf.toFixed(2),
    employerEps: employerEps.toFixed(2),
    employerEsi: employerEsi.toFixed(2),
    tds: tds.toFixed(2),
    lopAmount: r(lopAmount).toFixed(2),
    taxableThisMonth: taxableThisMonth.toFixed(2),
    tax: taxResult,
    warnings,
    errors,
  };
}

/** Non-working days for a month from a weekly-off list (0=Sunday) and holiday dates. */
export function nonWorkingDatesFor(periodMonth: string, weeklyOffs: number[], holidays: string[]): string[] {
  const hs = new Set(holidays);
  return eachDay(periodMonth, monthEnd(periodMonth)).filter((d) => weeklyOffs.includes(dayOfWeek(d)) || hs.has(d));
}
