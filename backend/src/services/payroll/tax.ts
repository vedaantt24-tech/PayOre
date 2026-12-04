import { D, Decimal, max0, rupee } from '../../utils/money.js';
import type { Slab, TaxConfig } from './config.js';

export interface TaxDeclarationInput {
  section80C: string | number;
  section80D: string | number;
  section80CCD1B: string | number;
  homeLoanInterest: string | number;
  rentPaidAnnual: string | number;
  metroCity: boolean;
  otherDeductions: string | number;
  otherIncome: string | number;
  previousEmployerIncome: string | number;
  previousEmployerTds: string | number;
}

export const EMPTY_DECLARATION: TaxDeclarationInput = {
  section80C: 0, section80D: 0, section80CCD1B: 0, homeLoanInterest: 0, rentPaidAnnual: 0, metroCity: false,
  otherDeductions: 0, otherIncome: 0, previousEmployerIncome: 0, previousEmployerTds: 0,
};

export interface AnnualTaxInput {
  regime: 'new' | 'old';
  annualSalary: Decimal;          // projected taxable salary for the FY (this employer)
  annualBasic: Decimal;           // for HRA exemption
  annualHra: Decimal;
  annualEmployeePf: Decimal;      // counts towards 80C in old regime
  annualProfessionalTax: Decimal; // deductible in old regime
  declaration: TaxDeclarationInput;
}

export interface AnnualTaxResult {
  regime: 'new' | 'old';
  grossIncome: string;
  exemptions: string;
  deductions: string;
  taxableIncome: string;
  taxOnIncome: string;
  rebate: string;
  surcharge: string;
  cess: string;
  annualTax: string;
  breakdown: Record<string, string>;
}

export function slabTax(income: Decimal, slabs: Slab[]): Decimal {
  let tax = new Decimal(0);
  let lower = new Decimal(0);
  for (const s of slabs) {
    const upper = s.upto === null ? null : D(s.upto);
    if (income.lte(lower)) break;
    const taxablePart = upper === null ? income.minus(lower) : Decimal.min(income, upper).minus(lower);
    tax = tax.plus(taxablePart.times(s.rate).dividedBy(100));
    if (upper === null) break;
    lower = upper;
  }
  return tax;
}

/** Annual income tax estimate. Surcharge is applied without marginal relief (documented limitation). */
export function computeAnnualTax(input: AnnualTaxInput, cfg: TaxConfig): AnnualTaxResult {
  const dcl = input.declaration;
  const gross = input.annualSalary.plus(D(dcl.previousEmployerIncome)).plus(D(dcl.otherIncome));
  const breakdown: Record<string, string> = {};
  let exemptions = new Decimal(0);
  let deductions = new Decimal(0);

  if (input.regime === 'new') {
    deductions = deductions.plus(cfg.standardDeductionNew);
    breakdown.standardDeduction = String(cfg.standardDeductionNew);
  } else {
    // HRA exemption = least of (HRA received, rent - 10% of basic, 50%/40% of basic)
    const rent = D(dcl.rentPaidAnnual);
    if (rent.gt(0) && input.annualHra.gt(0)) {
      const hraEx = max0(Decimal.min(
        input.annualHra,
        rent.minus(input.annualBasic.times(0.1)),
        input.annualBasic.times(dcl.metroCity ? 0.5 : 0.4),
      ));
      exemptions = exemptions.plus(hraEx);
      breakdown.hraExemption = hraEx.toFixed(2);
    }
    deductions = deductions.plus(cfg.standardDeductionOld);
    breakdown.standardDeduction = String(cfg.standardDeductionOld);
    deductions = deductions.plus(input.annualProfessionalTax);
    breakdown.professionalTax = input.annualProfessionalTax.toFixed(2);
    const c80 = Decimal.min(D(dcl.section80C).plus(input.annualEmployeePf), cfg.limit80C);
    const d80 = Decimal.min(D(dcl.section80D), cfg.limit80D);
    const ccd = Decimal.min(D(dcl.section80CCD1B), cfg.limit80CCD1B);
    const hl = Decimal.min(D(dcl.homeLoanInterest), cfg.limitHomeLoan);
    const other = D(dcl.otherDeductions);
    deductions = deductions.plus(c80).plus(d80).plus(ccd).plus(hl).plus(other);
    Object.assign(breakdown, { section80C: c80.toFixed(2), section80D: d80.toFixed(2), section80CCD1B: ccd.toFixed(2), homeLoanInterest: hl.toFixed(2), otherDeductions: other.toFixed(2) });
  }

  const taxable = max0(gross.minus(exemptions).minus(deductions)).toDecimalPlaces(0, Decimal.ROUND_DOWN);
  const slabs = input.regime === 'new' ? cfg.newSlabs : cfg.oldSlabs;
  const rebateCfg = input.regime === 'new' ? cfg.rebateNew : cfg.rebateOld;
  const taxOnIncome = slabTax(taxable, slabs);
  let rebate = new Decimal(0);
  if (taxable.lte(rebateCfg.incomeLimit)) {
    rebate = Decimal.min(taxOnIncome, rebateCfg.maxRebate);
  } else if (input.regime === 'new') {
    // marginal relief: tax payable cannot exceed income above the rebate limit
    const excess = taxable.minus(rebateCfg.incomeLimit);
    if (taxOnIncome.gt(excess)) rebate = taxOnIncome.minus(excess);
  }
  const afterRebate = max0(taxOnIncome.minus(rebate));
  let surchargeRate = 0;
  for (const s of cfg.surcharge) if (taxable.gt(s.above)) surchargeRate = s.rate;
  if (input.regime === 'new') surchargeRate = Math.min(surchargeRate, cfg.newRegimeSurchargeCap);
  const surcharge = afterRebate.times(surchargeRate).dividedBy(100);
  const cess = afterRebate.plus(surcharge).times(cfg.cessRate).dividedBy(100);
  const annualTax = rupee(afterRebate.plus(surcharge).plus(cess));

  return {
    regime: input.regime,
    grossIncome: gross.toFixed(2),
    exemptions: exemptions.toFixed(2),
    deductions: deductions.toFixed(2),
    taxableIncome: taxable.toFixed(2),
    taxOnIncome: taxOnIncome.toFixed(2),
    rebate: rebate.toFixed(2),
    surcharge: surcharge.toFixed(2),
    cess: cess.toFixed(2),
    annualTax: annualTax.toFixed(2),
    breakdown,
  };
}

/** Spread the remaining annual liability over the remaining months of the financial year. */
export function monthlyTds(annualTax: Decimal, tdsAlreadyDeducted: Decimal, remainingMonthsIncludingCurrent: number): Decimal {
  if (remainingMonthsIncludingCurrent <= 0) return new Decimal(0);
  return rupee(max0(annualTax.minus(tdsAlreadyDeducted)).dividedBy(remainingMonthsIncludingCurrent));
}
