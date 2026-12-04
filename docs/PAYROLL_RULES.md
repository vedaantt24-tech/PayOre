# PayOre payroll calculation rules & assumptions

All rules are implemented in `backend/src/services/payroll/engine.ts` and `tax.ts` (pure functions, unit-tested in `backend/tests/engine.test.ts`). Every rate and limit below is a **default** that can be changed in **Settings → Payroll & statutory** and **Settings → Income tax rules**. Defaults reflect commonly published values at the time of writing and **must be verified against official notifications** before real use.

## 1. Monthly salary from CTC
- Monthly CTC = annual CTC ÷ 12.
- Components are calculated in this order: fixed and %-of-CTC → %-of-Basic → the single **balancing** component.
- Balancing component (e.g. Special Allowance) = monthly CTC − all other earnings − employer PF (when *Employer PF is part of CTC* is on). If negative it is set to 0 with a warning.
- Employer ESI is treated as outside CTC.

## 2. Days, partial months and loss of pay (LOP)
- Employed window = later of month start / joining date → earlier of month end / exit date.
- Per-day basis (setting *prorationBasis*): calendar days (default), working days, or fixed 30.
- LOP days come from attendance marked **absent** (1 day) or **half day** (0.5) and **approved unpaid leave**; weekly offs and holidays never count. Approved *paid* leave cancels an absent mark for that day.
- *Attendance impact = strict* additionally treats past working days with no attendance and no approved leave as absent.
- Prorated components = full monthly amount × paid units ÷ basis days. Components marked *not prorated* are only apportioned for partial employment, not for LOP.
- Salary revisions within a month are split by their effective dates (each segment uses its own CTC).
- Each component is rounded to the nearest rupee when *Round to rupee* is on (default).

## 3. One-time items
Bonus, incentive, overtime, arrears and one-time payments are added as earnings (taxable unless marked otherwise); "Deduction" items are subtracted. Approved reimbursements set to *pay with payroll* are added as **non-taxable** earnings and excluded from PF/ESI/PT wages. Active salary advances are recovered at their monthly amount, never more than the remaining balance or available net pay.

## 4. Provident Fund (default)
- PF wage = earned amount of components marked *PF wage* (Basic by default).
- Employee 12 %, employer 12 % of PF wage, restricted to the ₹15,000 wage ceiling (both configurable). EPS 8.33 % of capped wage is shown as part of the employer share.

## 5. ESI (default)
- Applies when the full-month gross rate ≤ ₹21,000 and the employee is marked ESI-applicable.
- Employee 0.75 %, employer 3.25 % of earned gross (excluding reimbursements and one-time bonuses), rounded up to the next rupee.
- Simplification: contribution-period continuation rules are not modelled.

## 6. Professional Tax (default example: Karnataka-style)
- Slab on earned gross: below ₹25,000 → ₹0; ₹25,000 and above → ₹200 (₹300 in February).
- PT is state-specific — replace the slabs with your state's notified slabs (an optional February amount is supported).

## 7. Income tax / TDS (estimate)
Defaults: FY 2025-26 rules as announced (label shown in settings).
- **Projection:** taxable salary already paid in finalized PayOre payroll this FY + this month's taxable earnings + recurring taxable salary × remaining months. If PayOre started mid-year, earlier employed months with no PayOre payroll are estimated at the current rate unless the employee declares "salary before PayOre / previous employer".
- **New regime:** standard deduction ₹75,000; slabs 0–4 L 0 %, 4–8 L 5 %, 8–12 L 10 %, 12–16 L 15 %, 16–20 L 20 %, 20–24 L 25 %, > 24 L 30 %; Section 87A rebate up to ₹60,000 when taxable income ≤ ₹12 L, with marginal relief just above the limit.
- **Old regime:** standard deduction ₹50,000; HRA exemption (least of HRA received, rent − 10 % of Basic, 50 %/40 % of Basic); professional tax; 80C (incl. employee PF, cap ₹1.5 L), 80D (cap configurable), 80CCD(1B) (₹50,000), home-loan interest (₹2 L), other deductions; slabs 0–2.5 L 0 %, 2.5–5 L 5 %, 5–10 L 20 %, > 10 L 30 %; 87A rebate up to ₹12,500 when taxable ≤ ₹5 L.
- Surcharge (> ₹50 L 10 %, > ₹1 Cr 15 %, > ₹2 Cr 25 %, > ₹5 Cr 37 %; capped at 25 % in the new regime) is applied **without marginal relief**.
- Health & education cess 4 %.
- **Monthly TDS** = (projected annual tax − TDS already deducted this FY − previous-employer TDS) ÷ remaining months including the current one, rounded to the rupee, never negative.
- Not modelled: perquisites, LTA, gratuity/leave encashment exemptions, Form 12BB proof workflows, lower-deduction certificates, 20 % TDS for missing PAN (a warning is shown instead).

## 8. Validation, approval and locking
- Records with errors (no employment in month, negative net pay) block submission. Employees without a salary are skipped and listed on the run.
- Only one non-reversed payroll per month (database unique key) and one active payroll record per employee per month (database unique key) — duplicate payment is impossible.
- Finalization: marks one-time items applied, links reimbursements, recovers advances, stores tax calculations, creates PF/ESI/PT/TDS compliance estimates with due dates, generates payslips. Attendance and leave for that month become locked.
- Reversal (finalized runs only, reason required, blocked once salaries or challans are marked paid) voids the records and payslips (kept for audit) and undoes everything finalization applied.
- Back-dated salary revisions: on approval, the difference between the new structure earnings and what was paid in each finalized month becomes an **arrears** item in the next payroll.

## 9. Payments
PayOre never moves money. *Finalized* means calculated and locked, not paid. Use the bank CSV for your bank's bulk upload, then record payment status and UTR references manually or by uploading the bank's response CSV (reconciliation). Reimbursements paid through payroll are marked *paid* when the salary payment is recorded.
