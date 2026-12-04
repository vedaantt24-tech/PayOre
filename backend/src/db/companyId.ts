/**
 * Fills company_id on inserts into employee-linked tables (formerly done by BEFORE INSERT triggers).
 * Done in the application so PayOre also runs on MySQL-compatible databases without trigger support (e.g. TiDB Cloud).
 * The company always comes from the referenced employee/contractor row, never from user input.
 */
const SOURCE: Record<string, { table: string; column: string }> = {
  attendance_records: { table: 'employees', column: 'employee_id' },
  attendance_adjustments: { table: 'employees', column: 'employee_id' },
  leave_balances: { table: 'employees', column: 'employee_id' },
  leave_requests: { table: 'employees', column: 'employee_id' },
  employee_documents: { table: 'employees', column: 'employee_id' },
  employee_bank_accounts: { table: 'employees', column: 'employee_id' },
  employee_salary_assignments: { table: 'employees', column: 'employee_id' },
  salary_advances: { table: 'employees', column: 'employee_id' },
  payroll_adjustments: { table: 'employees', column: 'employee_id' },
  payroll_records: { table: 'employees', column: 'employee_id' },
  payslips: { table: 'employees', column: 'employee_id' },
  reimbursements: { table: 'employees', column: 'employee_id' },
  tax_declarations: { table: 'employees', column: 'employee_id' },
  tax_calculations: { table: 'employees', column: 'employee_id' },
  generated_letters: { table: 'employees', column: 'employee_id' },
  contractor_payments: { table: 'contractors', column: 'contractor_id' },
};
export const COMPANY_FILLED_TABLES = Object.keys(SOURCE);

const INSERT_RE = /^\s*INSERT\s+(?:IGNORE\s+)?INTO\s+`?(\w+)`?\s*\(([^)]*)\)\s*VALUES\s*\(/i;

/** Splits the first VALUES tuple at top-level commas. Returns the items and the index of the closing parenthesis. */
function splitTuple(sql: string, start: number): { items: string[]; end: number } {
  const items: string[] = [];
  let depth = 0, cur = '', quote: string | null = null;
  for (let i = start; i < sql.length; i++) {
    const ch = sql[i];
    if (quote) {
      cur += ch;
      if (ch === '\\') { cur += sql[++i] ?? ''; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') { quote = ch; cur += ch; continue; }
    if (ch === '(') depth++;
    if (ch === ')') {
      if (depth === 0) { items.push(cur); return { items, end: i }; }
      depth--;
    }
    if (ch === ',' && depth === 0) { items.push(cur); cur = ''; continue; }
    cur += ch;
  }
  throw new Error('companyId: could not parse INSERT values');
}

const countPlaceholders = (s: string) => s.replace(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"/g, '').split('?').length - 1;

export function withCompanyId(sql: string, params: unknown[]): [string, unknown[]] {
  const m = INSERT_RE.exec(sql);
  if (!m) return [sql, params];
  const src = SOURCE[m[1].toLowerCase()];
  if (!src) return [sql, params];
  const cols = m[2].split(',').map((c) => c.trim().replace(/`/g, '').toLowerCase());
  if (cols.includes('company_id')) return [sql, params];
  const refIdx = cols.indexOf(src.column);
  if (refIdx < 0) throw new Error(`companyId: INSERT into ${m[1]} must include ${src.column}`);
  const valuesStart = m.index + m[0].length;
  const { items, end } = splitTuple(sql, valuesStart);
  if (items.length !== cols.length) throw new Error(`companyId: column/value count mismatch for ${m[1]}`);
  if (/^\s*,/.test(sql.slice(end + 1))) throw new Error(`companyId: multi-row INSERT into ${m[1]} is not supported`);
  const ref = items[refIdx].trim();
  const lookup = `(SELECT company_id FROM ${src.table} WHERE id = ${ref === '?' ? '?' : ref})`;
  const placeholdersInTuple = items.reduce((n, it) => n + countPlaceholders(it), 0);
  const newParams = [...params];
  if (ref === '?') {
    const before = items.slice(0, refIdx).reduce((n, it) => n + countPlaceholders(it), 0);
    newParams.splice(placeholdersInTuple, 0, params[before]);
  }
  const colsEnd = sql.indexOf(')', m.index + m[0].indexOf('('));
  const newSql = sql.slice(0, colsEnd) + ', company_id' + sql.slice(colsEnd, end) + ', ' + lookup + sql.slice(end);
  return [newSql, newParams];
}
