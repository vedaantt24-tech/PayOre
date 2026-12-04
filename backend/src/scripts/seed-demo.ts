/**
 * DEMONSTRATION DATA ONLY.
 * Fills an EMPTY PayOre database with fictional sample employees (codes DEMO001…, flagged is_demo = 1)
 * so you can explore the app. Never run this on a database with real company data.
 *
 * Usage: set DEMO_PASSWORD in backend/.env (password for all demo logins), then
 *        npm run db:seed:demo
 */
import bcrypt from 'bcryptjs';
import { execute, pool, query, queryOne, withTransaction } from '../db/pool.js';
import { encrypt } from '../utils/crypto.js';
import { addDays, addMonths, dayOfWeek, eachDay, monthEnd, todayIST } from '../utils/dates.js';
import { provisionCompany } from '../services/provisioning.js';
import { runWithCompany } from '../tenancy.js';

const DEMO_PEOPLE = [
  // code, first, last, dept, desig, ctc, joined, manager(code), gender, dob
  ['DEMO001', 'Aarav', 'Mehta', 'Engineering', 'Engineering Manager', 2400000, '2023-04-03', null, 'male', '1988-07-14'],
  ['DEMO002', 'Diya', 'Sharma', 'Engineering', 'Senior Software Engineer', 1500000, '2024-01-15', 'DEMO001', 'female', '1993-12-08'],
  ['DEMO003', 'Kabir', 'Nair', 'Engineering', 'Software Engineer', 900000, '2025-06-02', 'DEMO001', 'male', '1998-03-21'],
  ['DEMO004', 'Ananya', 'Iyer', 'Engineering', 'Software Engineer', 840000, '2026-11-16', 'DEMO001', 'female', '1999-10-05'],
  ['DEMO005', 'Rohan', 'Gupta', 'Sales', 'Sales Executive', 480000, '2024-08-01', null, 'male', '1996-12-19'],
  ['DEMO006', 'Meera', 'Pillai', 'Sales', 'Sales Executive', 252000, '2025-02-10', 'DEMO005', 'female', '2000-01-30'],
  ['DEMO007', 'Ishaan', 'Reddy', 'Finance', 'Accountant', 720000, '2023-09-11', null, 'male', '1991-05-02'],
  ['DEMO008', 'Sara', 'Khan', 'Human Resources', 'HR Executive', 660000, '2024-03-04', null, 'female', '1994-12-11'],
  ['DEMO009', 'Vikram', 'Singh', 'Operations', 'Operations Associate', 300000, '2025-11-03', 'DEMO008', 'male', '1997-08-23'],
  ['DEMO010', 'Neha', 'Joshi', 'Operations', 'Operations Associate', 330000, '2024-12-02', 'DEMO008', 'female', '1995-12-24'],
] as const;

