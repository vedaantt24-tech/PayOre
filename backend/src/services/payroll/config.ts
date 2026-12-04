/**
 * Default statutory and payroll configuration.
 *
 * IMPORTANT: These values are DEFAULT ASSUMPTIONS based on publicly known Indian rules
 * (Income-tax rules as announced for FY 2025-26, EPF/ESI wage limits commonly applied).
 * They are NOT a legal guarantee. Every value is editable in Settings → Payroll & Statutory
 * and must be reviewed against official notifications before production use.
 */

export interface Slab { upto: number | null; rate: number }
export interface PtSlab { min: number; max: number | null; amount: number; februaryAmount?: number | null }

export interface PayrollConfig {
  prorationBasis: 'calendar' | 'working' | 'fixed30';
  roundToRupee: boolean;
  /** How attendance affects pay: 'lop_only' = only explicit absences / unpaid leave reduce pay. */
  attendanceMode: 'lop_only' | 'strict';
  reimbursementMode: 'payroll' | 'separate';
  payrollDay: number;
}

export interface StatutoryConfig {
  pf: { enabled: boolean; employeeRate: number; employerRate: number; epsRate: number; wageCeiling: number; restrictToCeiling: boolean; employerInCtc: boolean; dueDay: number };
  esi: { enabled: boolean; employeeRate: number; employerRate: number; wageLimit: number; dueDay: number };
  pt: { enabled: boolean; state: string; slabs: PtSlab[]; dueDay: number };
  tds: { enabled: boolean; dueDay: number };
}

export interface TaxConfig {
  label: string;
  cessRate: number;
  standardDeductionNew: number;
  standardDeductionOld: number;
  newSlabs: Slab[];
  oldSlabs: Slab[];
  rebateNew: { incomeLimit: number; maxRebate: number };
  rebateOld: { incomeLimit: number; maxRebate: number };
  limit80C: number;
  limit80CCD1B: number;
  limit80D: number;
  limitHomeLoan: number;
  surcharge: { above: number; rate: number }[];
  newRegimeSurchargeCap: number;
}

export const DEFAULT_PAYROLL: PayrollConfig = {
  prorationBasis: 'calendar',
  roundToRupee: true,
  attendanceMode: 'lop_only',
  reimbursementMode: 'payroll',
  payrollDay: 28,
};

export const DEFAULT_STATUTORY: StatutoryConfig = {
  pf: { enabled: true, employeeRate: 12, employerRate: 12, epsRate: 8.33, wageCeiling: 15000, restrictToCeiling: true, employerInCtc: true, dueDay: 15 },
  esi: { enabled: true, employeeRate: 0.75, employerRate: 3.25, wageLimit: 21000, dueDay: 15 },
  // Example slab set (Karnataka-style). Change to your state's notified slabs.
  pt: { enabled: true, state: 'Karnataka', slabs: [{ min: 0, max: 24999.99, amount: 0 }, { min: 25000, max: null, amount: 200, februaryAmount: 300 }], dueDay: 20 },
  tds: { enabled: true, dueDay: 7 },
};

export const DEFAULT_TAX: TaxConfig = {
  label: 'FY 2025-26 default assumptions (verify before use)',
  cessRate: 4,
  standardDeductionNew: 75000,
  standardDeductionOld: 50000,
  newSlabs: [
    { upto: 400000, rate: 0 }, { upto: 800000, rate: 5 }, { upto: 1200000, rate: 10 }, { upto: 1600000, rate: 15 },
    { upto: 2000000, rate: 20 }, { upto: 2400000, rate: 25 }, { upto: null, rate: 30 },
  ],
  oldSlabs: [{ upto: 250000, rate: 0 }, { upto: 500000, rate: 5 }, { upto: 1000000, rate: 20 }, { upto: null, rate: 30 }],
  rebateNew: { incomeLimit: 1200000, maxRebate: 60000 },
  rebateOld: { incomeLimit: 500000, maxRebate: 12500 },
  limit80C: 150000,
  limit80CCD1B: 50000,
  limit80D: 75000,
  limitHomeLoan: 200000,
  surcharge: [{ above: 5000000, rate: 10 }, { above: 10000000, rate: 15 }, { above: 20000000, rate: 25 }, { above: 50000000, rate: 37 }],
  newRegimeSurchargeCap: 25,
};
