-- Reference data required for PayOre to function (NOT demo data).

INSERT INTO companies (id, name, country) VALUES (1, 'My Company', 'India');

INSERT INTO roles (code, name, description, is_system) VALUES
 ('super_admin', 'Super Admin', 'Full control of company settings, users and every module', 1),
 ('hr_admin', 'HR Admin', 'Manages employees, attendance, leave and documents', 1),
 ('finance_admin', 'Finance Admin', 'Manages payroll, salary structures, reimbursements and financial reports', 1),
 ('manager', 'Manager', 'Approves requests of direct reports', 1),
 ('employee', 'Employee', 'Self-service access to own information and requests', 1);

INSERT INTO permissions (code, module, description) VALUES
 ('dashboard.company', 'dashboard', 'View company-wide dashboard figures'),
 ('employees.view', 'employees', 'View all employee records'),
 ('employees.manage', 'employees', 'Create and edit employees, departments and designations'),
 ('employees.sensitive', 'employees', 'View unmasked PAN, Aadhaar and bank details'),
 ('employees.exit', 'employees', 'Initiate and approve employee exits'),
 ('documents.manage', 'documents', 'Upload and delete employee documents'),
 ('attendance.view_all', 'attendance', 'View attendance of all employees'),
 ('attendance.manage', 'attendance', 'Edit, bulk-enter and import attendance; manage schedules and holidays'),
 ('leave.view_all', 'leave', 'View leave of all employees'),
 ('leave.manage', 'leave', 'Configure leave types and adjust balances'),
 ('leave.approve_hr', 'leave', 'Give HR approval on leave and attendance corrections'),
 ('payroll.view', 'payroll', 'View payroll runs and records'),
 ('payroll.process', 'payroll', 'Create and calculate payroll runs, add adjustments'),
 ('payroll.approve', 'payroll', 'Approve or reject payroll runs'),
 ('payroll.finalize', 'payroll', 'Finalize and reverse payroll runs'),
 ('payroll.payments', 'payroll', 'Export bank files, record and reconcile salary payments'),
 ('salary.view', 'salary', 'View salary structures and employee salaries'),
 ('salary.manage', 'salary', 'Manage salary components, structures, assignments and advances'),
 ('salary.approve', 'salary', 'Approve salary revisions'),
 ('reimbursements.view_all', 'reimbursements', 'View all reimbursement claims'),
 ('reimbursements.approve_finance', 'reimbursements', 'Give finance approval and record reimbursement payouts'),
 ('payslips.view_all', 'payslips', 'View and download payslips of all employees'),
 ('payslips.regenerate', 'payslips', 'Regenerate payslip PDFs'),
 ('tax.manage', 'tax', 'Verify tax declarations and view TDS estimates'),
 ('compliance.manage', 'compliance', 'Track statutory challans and compliance due dates'),
 ('contractors.manage', 'contractors', 'Manage contractors and contractor payments'),
 ('letters.manage', 'letters', 'Edit letter templates and generate letters'),
 ('reports.view', 'reports', 'View HR reports (directory, attendance, leave)'),
 ('reports.financial', 'reports', 'View financial reports (payroll, salary, tax, contractors)'),
 ('approvals.view_all', 'approvals', 'See every approval request'),
 ('team.manage', 'approvals', 'Approve requests of direct reports'),
 ('audit.view', 'audit', 'View audit logs'),
 ('settings.manage', 'settings', 'Edit company, payroll, statutory and security settings'),
 ('users.manage', 'settings', 'Create users, assign roles and reset passwords');

-- Super Admin: everything
INSERT INTO role_permissions (role_id, permission_id)
 SELECT r.id, p.id FROM roles r CROSS JOIN permissions p WHERE r.code = 'super_admin';

-- HR Admin
INSERT INTO role_permissions (role_id, permission_id)
 SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN (
  'dashboard.company','employees.view','employees.manage','employees.sensitive','employees.exit','documents.manage',
  'attendance.view_all','attendance.manage','leave.view_all','leave.manage','leave.approve_hr',
  'letters.manage','reports.view','approvals.view_all','team.manage','payslips.view_all','tax.manage'
 ) WHERE r.code = 'hr_admin';

-- Finance Admin
INSERT INTO role_permissions (role_id, permission_id)
 SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN (
  'dashboard.company','employees.view','employees.sensitive','payroll.view','payroll.process','payroll.approve',
  'payroll.finalize','payroll.payments','salary.view','salary.manage','salary.approve','reimbursements.view_all',
  'reimbursements.approve_finance','payslips.view_all','payslips.regenerate','tax.manage','compliance.manage',
  'contractors.manage','reports.view','reports.financial','approvals.view_all','team.manage'
 ) WHERE r.code = 'finance_admin';

-- Manager
INSERT INTO role_permissions (role_id, permission_id)
 SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN ('team.manage') WHERE r.code = 'manager';

-- Default work schedule: Mon-Fri, Saturday and Sunday off
INSERT INTO work_schedules (name, start_time, end_time, grace_minutes, half_day_minutes, full_day_minutes, weekly_offs, is_default)
 VALUES ('General Shift', '09:30:00', '18:30:00', 15, 240, 480, '0,6', 1);

