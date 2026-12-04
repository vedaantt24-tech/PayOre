import { describe, expect, it } from 'vitest';
process.env.DATA_ENCRYPTION_KEY ??= 'a'.repeat(64);
import { calculateEmployeePayroll, computeFullMonth, nonWorkingDatesFor, type EmployeePayrollInput, type StructureLine } from '../src/services/payroll/engine.js';
import { DEFAULT_PAYROLL, DEFAULT_STATUTORY, DEFAULT_TAX } from '../src/services/payroll/config.js';
import { computeAnnualTax, EMPTY_DECLARATION } from '../src/services/payroll/tax.js';
import { amountInWords } from '../src/utils/numberToWords.js';
import { D } from '../src/utils/money.js';

const STD: StructureLine[] = [
  { code: 'BASIC', name: 'Basic Salary', type: 'earning', calcType: 'percent_of_ctc', value: 50, isTaxable: true, isProrated: true, isPfWage: true, sortOrder: 10 },
  { code: 'HRA', name: 'House Rent Allowance', type: 'earning', calcType: 'percent_of_basic', value: 40, isTaxable: true, isProrated: true, isPfWage: false, sortOrder: 20 },
  { code: 'CONV', name: 'Conveyance', type: 'earning', calcType: 'fixed', value: 1600, isTaxable: true, isProrated: true, isPfWage: false, sortOrder: 30 },
  { code: 'SPECIAL', name: 'Special Allowance', type: 'earning', calcType: 'balancing', value: 0, isTaxable: true, isProrated: true, isPfWage: false, sortOrder: 90 },
];

function base(over: Partial<EmployeePayrollInput> = {}): EmployeePayrollInput {
  return {
    periodMonth: '2026-06-01', dateOfJoining: '2024-01-01', exitDate: null,
    assignments: [{ annualCtc: 600000, effectiveFrom: '2024-01-01', effectiveTo: null, lines: STD }],
    lopDays: {}, nonWorkingDates: nonWorkingDatesFor('2026-06-01', [0, 6], []),
    adjustments: [], reimbursements: [], advances: [],
    pfApplicable: true, esiApplicable: true, ptApplicable: true,
    tax: { regime: 'new', declaration: EMPTY_DECLARATION, ytdTaxableSalary: 0, ytdTds: 0, ytdEmployeePf: 0, ytdProfessionalTax: 0, remainingMonthsIncludingCurrent: 12 },
    ...over,
  };
}
const run = (i: EmployeePayrollInput) => calculateEmployeePayroll(i, DEFAULT_PAYROLL, DEFAULT_STATUTORY, DEFAULT_TAX);
const earn = (r: ReturnType<typeof run>, code: string) => r.earnings.find((e) => e.code === code)?.amount;
const ded = (r: ReturnType<typeof run>, code: string) => r.deductions.find((e) => e.code === code)?.amount;

describe('salary structure', () => {
  it('builds a full-month breakup with balancing special allowance and employer PF inside CTC', () => {
    const fm = computeFullMonth(600000, STD, DEFAULT_STATUTORY, true);
    const m = Object.fromEntries(fm.earnings.map((e) => [e.line.code, e.amount.toFixed(2)]));
    expect(m).toEqual({ BASIC: '25000.00', HRA: '10000.00', CONV: '1600.00', SPECIAL: '11600.00' });
    expect(fm.employerPf.toFixed(2)).toBe('1800.00');
  });
  it('warns when components exceed CTC', () => {
    const fm = computeFullMonth(12000, STD, DEFAULT_STATUTORY, true);
    expect(fm.warnings.join()).toMatch(/exceed/);
  });
});

