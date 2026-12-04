import { Decimal } from 'decimal.js';

Decimal.set({ precision: 30, rounding: Decimal.ROUND_HALF_UP });
export { Decimal };
export type Num = Decimal.Value;

export const D = (v: Num | null | undefined) => new Decimal(v === null || v === undefined || v === '' ? 0 : v);
export const sum = (vals: Num[]) => vals.reduce<Decimal>((a, b) => a.plus(D(b)), new Decimal(0));
/** Round to 2 decimal places, return string suitable for DECIMAL columns. */
export const money = (v: Num) => D(v).toDecimalPlaces(2).toFixed(2);
/** Round to nearest rupee. */
export const rupee = (v: Num) => D(v).toDecimalPlaces(0);
export const max0 = (v: Decimal) => (v.isNegative() ? new Decimal(0) : v);