-- Salary components (configurable; statutory deductions PF/ESI/PT/TDS are computed by the engine)
INSERT INTO salary_components (code, name, type, calc_type, default_value, is_taxable, is_prorated, is_pf_wage, is_system, sort_order) VALUES
 ('BASIC', 'Basic Salary', 'earning', 'percent_of_ctc', 50.0000, 1, 1, 1, 1, 10),
 ('HRA', 'House Rent Allowance', 'earning', 'percent_of_basic', 40.0000, 1, 1, 0, 0, 20),
 ('CONV', 'Conveyance Allowance', 'earning', 'fixed', 1600.0000, 1, 1, 0, 0, 30),
 ('SPECIAL', 'Special Allowance', 'earning', 'balancing', 0.0000, 1, 1, 0, 0, 90),
 ('MEDICAL', 'Medical Allowance', 'earning', 'fixed', 1250.0000, 1, 1, 0, 0, 40),
 ('LWF', 'Labour Welfare Fund', 'deduction', 'fixed', 0.0000, 0, 0, 0, 0, 200);

INSERT INTO salary_structures (name, description) VALUES
 ('Standard Structure', 'Basic 50% of CTC, HRA 40% of Basic, Conveyance, Special allowance balances to CTC');

INSERT INTO salary_structure_components (structure_id, component_id, calc_type, value, sort_order)
 SELECT 1, id, calc_type, default_value, sort_order FROM salary_components WHERE code IN ('BASIC','HRA','CONV','SPECIAL');

-- Leave types (policy values are editable in the app)
INSERT INTO leave_types (code, name, is_paid, annual_quota, accrual_type, carry_forward, max_carry_forward, requires_hr_approval, allow_negative) VALUES
 ('CL', 'Casual Leave', 1, 12, 'annual', 0, 0, 0, 0),
 ('SL', 'Sick Leave', 1, 12, 'annual', 0, 0, 0, 0),
 ('EL', 'Earned Leave', 1, 15, 'monthly', 1, 30, 1, 0),
 ('PL', 'Privilege Leave', 1, 0, 'none', 0, 0, 1, 0),
 ('LOP', 'Unpaid Leave (Loss of Pay)', 0, 0, 'none', 0, 0, 0, 1);

-- Letter templates. Placeholders: {{employee_name}} {{employee_code}} {{designation}} {{department}}
-- {{date_of_joining}} {{exit_date}} {{annual_ctc}} {{annual_ctc_words}} {{company_name}} {{company_address}}
-- {{today}} {{manager_name}} {{first_name}} {{effective_date}}
INSERT INTO letter_templates (code, name, subject, body) VALUES
('offer', 'Offer Letter', 'Offer of Employment',
'Dear {{employee_name}},\n\nWe are pleased to offer you the position of {{designation}} in the {{department}} department at {{company_name}}.\n\nYour proposed date of joining is {{date_of_joining}}. Your annual Cost to Company (CTC) will be ₹{{annual_ctc}} ({{annual_ctc_words}}). A detailed salary breakup will be shared with you on joining.\n\nThis offer is subject to verification of your documents and background. Please sign and return a copy of this letter as a token of your acceptance.\n\nWe look forward to welcoming you to the team.'),
('appointment', 'Appointment Letter', 'Letter of Appointment',
'Dear {{employee_name}},\n\nFurther to your acceptance of our offer, we are pleased to appoint you as {{designation}} in the {{department}} department with effect from {{date_of_joining}}. Your employee ID is {{employee_code}} and you will report to {{manager_name}}.\n\nYour annual CTC is ₹{{annual_ctc}}. Your employment will be governed by the policies of {{company_name}} as amended from time to time.\n\nWe wish you a rewarding career with us.'),
('confirmation', 'Employment Confirmation Letter', 'Confirmation of Employment',
'Dear {{employee_name}},\n\nWe are pleased to inform you that, on successful completion of your probation period, your employment as {{designation}} with {{company_name}} is confirmed with effect from {{effective_date}}.\n\nAll other terms and conditions of your employment remain unchanged.\n\nCongratulations and best wishes.'),
('salary_revision', 'Salary Revision Letter', 'Revision of Compensation',
'Dear {{employee_name}},\n\nIn recognition of your contribution, we are pleased to revise your annual Cost to Company to ₹{{annual_ctc}} ({{annual_ctc_words}}) with effect from {{effective_date}}.\n\nAll other terms of your employment remain unchanged. We look forward to your continued contribution to {{company_name}}.'),
('experience', 'Experience Letter', 'Experience Certificate',
'To Whomsoever It May Concern\n\nThis is to certify that {{employee_name}} (Employee ID {{employee_code}}) was employed with {{company_name}} from {{date_of_joining}} to {{exit_date}}. At the time of leaving, {{first_name}} held the position of {{designation}} in the {{department}} department.\n\nDuring this tenure we found {{first_name}} to be sincere and hardworking. We wish {{first_name}} every success in future endeavours.'),
('relieving', 'Relieving Letter', 'Relieving Letter',
'Dear {{employee_name}},\n\nThis is with reference to your resignation. We confirm that you have been relieved from your duties as {{designation}} at {{company_name}} with effect from the close of working hours on {{exit_date}}.\n\nWe confirm that your full and final settlement will be processed as per company policy. We thank you for your contributions and wish you the very best.'),
('verification', 'Employment Verification Letter', 'Employment Verification',
'To Whomsoever It May Concern\n\nThis is to confirm that {{employee_name}} (Employee ID {{employee_code}}) is employed with {{company_name}} as {{designation}} in the {{department}} department since {{date_of_joining}}.\n\nThis letter is issued on the request of the employee for verification purposes as of {{today}}.');