describe('monthly payroll', () => {
  it('full month salary', () => {
    const r = run(base());
    expect(r.grossEarnings).toBe('48200.00');
    expect(ded(r, 'PF')).toBe('1800.00');
    expect(ded(r, 'PT')).toBe('200.00');
    expect(ded(r, 'ESI')).toBeUndefined();
    expect(ded(r, 'TDS')).toBeUndefined(); // income under rebate limit
    expect(r.netPay).toBe('46200.00');
    expect(r.paidDays).toBe(30);
    expect(r.workingDays).toBe(22);
    expect(r.employerPf).toBe('1800.00');
  });

  it('loss of pay reduces prorated earnings', () => {
    const r = run(base({ lopDays: { '2026-06-10': 1, '2026-06-11': 1 } }));
    expect(r.lopDays).toBe(2);
    expect(r.paidDays).toBe(28);
    expect(earn(r, 'BASIC')).toBe('23333.00');
    expect(earn(r, 'HRA')).toBe('9333.00');
    expect(earn(r, 'CONV')).toBe('1493.00');
    expect(earn(r, 'SPECIAL')).toBe('10827.00');
    expect(r.grossEarnings).toBe('44986.00');
    expect(r.lopAmount).toBe('3213.00');
  });

  it('half-day LOP counts as 0.5', () => {
    const r = run(base({ lopDays: { '2026-06-10': 0.5 } }));
    expect(r.paidDays).toBe(29.5);
    expect(earn(r, 'BASIC')).toBe('24583.00');
  });

  it('new joiner mid-month is paid only from joining date', () => {
    const r = run(base({ dateOfJoining: '2026-06-16', assignments: [{ annualCtc: 600000, effectiveFrom: '2026-06-16', effectiveTo: null, lines: STD }] }));
    expect(r.eligibleDays).toBe(15);
    expect(earn(r, 'BASIC')).toBe('12500.00');
    expect(r.grossEarnings).toBe('24100.00');
    expect(ded(r, 'PF')).toBe('1500.00');
  });

  it('employee leaving mid-month is paid till exit date', () => {
    const r = run(base({ exitDate: '2026-06-10' }));
    expect(r.eligibleDays).toBe(10);
    expect(earn(r, 'BASIC')).toBe('8333.00');
  });

  it('LOP outside the employment window is ignored', () => {
    const r = run(base({ exitDate: '2026-06-10', lopDays: { '2026-06-20': 1 } }));
    expect(r.lopDays).toBe(0);
  });

  it('salary revision in the middle of the month splits by effective date', () => {
    const r = run(base({ assignments: [
      { annualCtc: 600000, effectiveFrom: '2024-01-01', effectiveTo: '2026-06-15', lines: STD },
      { annualCtc: 720000, effectiveFrom: '2026-06-16', effectiveTo: null, lines: STD },
    ] }));
    expect(earn(r, 'BASIC')).toBe('27500.00');
    expect(earn(r, 'HRA')).toBe('11000.00');
    expect(earn(r, 'SPECIAL')).toBe('13100.00');
    expect(r.grossEarnings).toBe('53200.00');
    expect(r.annualCtc).toBe('720000.00');
  });

  it('applies ESI for employees within the wage limit', () => {
    const r = run(base({ assignments: [{ annualCtc: 240000, effectiveFrom: '2024-01-01', effectiveTo: null, lines: STD }] }));
    expect(r.grossEarnings).toBe('18800.00');
    expect(ded(r, 'ESI')).toBe('141.00');
    expect(r.employerEsi).toBe('611.00');
    expect(ded(r, 'PT')).toBeUndefined();
  });

  it('uses February professional tax amount', () => {
    const r = run(base({ periodMonth: '2027-02-01', nonWorkingDates: [] }));
    expect(ded(r, 'PT')).toBe('300.00');
  });

  it('includes bonus, arrears, reimbursements, other deductions and advance recovery', () => {
    const r = run(base({
      adjustments: [
        { kind: 'earning', category: 'bonus', description: 'Performance Bonus', amount: 10000, isTaxable: true },
        { kind: 'earning', category: 'arrears', description: 'Salary Arrears', amount: '2500.50', isTaxable: true },
        { kind: 'deduction', category: 'other_deduction', description: 'Canteen', amount: 500, isTaxable: false },
      ],
      reimbursements: [{ category: 'Travel', amount: '1200.00' }],
      advances: [{ remaining: 3000, monthlyRecovery: 5000 }],
    }));
    expect(r.grossEarnings).toBe('61900.50');
    expect(ded(r, 'ADVANCE')).toBe('3000.00');
    expect(ded(r, 'OTHER_DED')).toBe('500.00');
    expect(r.earnings.find((e) => e.code === 'ARREARS')?.source).toBe('arrears');
    expect(r.taxableThisMonth).toBe('60700.50');
  });

  it('errors when there is no salary assignment', () => {
    const r = run(base({ assignments: [] }));
    expect(r.errors[0]).toMatch(/salary assignment/);
  });

  it('errors when not employed in the month', () => {
    const r = run(base({ dateOfJoining: '2026-07-01' }));
    expect(r.errors[0]).toMatch(/not employed/);
  });

  it('computes monthly TDS for a high earner', () => {
    const r = run(base({ assignments: [{ annualCtc: 2400000, effectiveFrom: '2024-01-01', effectiveTo: null, lines: STD }] }));
    expect(D(ded(r, 'TDS')!).gt(0)).toBe(true);
    expect(r.tax?.regime).toBe('new');
  });
});

describe('mid-year adoption', () => {
  it('projects earlier unrecorded FY months at the current rate for TDS', () => {
    const big = { annualCtc: 2400000, effectiveFrom: '2024-01-01', effectiveTo: null, lines: STD };
    const withoutPrior = run(base({ periodMonth: '2026-11-01', assignments: [big], tax: { ...base().tax!, remainingMonthsIncludingCurrent: 5 } }));
    const withPrior = run(base({ periodMonth: '2026-11-01', assignments: [big], tax: { ...base().tax!, remainingMonthsIncludingCurrent: 5, unrecordedPriorMonths: 7 } }));
    expect(D(withPrior.tds).gt(withoutPrior.tds)).toBe(true);
    expect(withPrior.tax!.projectedAnnualSalary).toBe(D(withPrior.grossEarnings).times(12).toFixed(2));
  });
});

describe('income tax', () => {
  const t = (regime: 'new' | 'old', salary: number, decl = EMPTY_DECLARATION) => computeAnnualTax({
    regime, annualSalary: D(salary), annualBasic: D(salary / 2), annualHra: D(0), annualEmployeePf: D(0), annualProfessionalTax: D(0), declaration: decl,
  }, DEFAULT_TAX);

  it('new regime slab tax with cess', () => {
    expect(t('new', 2400000).annualTax).toBe('292500.00');
  });
  it('new regime rebate makes tax zero up to the limit', () => {
    expect(t('new', 1275000).annualTax).toBe('0.00');
  });
  it('new regime marginal relief just above the rebate limit', () => {
    expect(t('new', 1325000).annualTax).toBe('52000.00');
  });
  it('old regime with 80C deduction', () => {
    expect(t('old', 1000000, { ...EMPTY_DECLARATION, section80C: 150000 }).annualTax).toBe('75400.00');
  });
});

describe('amount in words', () => {
  it('uses the Indian numbering system', () => {
    expect(amountInWords('125050.50')).toBe('Indian Rupees One Lakh Twenty Five Thousand Fifty and Fifty Paise Only');
    expect(amountInWords(23456789)).toBe('Indian Rupees Two Crore Thirty Four Lakh Fifty Six Thousand Seven Hundred Eighty Nine Only');
  });
});
