-- PayOre core schema (MariaDB 10.6+)
-- All money columns use DECIMAL. All tables use InnoDB + utf8mb4.

CREATE TABLE companies (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(200) NOT NULL,
  legal_name VARCHAR(200) NULL,
  logo_path VARCHAR(255) NULL,
  address_line1 VARCHAR(255) NULL,
  address_line2 VARCHAR(255) NULL,
  city VARCHAR(100) NULL,
  state VARCHAR(100) NULL,
  pincode VARCHAR(10) NULL,
  country VARCHAR(80) NOT NULL DEFAULT 'India',
  email VARCHAR(190) NULL,
  phone VARCHAR(30) NULL,
  website VARCHAR(190) NULL,
  pan VARCHAR(10) NULL,
  tan VARCHAR(10) NULL,
  gstin VARCHAR(15) NULL,
  pf_registration VARCHAR(50) NULL,
  esi_registration VARCHAR(50) NULL,
  pt_registration VARCHAR(50) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE company_settings (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  setting_key VARCHAR(100) NOT NULL UNIQUE,
  setting_value LONGTEXT NOT NULL,
  updated_by INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE roles (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(50) NOT NULL UNIQUE,
  name VARCHAR(100) NOT NULL,
  description VARCHAR(255) NULL,
  is_system TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE permissions (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(80) NOT NULL UNIQUE,
  module VARCHAR(50) NOT NULL,
  description VARCHAR(255) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE role_permissions (
  role_id INT UNSIGNED NOT NULL,
  permission_id INT UNSIGNED NOT NULL,
  PRIMARY KEY (role_id, permission_id),
  CONSTRAINT fk_rp_role FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE,
  CONSTRAINT fk_rp_perm FOREIGN KEY (permission_id) REFERENCES permissions(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE departments (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL UNIQUE,
  code VARCHAR(20) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE designations (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL UNIQUE,
  level INT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE work_schedules (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL UNIQUE,
  start_time TIME NOT NULL DEFAULT '09:30:00',
  end_time TIME NOT NULL DEFAULT '18:30:00',
  grace_minutes INT NOT NULL DEFAULT 15,
  half_day_minutes INT NOT NULL DEFAULT 240,
  full_day_minutes INT NOT NULL DEFAULT 480,
  weekly_offs VARCHAR(20) NOT NULL DEFAULT '0',  -- comma separated day numbers, 0 = Sunday
  is_default TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE employees (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  employee_code VARCHAR(30) NOT NULL UNIQUE,
  first_name VARCHAR(80) NOT NULL,
  last_name VARCHAR(80) NULL,
  email VARCHAR(190) NOT NULL UNIQUE,
  phone VARCHAR(20) NULL,
  date_of_birth DATE NULL,
  gender ENUM('male','female','other','undisclosed') NULL,
  marital_status ENUM('single','married','other') NULL,
  blood_group VARCHAR(5) NULL,
  department_id INT UNSIGNED NULL,
  designation_id INT UNSIGNED NULL,
  manager_id INT UNSIGNED NULL,
  work_schedule_id INT UNSIGNED NULL,
  employment_type ENUM('full_time','part_time','contract','intern','probation') NOT NULL DEFAULT 'full_time',
  status ENUM('onboarding','active','on_notice','exited','inactive') NOT NULL DEFAULT 'onboarding',
  date_of_joining DATE NOT NULL,
  confirmation_date DATE NULL,
  exit_date DATE NULL,
  exit_reason VARCHAR(255) NULL,
  work_location VARCHAR(120) NULL,
  pan_enc VARCHAR(255) NULL,
  pan_last4 VARCHAR(4) NULL,
  aadhaar_enc VARCHAR(255) NULL,
  aadhaar_last4 VARCHAR(4) NULL,
  uan VARCHAR(20) NULL,
  esi_number VARCHAR(20) NULL,
  pf_applicable TINYINT(1) NOT NULL DEFAULT 1,
  esi_applicable TINYINT(1) NOT NULL DEFAULT 1,
  pt_applicable TINYINT(1) NOT NULL DEFAULT 1,
  tax_regime ENUM('new','old') NOT NULL DEFAULT 'new',
  current_address TEXT NULL,
  permanent_address TEXT NULL,
  city VARCHAR(100) NULL,
  state VARCHAR(100) NULL,
  pincode VARCHAR(10) NULL,
  emergency_name VARCHAR(120) NULL,
  emergency_relation VARCHAR(60) NULL,
  emergency_phone VARCHAR(20) NULL,
  is_demo TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_emp_status (status),
  KEY idx_emp_dept (department_id),
  KEY idx_emp_manager (manager_id),
  KEY idx_emp_name (first_name, last_name),
  CONSTRAINT fk_emp_dept FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE SET NULL,
  CONSTRAINT fk_emp_desig FOREIGN KEY (designation_id) REFERENCES designations(id) ON DELETE SET NULL,
  CONSTRAINT fk_emp_manager FOREIGN KEY (manager_id) REFERENCES employees(id) ON DELETE SET NULL,
  CONSTRAINT fk_emp_schedule FOREIGN KEY (work_schedule_id) REFERENCES work_schedules(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE users (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(190) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  full_name VARCHAR(160) NOT NULL,
  employee_id INT UNSIGNED NULL UNIQUE,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  must_change_password TINYINT(1) NOT NULL DEFAULT 0,
  failed_attempts INT NOT NULL DEFAULT 0,
  locked_until DATETIME NULL,
  last_login_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_user_emp FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE user_roles (
  user_id INT UNSIGNED NOT NULL,
  role_id INT UNSIGNED NOT NULL,
  PRIMARY KEY (user_id, role_id),
  CONSTRAINT fk_ur_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_ur_role FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE employee_bank_accounts (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  employee_id INT UNSIGNED NOT NULL,
  account_holder VARCHAR(160) NOT NULL,
  bank_name VARCHAR(160) NOT NULL,
  account_number_enc VARCHAR(255) NOT NULL,
  account_last4 VARCHAR(4) NOT NULL,
  ifsc VARCHAR(11) NOT NULL,
  branch VARCHAR(160) NULL,
  is_primary TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_bank_emp (employee_id),
  CONSTRAINT fk_bank_emp FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE employee_documents (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  employee_id INT UNSIGNED NOT NULL,
  doc_type VARCHAR(60) NOT NULL,
  title VARCHAR(160) NOT NULL,
  file_name VARCHAR(255) NOT NULL,
  stored_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(100) NOT NULL,
  size_bytes INT UNSIGNED NOT NULL,
  uploaded_by INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_doc_emp (employee_id),
  CONSTRAINT fk_doc_emp FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE,
  CONSTRAINT fk_doc_user FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ===================== Salary =====================
CREATE TABLE salary_components (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(30) NOT NULL UNIQUE,
  name VARCHAR(120) NOT NULL,
  type ENUM('earning','deduction') NOT NULL,
  calc_type ENUM('fixed','percent_of_ctc','percent_of_basic','balancing') NOT NULL DEFAULT 'fixed',
  default_value DECIMAL(14,4) NOT NULL DEFAULT 0,
  is_taxable TINYINT(1) NOT NULL DEFAULT 1,
  is_prorated TINYINT(1) NOT NULL DEFAULT 1,
  is_pf_wage TINYINT(1) NOT NULL DEFAULT 0,
  is_system TINYINT(1) NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  sort_order INT NOT NULL DEFAULT 100,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE salary_structures (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL UNIQUE,
  description VARCHAR(255) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE salary_structure_components (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  structure_id INT UNSIGNED NOT NULL,
  component_id INT UNSIGNED NOT NULL,
  calc_type ENUM('fixed','percent_of_ctc','percent_of_basic','balancing') NOT NULL,
  value DECIMAL(14,4) NOT NULL DEFAULT 0,
  sort_order INT NOT NULL DEFAULT 100,
  UNIQUE KEY uq_struct_comp (structure_id, component_id),
  CONSTRAINT fk_ssc_struct FOREIGN KEY (structure_id) REFERENCES salary_structures(id) ON DELETE CASCADE,
  CONSTRAINT fk_ssc_comp FOREIGN KEY (component_id) REFERENCES salary_components(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE employee_salary_assignments (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  employee_id INT UNSIGNED NOT NULL,
  structure_id INT UNSIGNED NOT NULL,
  annual_ctc DECIMAL(14,2) NOT NULL,
  effective_from DATE NOT NULL,
  effective_to DATE NULL,
  revision_reason VARCHAR(255) NULL,
  status ENUM('pending_approval','active','rejected') NOT NULL DEFAULT 'active',
  created_by INT UNSIGNED NULL,
  approved_by INT UNSIGNED NULL,
  approved_at DATETIME NULL,
  arrears_processed TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_esa_emp (employee_id, effective_from),
  CONSTRAINT fk_esa_emp FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE,
  CONSTRAINT fk_esa_struct FOREIGN KEY (structure_id) REFERENCES salary_structures(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE salary_advances (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  employee_id INT UNSIGNED NOT NULL,
  amount DECIMAL(14,2) NOT NULL,
  issued_on DATE NOT NULL,
  monthly_recovery DECIMAL(14,2) NOT NULL,
  recovered_amount DECIMAL(14,2) NOT NULL DEFAULT 0,
  status ENUM('active','closed','cancelled') NOT NULL DEFAULT 'active',
  notes VARCHAR(255) NULL,
  created_by INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_adv_emp FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ===================== Payroll =====================
CREATE TABLE payroll_runs (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  period_month DATE NOT NULL,                       -- always the 1st of the month
  status ENUM('draft','calculated','pending_approval','approved','finalized','reversed') NOT NULL DEFAULT 'draft',
  employee_count INT NOT NULL DEFAULT 0,
  total_gross DECIMAL(16,2) NOT NULL DEFAULT 0,
  total_deductions DECIMAL(16,2) NOT NULL DEFAULT 0,
  total_net DECIMAL(16,2) NOT NULL DEFAULT 0,
  total_employer_cost DECIMAL(16,2) NOT NULL DEFAULT 0,
  working_days DECIMAL(5,2) NOT NULL DEFAULT 0,
  notes VARCHAR(500) NULL,
  created_by INT UNSIGNED NULL,
  calculated_at DATETIME NULL,
  approved_by INT UNSIGNED NULL,
  approved_at DATETIME NULL,
  finalized_by INT UNSIGNED NULL,
  finalized_at DATETIME NULL,
  reversed_by INT UNSIGNED NULL,
  reversed_at DATETIME NULL,
  reversal_reason VARCHAR(500) NULL,
  -- only one non-reversed run may exist per month
  active_period DATE AS (IF(status = 'reversed', NULL, period_month)) PERSISTENT,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_run_active_period (active_period),
  KEY idx_run_period (period_month)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE payroll_records (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  payroll_run_id INT UNSIGNED NOT NULL,
  employee_id INT UNSIGNED NOT NULL,
  period_month DATE NOT NULL,
  is_void TINYINT(1) NOT NULL DEFAULT 0,
  employee_code VARCHAR(30) NOT NULL,
  employee_name VARCHAR(170) NOT NULL,
  department_name VARCHAR(120) NULL,
  designation_name VARCHAR(120) NULL,
  pan_last4 VARCHAR(4) NULL,
  bank_last4 VARCHAR(4) NULL,
  annual_ctc DECIMAL(14,2) NOT NULL DEFAULT 0,
  calendar_days INT NOT NULL,
  working_days DECIMAL(5,2) NOT NULL,
  eligible_days DECIMAL(5,2) NOT NULL,
  lop_days DECIMAL(5,2) NOT NULL DEFAULT 0,
  paid_days DECIMAL(5,2) NOT NULL,
  gross_earnings DECIMAL(14,2) NOT NULL DEFAULT 0,
  total_deductions DECIMAL(14,2) NOT NULL DEFAULT 0,
  net_pay DECIMAL(14,2) NOT NULL DEFAULT 0,
  employer_pf DECIMAL(14,2) NOT NULL DEFAULT 0,
  employer_esi DECIMAL(14,2) NOT NULL DEFAULT 0,
  tds DECIMAL(14,2) NOT NULL DEFAULT 0,
  lop_amount DECIMAL(14,2) NOT NULL DEFAULT 0,
  calculation_json LONGTEXT NULL,
  validation_status ENUM('ok','warning','error') NOT NULL DEFAULT 'ok',
  validation_messages TEXT NULL,
  payment_status ENUM('pending','paid','failed','on_hold') NOT NULL DEFAULT 'pending',
  payment_reference VARCHAR(100) NULL,
  payment_date DATE NULL,
  payment_mode VARCHAR(30) NULL,
  -- prevents the same employee being paid twice for the same month
  active_key VARCHAR(40) AS (IF(is_void = 0, CONCAT(employee_id, '-', period_month), NULL)) PERSISTENT,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_record_run_emp (payroll_run_id, employee_id),
  UNIQUE KEY uq_record_active (active_key),
  KEY idx_record_emp (employee_id, period_month),
  CONSTRAINT fk_pr_run FOREIGN KEY (payroll_run_id) REFERENCES payroll_runs(id) ON DELETE CASCADE,
  CONSTRAINT fk_pr_emp FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE payroll_earnings (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  payroll_record_id INT UNSIGNED NOT NULL,
  component_code VARCHAR(30) NOT NULL,
  component_name VARCHAR(120) NOT NULL,
  amount DECIMAL(14,2) NOT NULL,
  full_amount DECIMAL(14,2) NOT NULL DEFAULT 0,
  is_taxable TINYINT(1) NOT NULL DEFAULT 1,
  source ENUM('structure','adjustment','reimbursement','arrears') NOT NULL DEFAULT 'structure',
  KEY idx_pe_record (payroll_record_id),
  CONSTRAINT fk_pe_record FOREIGN KEY (payroll_record_id) REFERENCES payroll_records(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE payroll_deductions (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  payroll_record_id INT UNSIGNED NOT NULL,
  component_code VARCHAR(30) NOT NULL,
  component_name VARCHAR(120) NOT NULL,
  amount DECIMAL(14,2) NOT NULL,
  source ENUM('structure','statutory','adjustment','advance') NOT NULL DEFAULT 'structure',
  KEY idx_pd_record (payroll_record_id),
  CONSTRAINT fk_pd_record FOREIGN KEY (payroll_record_id) REFERENCES payroll_records(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE payroll_adjustments (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  employee_id INT UNSIGNED NOT NULL,
  payroll_month DATE NOT NULL,
  kind ENUM('earning','deduction') NOT NULL,
  category ENUM('bonus','incentive','overtime','arrears','one_time','other_deduction') NOT NULL,
  description VARCHAR(255) NOT NULL,
  amount DECIMAL(14,2) NOT NULL,
  is_taxable TINYINT(1) NOT NULL DEFAULT 1,
  status ENUM('pending','applied','cancelled') NOT NULL DEFAULT 'pending',
  payroll_run_id INT UNSIGNED NULL,
  created_by INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_adj_month (payroll_month, status),
  CONSTRAINT fk_adj_emp FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE payslips (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  payroll_record_id INT UNSIGNED NOT NULL,
  employee_id INT UNSIGNED NOT NULL,
  period_month DATE NOT NULL,
  version INT NOT NULL DEFAULT 1,
  file_path VARCHAR(255) NOT NULL,
  is_current TINYINT(1) NOT NULL DEFAULT 1,
  is_void TINYINT(1) NOT NULL DEFAULT 0,
  generated_by INT UNSIGNED NULL,
  generated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_payslip_version (payroll_record_id, version),
  KEY idx_payslip_emp (employee_id, period_month),
  CONSTRAINT fk_ps_record FOREIGN KEY (payroll_record_id) REFERENCES payroll_records(id) ON DELETE CASCADE,
  CONSTRAINT fk_ps_emp FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ===================== Attendance & Leave =====================
CREATE TABLE holidays (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  holiday_date DATE NOT NULL,
  name VARCHAR(120) NOT NULL,
  type ENUM('public','company','optional') NOT NULL DEFAULT 'public',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_holiday (holiday_date, name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE attendance_records (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  employee_id INT UNSIGNED NOT NULL,
  att_date DATE NOT NULL,
  check_in DATETIME NULL,
  check_out DATETIME NULL,
  work_minutes INT NOT NULL DEFAULT 0,
  status ENUM('present','absent','half_day','on_leave','holiday','weekly_off') NOT NULL DEFAULT 'present',
  is_late TINYINT(1) NOT NULL DEFAULT 0,
  is_early_exit TINYINT(1) NOT NULL DEFAULT 0,
  source ENUM('self','manual','import','regularized','bulk') NOT NULL DEFAULT 'self',
  remarks VARCHAR(255) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_att (employee_id, att_date),
  KEY idx_att_date (att_date),
  CONSTRAINT fk_att_emp FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE attendance_adjustments (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  employee_id INT UNSIGNED NOT NULL,
  att_date DATE NOT NULL,
  requested_check_in TIME NULL,
  requested_check_out TIME NULL,
  requested_status ENUM('present','half_day','absent') NOT NULL DEFAULT 'present',
  reason VARCHAR(500) NOT NULL,
  status ENUM('pending','approved','rejected','cancelled') NOT NULL DEFAULT 'pending',
  reviewed_by INT UNSIGNED NULL,
  reviewed_at DATETIME NULL,
  review_comment VARCHAR(500) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_attadj_emp (employee_id),
  CONSTRAINT fk_attadj_emp FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE leave_types (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(20) NOT NULL UNIQUE,
  name VARCHAR(100) NOT NULL,
  is_paid TINYINT(1) NOT NULL DEFAULT 1,
  annual_quota DECIMAL(6,2) NOT NULL DEFAULT 0,
  accrual_type ENUM('annual','monthly','none') NOT NULL DEFAULT 'annual',
  carry_forward TINYINT(1) NOT NULL DEFAULT 0,
  max_carry_forward DECIMAL(6,2) NOT NULL DEFAULT 0,
  requires_hr_approval TINYINT(1) NOT NULL DEFAULT 0,
  allow_negative TINYINT(1) NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE leave_balances (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  employee_id INT UNSIGNED NOT NULL,
  leave_type_id INT UNSIGNED NOT NULL,
  fy_start_year INT NOT NULL,
  opening DECIMAL(6,2) NOT NULL DEFAULT 0,
  accrued DECIMAL(6,2) NOT NULL DEFAULT 0,
  used DECIMAL(6,2) NOT NULL DEFAULT 0,
  adjusted DECIMAL(6,2) NOT NULL DEFAULT 0,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_lb (employee_id, leave_type_id, fy_start_year),
  CONSTRAINT fk_lb_emp FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE,
  CONSTRAINT fk_lb_type FOREIGN KEY (leave_type_id) REFERENCES leave_types(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE leave_requests (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  employee_id INT UNSIGNED NOT NULL,
  leave_type_id INT UNSIGNED NOT NULL,
  from_date DATE NOT NULL,
  to_date DATE NOT NULL,
  half_day ENUM('none','first_half','second_half') NOT NULL DEFAULT 'none',
  days DECIMAL(5,2) NOT NULL,
  reason VARCHAR(500) NOT NULL,
  status ENUM('pending_manager','pending_hr','approved','rejected','cancelled') NOT NULL DEFAULT 'pending_manager',
  manager_action_by INT UNSIGNED NULL,
  manager_action_at DATETIME NULL,
  hr_action_by INT UNSIGNED NULL,
  hr_action_at DATETIME NULL,
  rejection_reason VARCHAR(500) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_lr_emp (employee_id, from_date),
  KEY idx_lr_status (status),
  CONSTRAINT fk_lr_emp FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE,
  CONSTRAINT fk_lr_type FOREIGN KEY (leave_type_id) REFERENCES leave_types(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ===================== Reimbursements =====================
CREATE TABLE reimbursements (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  employee_id INT UNSIGNED NOT NULL,
  category VARCHAR(60) NOT NULL,
  amount DECIMAL(14,2) NOT NULL,
  expense_date DATE NOT NULL,
  description VARCHAR(500) NOT NULL,
  status ENUM('pending_manager','pending_finance','approved','rejected','paid','cancelled') NOT NULL DEFAULT 'pending_manager',
  payout_mode ENUM('payroll','separate') NOT NULL DEFAULT 'payroll',
  payroll_run_id INT UNSIGNED NULL,
  paid_reference VARCHAR(100) NULL,
  paid_at DATE NULL,
  manager_action_by INT UNSIGNED NULL,
  manager_action_at DATETIME NULL,
  finance_action_by INT UNSIGNED NULL,
  finance_action_at DATETIME NULL,
  rejection_reason VARCHAR(500) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_reimb_emp (employee_id),
  KEY idx_reimb_status (status),
  CONSTRAINT fk_reimb_emp FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE reimbursement_receipts (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  reimbursement_id INT UNSIGNED NOT NULL,
  file_name VARCHAR(255) NOT NULL,
  stored_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(100) NOT NULL,
  size_bytes INT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_rr_reimb FOREIGN KEY (reimbursement_id) REFERENCES reimbursements(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ===================== Contractors =====================
CREATE TABLE contractors (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  contractor_code VARCHAR(30) NOT NULL UNIQUE,
  name VARCHAR(160) NOT NULL,
  business_name VARCHAR(160) NULL,
  email VARCHAR(190) NULL,
  phone VARCHAR(20) NULL,
  pan_enc VARCHAR(255) NULL,
  pan_last4 VARCHAR(4) NULL,
  gstin VARCHAR(15) NULL,
  address TEXT NULL,
  bank_name VARCHAR(160) NULL,
  account_number_enc VARCHAR(255) NULL,
  account_last4 VARCHAR(4) NULL,
  ifsc VARCHAR(11) NULL,
  contract_start DATE NULL,
  contract_end DATE NULL,
  rate_type ENUM('fixed','hourly','daily','milestone') NOT NULL DEFAULT 'fixed',
  rate DECIMAL(14,2) NOT NULL DEFAULT 0,
  tds_section VARCHAR(10) NOT NULL DEFAULT '194J',
  tds_rate DECIMAL(5,2) NOT NULL DEFAULT 10.00,
  status ENUM('active','inactive') NOT NULL DEFAULT 'active',
  notes VARCHAR(500) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE contractor_payments (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  contractor_id INT UNSIGNED NOT NULL,
  invoice_number VARCHAR(60) NULL,
  invoice_date DATE NOT NULL,
  description VARCHAR(255) NOT NULL,
  gross_amount DECIMAL(14,2) NOT NULL,
  tds_rate DECIMAL(5,2) NOT NULL,
  tds_amount DECIMAL(14,2) NOT NULL,
  net_amount DECIMAL(14,2) NOT NULL,
  status ENUM('pending','approved','paid','cancelled') NOT NULL DEFAULT 'pending',
  payment_date DATE NULL,
  payment_reference VARCHAR(100) NULL,
  created_by INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_cp_contractor (contractor_id),
  CONSTRAINT fk_cp_contractor FOREIGN KEY (contractor_id) REFERENCES contractors(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ===================== Tax & Compliance =====================
CREATE TABLE tax_declarations (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  employee_id INT UNSIGNED NOT NULL,
  fy_start_year INT NOT NULL,
  regime ENUM('new','old') NOT NULL DEFAULT 'new',
  section_80c DECIMAL(14,2) NOT NULL DEFAULT 0,
  section_80d DECIMAL(14,2) NOT NULL DEFAULT 0,
  section_80ccd_1b DECIMAL(14,2) NOT NULL DEFAULT 0,
  home_loan_interest DECIMAL(14,2) NOT NULL DEFAULT 0,
  rent_paid_annual DECIMAL(14,2) NOT NULL DEFAULT 0,
  metro_city TINYINT(1) NOT NULL DEFAULT 0,
  other_deductions DECIMAL(14,2) NOT NULL DEFAULT 0,
  other_income DECIMAL(14,2) NOT NULL DEFAULT 0,
  previous_employer_income DECIMAL(14,2) NOT NULL DEFAULT 0,
  previous_employer_tds DECIMAL(14,2) NOT NULL DEFAULT 0,
  status ENUM('draft','submitted','verified','rejected') NOT NULL DEFAULT 'draft',
  verified_by INT UNSIGNED NULL,
  verified_at DATETIME NULL,
  comments VARCHAR(500) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_taxdecl (employee_id, fy_start_year),
  CONSTRAINT fk_td_emp FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE tax_calculations (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  employee_id INT UNSIGNED NOT NULL,
  fy_start_year INT NOT NULL,
  payroll_record_id INT UNSIGNED NULL,
  regime ENUM('new','old') NOT NULL,
  projected_gross DECIMAL(14,2) NOT NULL,
  exemptions DECIMAL(14,2) NOT NULL,
  deductions DECIMAL(14,2) NOT NULL,
  taxable_income DECIMAL(14,2) NOT NULL,
  annual_tax DECIMAL(14,2) NOT NULL,
  monthly_tds DECIMAL(14,2) NOT NULL,
  calculation_json LONGTEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_tc_emp (employee_id, fy_start_year),
  CONSTRAINT fk_tc_emp FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE,
  CONSTRAINT fk_tc_record FOREIGN KEY (payroll_record_id) REFERENCES payroll_records(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE compliance_records (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  compliance_type ENUM('PF','ESI','PT','TDS','TDS_CONTRACTOR','LWF','OTHER') NOT NULL,
  period_month DATE NOT NULL,
  due_date DATE NOT NULL,
  amount_estimated DECIMAL(14,2) NOT NULL DEFAULT 0,
  amount_paid DECIMAL(14,2) NULL,
  challan_number VARCHAR(60) NULL,
  paid_on DATE NULL,
  status ENUM('pending','paid','filed','cancelled') NOT NULL DEFAULT 'pending',
  remarks VARCHAR(500) NULL,
  payroll_run_id INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_comp_due (due_date, status),
  CONSTRAINT fk_comp_run FOREIGN KEY (payroll_run_id) REFERENCES payroll_runs(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ===================== Letters =====================
CREATE TABLE letter_templates (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(40) NOT NULL UNIQUE,
  name VARCHAR(120) NOT NULL,
  subject VARCHAR(200) NOT NULL,
  body LONGTEXT NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  updated_by INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE generated_letters (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  template_id INT UNSIGNED NOT NULL,
  employee_id INT UNSIGNED NOT NULL,
  title VARCHAR(200) NOT NULL,
  file_path VARCHAR(255) NOT NULL,
  generated_by INT UNSIGNED NULL,
  generated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_gl_emp (employee_id),
  CONSTRAINT fk_gl_tpl FOREIGN KEY (template_id) REFERENCES letter_templates(id) ON DELETE RESTRICT,
  CONSTRAINT fk_gl_emp FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ===================== Approvals, audit, notifications =====================
CREATE TABLE approval_requests (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  request_type ENUM('leave','attendance_correction','reimbursement','payroll','salary_revision','employee_exit','other') NOT NULL,
  reference_id INT UNSIGNED NOT NULL,
  employee_id INT UNSIGNED NULL,
  requested_by INT UNSIGNED NULL,
  title VARCHAR(255) NOT NULL,
  details LONGTEXT NULL,
  status ENUM('pending','approved','rejected','cancelled') NOT NULL DEFAULT 'pending',
  current_step VARCHAR(40) NOT NULL DEFAULT 'manager',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_ar_status (status, request_type),
  KEY idx_ar_ref (request_type, reference_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE approval_history (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  approval_request_id INT UNSIGNED NOT NULL,
  action ENUM('submitted','approved','rejected','cancelled','forwarded') NOT NULL,
  step VARCHAR(40) NULL,
  acted_by INT UNSIGNED NULL,
  comment VARCHAR(500) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_ah_req (approval_request_id),
  CONSTRAINT fk_ah_req FOREIGN KEY (approval_request_id) REFERENCES approval_requests(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE audit_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NULL,
  user_email VARCHAR(190) NULL,
  action VARCHAR(60) NOT NULL,
  module VARCHAR(50) NOT NULL,
  record_id VARCHAR(60) NULL,
  old_value LONGTEXT NULL,
  new_value LONGTEXT NULL,
  ip_address VARCHAR(64) NULL,
  user_agent VARCHAR(255) NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_audit_module (module, created_at),
  KEY idx_audit_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Audit logs are append-only, enforced at database level.
CREATE TRIGGER trg_audit_no_update BEFORE UPDATE ON audit_logs FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'audit_logs is append-only';
CREATE TRIGGER trg_audit_no_delete BEFORE DELETE ON audit_logs FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'audit_logs is append-only';

CREATE TABLE notifications (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  title VARCHAR(200) NOT NULL,
  message VARCHAR(500) NULL,
  link VARCHAR(255) NULL,
  is_read TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_notif_user (user_id, is_read),
  CONSTRAINT fk_notif_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
