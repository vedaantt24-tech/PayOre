import { z } from 'zod';

export const zDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a valid date');
export const zOptDate = z.union([zDate, z.literal(''), z.null()]).optional().transform((v) => (v ? v : null));
export const zMonth = z.string().regex(/^\d{4}-\d{2}(-01)?$/, 'Use a valid month').transform((v) => `${v.slice(0, 7)}-01`);
export const zMoney = z.union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .refine((v) => /^\d{1,12}(\.\d{1,2})?$/.test(v), 'Enter a valid amount (up to 2 decimals)');
export const zOptStr = (max = 255) => z.string().trim().max(max).optional().nullable().transform((v) => (v ? v : null));
export const zId = z.coerce.number().int().positive();
export const zBool = z.union([z.boolean(), z.literal('true'), z.literal('false'), z.literal(1), z.literal(0)]).transform((v) => v === true || v === 'true' || v === 1);

export const idParam = (v: unknown) => zId.parse(v);

export function paging(q: any, defaultSize = 20) {
  const page = Math.max(1, Number(q.page) || 1);
  const pageSize = Math.min(200, Math.max(1, Number(q.pageSize) || defaultSize));
  return { page, pageSize, offset: (page - 1) * pageSize };
}