async function main() {
  const password = process.env.DEMO_PASSWORD;
  if (!password || password.length < 8) throw new Error('Set DEMO_PASSWORD (8+ characters, letters and numbers) in backend/.env first.');
  const real = await queryOne<{ n: number }>('SELECT COUNT(*) AS n FROM employees WHERE is_demo = 0');
  void runWithCompany;
  if (Number(real?.n) > 0 && !process.argv.includes('--force')) throw new Error('This database already contains real employees. Demo data was NOT added.');
  const existing = await queryOne<{ n: number }>('SELECT COUNT(*) AS n FROM employees WHERE is_demo = 1');
  if (Number(existing?.n) > 0) throw new Error('Demo data is already present.');
  const hash = await bcrypt.hash(password, 12);
  const today = todayIST();

  await withTransaction(async (conn) => {
    const prov = await provisionCompany(conn, { companyName: 'Demo Company (sample data)', adminName: 'Demo Super Admin', adminEmail: 'admin@demo.payore.local', password, source: 'owner' });
    const CID = prov.companyId;
    await execute("UPDATE companies SET city = 'Bengaluru', state = 'Karnataka', pincode = '560001', address_line1 = '1 Sample Street' WHERE id = ?", [CID], conn);
    // demo company gets full features so every module can be explored (an owner-side subscription, no payment involved)
    await execute("UPDATE company_subscriptions SET plan_id = (SELECT id FROM subscription_plans WHERE code = 'enterprise'), status = 'trial', expiry_date = ? WHERE company_id = ?", [addDays(today, 60), CID], conn);
    const dept: Record<string, number> = {};
    for (const [name, code] of [['Engineering', 'ENG'], ['Sales', 'SAL'], ['Finance', 'FIN'], ['Human Resources', 'HR'], ['Operations', 'OPS']]) {
      dept[name] = (await execute('INSERT INTO departments (company_id, name, code) VALUES (?, ?, ?)', [CID, name, code], conn)).insertId;
    }
    const desig: Record<string, number> = {};
    for (const [i, name] of ['Engineering Manager', 'Senior Software Engineer', 'Software Engineer', 'Sales Executive', 'Accountant', 'HR Executive', 'Operations Associate'].entries()) {
      desig[name] = (await execute('INSERT INTO designations (company_id, name, level) VALUES (?, ?, ?)', [CID, name, i + 1], conn)).insertId;
    }
    const sched = await queryOne<{ id: number }>('SELECT id FROM work_schedules WHERE is_default = 1 AND company_id = ?', [CID], conn);
    const structure = await queryOne<{ id: number }>('SELECT id FROM salary_structures WHERE company_id = ? ORDER BY id LIMIT 1', [CID], conn);
    const ids: Record<string, number> = {};
    for (const [code, first, last, d, g, ctc, joined, mgr, gender, dob] of DEMO_PEOPLE) {
      const n = Number(code.slice(4));
      const pan = `DEMOP${String(1000 + n)}X`;
      const res = await execute(`INSERT INTO employees (company_id, employee_code, first_name, last_name, email, phone, date_of_birth, gender, department_id, designation_id, manager_id, work_schedule_id,
          employment_type, status, date_of_joining, pan_enc, pan_last4, uan, city, state, current_address, is_demo, esi_applicable)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'full_time',?,?,?,?,?,?,?,?,1,1)`,
        [CID, code, first, last, `${first.toLowerCase()}.${last.toLowerCase()}@demo.payore.local`, `90000000${String(n).padStart(2, '0')}`, dob, gender, dept[d], desig[g],
          mgr ? ids[mgr] : null, sched?.id ?? null, joined > addDays(today, -30) ? 'onboarding' : 'active', joined, encrypt(pan), pan.slice(-4), `1000000000${String(n).padStart(2, '0')}`,
          'Bengaluru', 'Karnataka', 'Sample address (demo)'], conn);
      ids[code] = res.insertId;
      await execute('INSERT INTO employee_bank_accounts (employee_id, account_holder, bank_name, account_number_enc, account_last4, ifsc) VALUES (?,?,?,?,?,?)',
        [res.insertId, `${first} ${last}`, 'Demo Bank', encrypt(`00000000${String(n).padStart(4, '0')}`), String(n).padStart(4, '0'), 'DEMO0000001'], conn);
      await execute("INSERT INTO employee_salary_assignments (employee_id, structure_id, annual_ctc, effective_from, revision_reason, status) VALUES (?,?,?,?, 'Initial salary (demo)', 'active')",
        [res.insertId, structure!.id, ctc, joined], conn);
    }

    // Demo logins (all share DEMO_PASSWORD)
    const logins: [string, string, string[], string | null][] = [
      ['sara.khan@demo.payore.local', 'Sara Khan', ['hr_admin', 'manager', 'employee'], 'DEMO008'],
      ['ishaan.reddy@demo.payore.local', 'Ishaan Reddy', ['finance_admin', 'employee'], 'DEMO007'],
      ['aarav.mehta@demo.payore.local', 'Aarav Mehta', ['manager', 'employee'], 'DEMO001'],
      ['kabir.nair@demo.payore.local', 'Kabir Nair', ['employee'], 'DEMO003'],
    ];
    for (const [email, name, roles, code] of logins) {
      const u = await execute('INSERT INTO users (company_id, email, password_hash, full_name, employee_id) VALUES (?,?,?,?,?)', [CID, email, hash, name, code ? ids[code] : null], conn);
      for (const r of roles) await execute('INSERT INTO user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE code = ?', [u.insertId, r], conn);
    }

    const year = today.slice(0, 4);
    for (const [date, name] of [[`${year}-01-26`, 'Republic Day'], [`${year}-08-15`, 'Independence Day'], [`${year}-10-02`, 'Gandhi Jayanti'], [`${year}-11-09`, 'Diwali (demo)'], [`${year}-12-25`, 'Christmas']]) {
      await execute('INSERT IGNORE INTO holidays (company_id, holiday_date, name, type) VALUES (?, ?, ?, ?)', [CID, date, name, 'public'], conn);
    }

    // Attendance for last month and this month so far (working days only)
    const from = addMonths(`${today.slice(0, 7)}-01`, -1);
    const holidays = new Set((await query<{ holiday_date: string }>('SELECT holiday_date FROM holidays WHERE company_id = ?', [CID], conn)).map((h) => h.holiday_date));
    for (const [code, , , , , , joined] of DEMO_PEOPLE) {
      for (const d of eachDay(from, addDays(today, -1))) {
        if (d < joined || [0, 6].includes(dayOfWeek(d)) || holidays.has(d)) continue;
        const n = (Number(code.slice(4)) * 7 + Number(d.slice(8))) % 23;
        if (code === 'DEMO006' && d.slice(8) === '18') { await execute("INSERT INTO attendance_records (employee_id, att_date, status, source, remarks) VALUES (?, ?, 'absent', 'manual', 'Demo absence')", [ids[code], d], conn); continue; }
        const inT = n === 0 ? '10:05:00' : `09:${String(15 + (n % 20)).padStart(2, '0')}:00`;
        const outT = n === 5 ? '14:10:00' : `18:${String(30 + (n % 25)).padStart(2, '0')}:00`;
        const mins = (Number(outT.slice(0, 2)) * 60 + Number(outT.slice(3, 5))) - (Number(inT.slice(0, 2)) * 60 + Number(inT.slice(3, 5)));
        await execute(`INSERT INTO attendance_records (employee_id, att_date, check_in, check_out, work_minutes, status, is_late, is_early_exit, source) VALUES (?,?,?,?,?,?,?,?,'import')`,
          [ids[code], d, `${d} ${inT}`, `${d} ${outT}`, mins, mins >= 480 ? 'present' : mins >= 240 ? 'half_day' : 'absent', n === 0 ? 1 : 0, outT < '18:30:00' ? 1 : 0], conn);
      }
    }
    // One approved unpaid leave last month (affects payroll) and one pending casual leave
    const lop = await queryOne<{ id: number }>("SELECT id FROM leave_types WHERE code = 'LOP' AND company_id = ?", [CID], conn);
    const cl = await queryOne<{ id: number }>("SELECT id FROM leave_types WHERE code = 'CL' AND company_id = ?", [CID], conn);
    let lopDay = addDays(from, 9); while ([0, 6].includes(dayOfWeek(lopDay))) lopDay = addDays(lopDay, 1);
    await execute("DELETE FROM attendance_records WHERE employee_id = ? AND att_date = ?", [ids.DEMO005, lopDay], conn);
    await execute("INSERT INTO leave_requests (employee_id, leave_type_id, from_date, to_date, days, reason, status) VALUES (?,?,?,?,1,'Personal work (demo)','approved')", [ids.DEMO005, lop!.id, lopDay, lopDay], conn);
    let next = addDays(today, 5); while ([0, 6].includes(dayOfWeek(next))) next = addDays(next, 1);
    const lr = await execute("INSERT INTO leave_requests (employee_id, leave_type_id, from_date, to_date, days, reason) VALUES (?,?,?,?,1,'Family function (demo)')", [ids.DEMO003, cl!.id, next, next], conn);
    const mgrUser = await queryOne<{ id: number }>('SELECT id FROM users WHERE employee_id = ?', [ids.DEMO001], conn);
    const empUser = await queryOne<{ id: number }>('SELECT id FROM users WHERE employee_id = ?', [ids.DEMO003], conn);
    const ar = await execute(`INSERT INTO approval_requests (company_id, request_type, reference_id, employee_id, requested_by, title, details, current_step) VALUES (?, 'leave', ?, ?, ?, ?, ?, 'manager')`,
      [CID, lr.insertId, ids.DEMO003, empUser!.id, `Casual Leave: Kabir Nair, ${next} (1 day)`, JSON.stringify({ steps: ['manager'], data: {} })], conn);
    await execute("INSERT INTO approval_history (approval_request_id, action, step, acted_by) VALUES (?, 'submitted', 'manager', ?)", [ar.insertId, empUser!.id], conn);
    await execute('INSERT INTO notifications (user_id, title, message, link) VALUES (?, ?, ?, ?)', [mgrUser!.id, 'Approval needed', `Casual Leave: Kabir Nair, ${next}`, '/approvals'], conn);
    await execute("INSERT INTO payroll_adjustments (employee_id, payroll_month, kind, category, description, amount, is_taxable) VALUES (?, ?, 'earning', 'bonus', 'Quarterly performance bonus (demo)', 15000, 1)", [ids.DEMO002, from], conn);
    void monthEnd;
    // a second, separate sample company shows how companies are isolated
    const other = await provisionCompany(conn, { companyName: 'Sample Startup (demo)', adminName: 'Startup Admin', adminEmail: 'admin@startup.demo.payore.local', password, source: 'owner' });
    for (const [i, n] of ['Riya Das', 'Arjun Sen'].entries()) {
      const [first, last] = n.split(' ');
      await execute("INSERT INTO employees (company_id, employee_code, first_name, last_name, email, date_of_joining, status, is_demo) VALUES (?, ?, ?, ?, ?, ?, 'active', 1)",
        [other.companyId, `EMP000${i + 1}`, first, last, `${first.toLowerCase()}@startup.demo.payore.local`, '2025-07-01'], conn);
    }
  });
  console.log('\nDemo data added (10 fictional employees, codes DEMO001-DEMO010).');
  console.log('Demo logins (password = DEMO_PASSWORD from backend/.env):');
  console.log('  admin@demo.payore.local (Super Admin), sara.khan@… (HR), ishaan.reddy@… (Finance), aarav.mehta@… (Manager), kabir.nair@… (Employee)');
}
main().then(() => pool.end()).catch(async (e) => { console.error(`\n${e.message}`); await pool.end(); process.exit(1); });
