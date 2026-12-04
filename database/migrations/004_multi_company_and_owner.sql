-- =====================================================================
-- 004: Multi-company isolation + PayOre Owner Control Center
-- Existing data becomes company #1.
-- =====================================================================

-- ---------- companies: registry fields ----------
ALTER TABLE companies
  ADD COLUMN company_code VARCHAR(20) NULL AFTER id,
  ADD COLUMN status ENUM('active','inactive','suspended') NOT NULL DEFAULT 'active' AFTER company_code,
  ADD COLUMN suspended_reason VARCHAR(255) NULL AFTER status,
  ADD COLUMN contact_name VARCHAR(160) NULL AFTER email,
  ADD COLUMN registration_source ENUM('self','owner','migration') NOT NULL DEFAULT 'self',
  ADD COLUMN last_activity_at DATETIME NULL;
UPDATE companies SET company_code = CONCAT('PO', LPAD(id, 5, '0')), registration_source = 'migration' WHERE company_code IS NULL;
ALTER TABLE companies MODIFY company_code VARCHAR(20) NOT NULL, ADD UNIQUE KEY uq_company_code (company_code);

-- ---------- company_id on root tables ----------
ALTER TABLE company_settings ADD COLUMN company_id INT UNSIGNED NOT NULL DEFAULT 1 AFTER id, DROP INDEX setting_key, ADD UNIQUE KEY uq_settings (company_id, setting_key);
ALTER TABLE departments ADD COLUMN company_id INT UNSIGNED NOT NULL DEFAULT 1 AFTER id, DROP INDEX name, ADD UNIQUE KEY uq_dept (company_id, name);
ALTER TABLE designations ADD COLUMN company_id INT UNSIGNED NOT NULL DEFAULT 1 AFTER id, DROP INDEX name, ADD UNIQUE KEY uq_desig (company_id, name);
ALTER TABLE work_schedules ADD COLUMN company_id INT UNSIGNED NOT NULL DEFAULT 1 AFTER id, DROP INDEX name, ADD UNIQUE KEY uq_sched (company_id, name);
ALTER TABLE employees ADD COLUMN company_id INT UNSIGNED NOT NULL DEFAULT 1 AFTER id, DROP INDEX employee_code, DROP INDEX email,
  ADD UNIQUE KEY uq_emp_code (company_id, employee_code), ADD UNIQUE KEY uq_emp_email (company_id, email), ADD KEY idx_emp_company (company_id, status);
ALTER TABLE users ADD COLUMN company_id INT UNSIGNED NULL AFTER id, ADD KEY idx_user_company (company_id);
UPDATE users SET company_id = 1;
ALTER TABLE salary_components ADD COLUMN company_id INT UNSIGNED NOT NULL DEFAULT 1 AFTER id, DROP INDEX code, ADD UNIQUE KEY uq_comp (company_id, code);
ALTER TABLE salary_structures ADD COLUMN company_id INT UNSIGNED NOT NULL DEFAULT 1 AFTER id, DROP INDEX name, ADD UNIQUE KEY uq_struct (company_id, name);
ALTER TABLE holidays ADD COLUMN company_id INT UNSIGNED NOT NULL DEFAULT 1 AFTER id, DROP INDEX uq_holiday, ADD UNIQUE KEY uq_holiday (company_id, holiday_date, name);
ALTER TABLE leave_types ADD COLUMN company_id INT UNSIGNED NOT NULL DEFAULT 1 AFTER id, DROP INDEX code, ADD UNIQUE KEY uq_leave_type (company_id, code);
ALTER TABLE contractors ADD COLUMN company_id INT UNSIGNED NOT NULL DEFAULT 1 AFTER id, DROP INDEX contractor_code, ADD UNIQUE KEY uq_contractor (company_id, contractor_code);
ALTER TABLE compliance_records ADD COLUMN company_id INT UNSIGNED NOT NULL DEFAULT 1 AFTER id, ADD KEY idx_comp_company (company_id, due_date);
ALTER TABLE letter_templates ADD COLUMN company_id INT UNSIGNED NOT NULL DEFAULT 1 AFTER id, DROP INDEX code, ADD UNIQUE KEY uq_tpl (company_id, code);
ALTER TABLE approval_requests ADD COLUMN company_id INT UNSIGNED NOT NULL DEFAULT 1 AFTER id, ADD KEY idx_ar_company (company_id, status);
ALTER TABLE audit_logs ADD COLUMN company_id INT UNSIGNED NULL AFTER id, ADD KEY idx_audit_company (company_id, created_at);
ALTER TABLE payroll_runs ADD COLUMN company_id INT UNSIGNED NOT NULL DEFAULT 1 AFTER id, DROP INDEX uq_run_active_period,
  ADD UNIQUE KEY uq_run_active_period (company_id, active_period), ADD KEY idx_run_company (company_id, period_month);

-- remove the temporary defaults so new rows must state their company explicitly
ALTER TABLE company_settings ALTER company_id DROP DEFAULT;
ALTER TABLE departments ALTER company_id DROP DEFAULT;
ALTER TABLE designations ALTER company_id DROP DEFAULT;
ALTER TABLE work_schedules ALTER company_id DROP DEFAULT;
ALTER TABLE employees ALTER company_id DROP DEFAULT;
ALTER TABLE salary_components ALTER company_id DROP DEFAULT;
ALTER TABLE salary_structures ALTER company_id DROP DEFAULT;
ALTER TABLE holidays ALTER company_id DROP DEFAULT;
ALTER TABLE leave_types ALTER company_id DROP DEFAULT;
ALTER TABLE contractors ALTER company_id DROP DEFAULT;
ALTER TABLE compliance_records ALTER company_id DROP DEFAULT;
ALTER TABLE letter_templates ALTER company_id DROP DEFAULT;
ALTER TABLE approval_requests ALTER company_id DROP DEFAULT;
ALTER TABLE payroll_runs ALTER company_id DROP DEFAULT;

ALTER TABLE company_settings ADD CONSTRAINT fk_cs_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
ALTER TABLE departments ADD CONSTRAINT fk_dept_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
ALTER TABLE designations ADD CONSTRAINT fk_desig_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
ALTER TABLE work_schedules ADD CONSTRAINT fk_ws_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
ALTER TABLE employees ADD CONSTRAINT fk_emp_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
ALTER TABLE users ADD CONSTRAINT fk_user_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
ALTER TABLE salary_components ADD CONSTRAINT fk_sc_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
ALTER TABLE salary_structures ADD CONSTRAINT fk_ss_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
ALTER TABLE holidays ADD CONSTRAINT fk_hol_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
ALTER TABLE leave_types ADD CONSTRAINT fk_lt_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
ALTER TABLE contractors ADD CONSTRAINT fk_con_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
ALTER TABLE compliance_records ADD CONSTRAINT fk_cr_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
ALTER TABLE letter_templates ADD CONSTRAINT fk_tpl_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
ALTER TABLE approval_requests ADD CONSTRAINT fk_ar_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
ALTER TABLE payroll_runs ADD CONSTRAINT fk_run_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;

-- ---------- company_id on employee-linked tables, filled automatically from the employee ----------
ALTER TABLE attendance_records ADD COLUMN company_id INT UNSIGNED NULL AFTER id, ADD KEY idx_att_company (company_id, att_date);
ALTER TABLE attendance_adjustments ADD COLUMN company_id INT UNSIGNED NULL AFTER id, ADD KEY idx_attadj_company (company_id, status);
ALTER TABLE leave_balances ADD COLUMN company_id INT UNSIGNED NULL AFTER id, ADD KEY idx_lb_company (company_id);
ALTER TABLE leave_requests ADD COLUMN company_id INT UNSIGNED NULL AFTER id, ADD KEY idx_lr_company (company_id, status);
ALTER TABLE employee_documents ADD COLUMN company_id INT UNSIGNED NULL AFTER id, ADD KEY idx_doc_company (company_id);
ALTER TABLE employee_bank_accounts ADD COLUMN company_id INT UNSIGNED NULL AFTER id, ADD KEY idx_bank_company (company_id);
ALTER TABLE employee_salary_assignments ADD COLUMN company_id INT UNSIGNED NULL AFTER id, ADD KEY idx_esa_company (company_id, status);
ALTER TABLE salary_advances ADD COLUMN company_id INT UNSIGNED NULL AFTER id, ADD KEY idx_adv_company (company_id);
ALTER TABLE payroll_adjustments ADD COLUMN company_id INT UNSIGNED NULL AFTER id, ADD KEY idx_adj_company (company_id, payroll_month);
ALTER TABLE payroll_records ADD COLUMN company_id INT UNSIGNED NULL AFTER id, ADD KEY idx_pr_company (company_id, period_month);
ALTER TABLE payslips ADD COLUMN company_id INT UNSIGNED NULL AFTER id, ADD KEY idx_ps_company (company_id, period_month);
ALTER TABLE reimbursements ADD COLUMN company_id INT UNSIGNED NULL AFTER id, ADD KEY idx_reimb_company (company_id, status);
ALTER TABLE tax_declarations ADD COLUMN company_id INT UNSIGNED NULL AFTER id, ADD KEY idx_td_company (company_id, fy_start_year);
ALTER TABLE tax_calculations ADD COLUMN company_id INT UNSIGNED NULL AFTER id, ADD KEY idx_tc_company (company_id);
ALTER TABLE generated_letters ADD COLUMN company_id INT UNSIGNED NULL AFTER id, ADD KEY idx_gl_company (company_id);
ALTER TABLE contractor_payments ADD COLUMN company_id INT UNSIGNED NULL AFTER id, ADD KEY idx_cp_company (company_id, status);

UPDATE attendance_records t JOIN employees e ON e.id = t.employee_id SET t.company_id = e.company_id;
UPDATE attendance_adjustments t JOIN employees e ON e.id = t.employee_id SET t.company_id = e.company_id;
UPDATE leave_balances t JOIN employees e ON e.id = t.employee_id SET t.company_id = e.company_id;
UPDATE leave_requests t JOIN employees e ON e.id = t.employee_id SET t.company_id = e.company_id;
UPDATE employee_documents t JOIN employees e ON e.id = t.employee_id SET t.company_id = e.company_id;
UPDATE employee_bank_accounts t JOIN employees e ON e.id = t.employee_id SET t.company_id = e.company_id;
UPDATE employee_salary_assignments t JOIN employees e ON e.id = t.employee_id SET t.company_id = e.company_id;
UPDATE salary_advances t JOIN employees e ON e.id = t.employee_id SET t.company_id = e.company_id;
UPDATE payroll_adjustments t JOIN employees e ON e.id = t.employee_id SET t.company_id = e.company_id;
UPDATE payroll_records t JOIN employees e ON e.id = t.employee_id SET t.company_id = e.company_id;
UPDATE payslips t JOIN employees e ON e.id = t.employee_id SET t.company_id = e.company_id;
UPDATE reimbursements t JOIN employees e ON e.id = t.employee_id SET t.company_id = e.company_id;
UPDATE tax_declarations t JOIN employees e ON e.id = t.employee_id SET t.company_id = e.company_id;
UPDATE tax_calculations t JOIN employees e ON e.id = t.employee_id SET t.company_id = e.company_id;
UPDATE generated_letters t JOIN employees e ON e.id = t.employee_id SET t.company_id = e.company_id;
UPDATE contractor_payments t JOIN contractors c ON c.id = t.contractor_id SET t.company_id = c.company_id;

CREATE TRIGGER trg_cid_att BEFORE INSERT ON attendance_records FOR EACH ROW SET NEW.company_id = (SELECT company_id FROM employees WHERE id = NEW.employee_id);
CREATE TRIGGER trg_cid_attadj BEFORE INSERT ON attendance_adjustments FOR EACH ROW SET NEW.company_id = (SELECT company_id FROM employees WHERE id = NEW.employee_id);
CREATE TRIGGER trg_cid_lb BEFORE INSERT ON leave_balances FOR EACH ROW SET NEW.company_id = (SELECT company_id FROM employees WHERE id = NEW.employee_id);
CREATE TRIGGER trg_cid_lr BEFORE INSERT ON leave_requests FOR EACH ROW SET NEW.company_id = (SELECT company_id FROM employees WHERE id = NEW.employee_id);
CREATE TRIGGER trg_cid_doc BEFORE INSERT ON employee_documents FOR EACH ROW SET NEW.company_id = (SELECT company_id FROM employees WHERE id = NEW.employee_id);
CREATE TRIGGER trg_cid_bank BEFORE INSERT ON employee_bank_accounts FOR EACH ROW SET NEW.company_id = (SELECT company_id FROM employees WHERE id = NEW.employee_id);
CREATE TRIGGER trg_cid_esa BEFORE INSERT ON employee_salary_assignments FOR EACH ROW SET NEW.company_id = (SELECT company_id FROM employees WHERE id = NEW.employee_id);
CREATE TRIGGER trg_cid_adv BEFORE INSERT ON salary_advances FOR EACH ROW SET NEW.company_id = (SELECT company_id FROM employees WHERE id = NEW.employee_id);
CREATE TRIGGER trg_cid_adj BEFORE INSERT ON payroll_adjustments FOR EACH ROW SET NEW.company_id = (SELECT company_id FROM employees WHERE id = NEW.employee_id);
CREATE TRIGGER trg_cid_pr BEFORE INSERT ON payroll_records FOR EACH ROW SET NEW.company_id = (SELECT company_id FROM employees WHERE id = NEW.employee_id);
CREATE TRIGGER trg_cid_ps BEFORE INSERT ON payslips FOR EACH ROW SET NEW.company_id = (SELECT company_id FROM employees WHERE id = NEW.employee_id);
CREATE TRIGGER trg_cid_reimb BEFORE INSERT ON reimbursements FOR EACH ROW SET NEW.company_id = (SELECT company_id FROM employees WHERE id = NEW.employee_id);
CREATE TRIGGER trg_cid_td BEFORE INSERT ON tax_declarations FOR EACH ROW SET NEW.company_id = (SELECT company_id FROM employees WHERE id = NEW.employee_id);
CREATE TRIGGER trg_cid_tc BEFORE INSERT ON tax_calculations FOR EACH ROW SET NEW.company_id = (SELECT company_id FROM employees WHERE id = NEW.employee_id);
CREATE TRIGGER trg_cid_gl BEFORE INSERT ON generated_letters FOR EACH ROW SET NEW.company_id = (SELECT company_id FROM employees WHERE id = NEW.employee_id);
CREATE TRIGGER trg_cid_cp BEFORE INSERT ON contractor_payments FOR EACH ROW SET NEW.company_id = (SELECT company_id FROM contractors WHERE id = NEW.contractor_id);

-- ---------- per-company role permissions (roles themselves stay global) ----------
ALTER TABLE role_permissions ADD COLUMN company_id INT UNSIGNED NOT NULL DEFAULT 1 FIRST;
ALTER TABLE role_permissions ADD KEY idx_rp_role (role_id, permission_id), ADD KEY idx_rp_perm (permission_id), DROP PRIMARY KEY, ADD PRIMARY KEY (company_id, role_id, permission_id);
ALTER TABLE role_permissions ALTER company_id DROP DEFAULT;
ALTER TABLE role_permissions ADD CONSTRAINT fk_rp_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;

-- =====================================================================
-- Owner Control Center (platform level — never visible to customer companies)
-- =====================================================================
CREATE TABLE owner_accounts (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(190) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  full_name VARCHAR(160) NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  failed_attempts INT NOT NULL DEFAULT 0,
  locked_until DATETIME NULL,
  last_login_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE platform_settings (
  setting_key VARCHAR(100) PRIMARY KEY,
  setting_value LONGTEXT NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE subscription_plans (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(30) NOT NULL UNIQUE,
  name VARCHAR(100) NOT NULL,
  description VARCHAR(500) NULL,
  monthly_price DECIMAL(12,2) NULL,              -- NULL = custom pricing
  annual_price DECIMAL(12,2) NULL,
  is_custom_pricing TINYINT(1) NOT NULL DEFAULT 0,
  employee_limit INT NULL,                       -- NULL = unlimited
  user_limit INT NULL,                           -- admin-type users (HR/Finance/Manager/Admin); NULL = unlimited
  trial_days INT NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  is_public TINYINT(1) NOT NULL DEFAULT 1,
  sort_order INT NOT NULL DEFAULT 100,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE plan_features (
  plan_id INT UNSIGNED NOT NULL,
  feature_key VARCHAR(50) NOT NULL,
  PRIMARY KEY (plan_id, feature_key),
  CONSTRAINT fk_pf_plan FOREIGN KEY (plan_id) REFERENCES subscription_plans(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE promotional_discounts (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(40) NOT NULL UNIQUE,
  description VARCHAR(255) NULL,
  discount_type ENUM('percent','fixed') NOT NULL DEFAULT 'percent',
  value DECIMAL(12,2) NOT NULL,
  plan_id INT UNSIGNED NULL,
  valid_from DATE NULL,
  valid_to DATE NULL,
  max_redemptions INT NULL,
  times_redeemed INT NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_pd_plan FOREIGN KEY (plan_id) REFERENCES subscription_plans(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- One current subscription per company; every change is copied to subscription_history
CREATE TABLE company_subscriptions (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id INT UNSIGNED NOT NULL UNIQUE,
  plan_id INT UNSIGNED NOT NULL,
  billing_cycle ENUM('none','monthly','annual','custom') NOT NULL DEFAULT 'none',
  list_price DECIMAL(12,2) NOT NULL DEFAULT 0,     -- plan price at the time of agreement
  discount_id INT UNSIGNED NULL,
  discount_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
  agreed_price DECIMAL(12,2) NOT NULL DEFAULT 0,   -- price per billing cycle after discount (locked in)
  status ENUM('free','trial','active','past_due','expired','cancelled','suspended') NOT NULL DEFAULT 'free',
  start_date DATE NOT NULL,
  expiry_date DATE NULL,
  renewal_date DATE NULL,
  employee_limit INT NULL,        -- override of plan limit (NULL = use plan)
  user_limit INT NULL,
  notes VARCHAR(500) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_cs_status (status, expiry_date),
  CONSTRAINT fk_csub_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
  CONSTRAINT fk_csub_plan FOREIGN KEY (plan_id) REFERENCES subscription_plans(id),
  CONSTRAINT fk_csub_discount FOREIGN KEY (discount_id) REFERENCES promotional_discounts(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE subscription_history (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id INT UNSIGNED NOT NULL,
  action VARCHAR(40) NOT NULL,
  from_plan_id INT UNSIGNED NULL,
  to_plan_id INT UNSIGNED NULL,
  from_status VARCHAR(20) NULL,
  to_status VARCHAR(20) NULL,
  agreed_price DECIMAL(12,2) NULL,
  billing_cycle VARCHAR(10) NULL,
  start_date DATE NULL,
  expiry_date DATE NULL,
  details LONGTEXT NULL,
  owner_id INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_sh_company (company_id, created_at),
  CONSTRAINT fk_sh_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE subscription_invoices (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  invoice_number VARCHAR(30) NOT NULL UNIQUE,
  company_id INT UNSIGNED NOT NULL,
  plan_id INT UNSIGNED NULL,
  description VARCHAR(255) NOT NULL,
  period_start DATE NULL,
  period_end DATE NULL,
  amount DECIMAL(12,2) NOT NULL,           -- before discount
  discount_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
  net_amount DECIMAL(12,2) NOT NULL,
  paid_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
  status ENUM('pending','partially_paid','paid','cancelled') NOT NULL DEFAULT 'pending',
  issue_date DATE NOT NULL,
  due_date DATE NOT NULL,
  notes VARCHAR(500) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_inv_company (company_id, status),
  KEY idx_inv_due (status, due_date),
  CONSTRAINT fk_inv_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
  CONSTRAINT fk_inv_plan FOREIGN KEY (plan_id) REFERENCES subscription_plans(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE payment_transactions (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  transaction_code VARCHAR(30) NOT NULL UNIQUE,
  company_id INT UNSIGNED NOT NULL,
  invoice_id INT UNSIGNED NULL,
  amount DECIMAL(12,2) NOT NULL,
  payment_date DATE NOT NULL,
  method ENUM('bank_transfer','upi','cash','other','gateway') NOT NULL DEFAULT 'bank_transfer',
  reference VARCHAR(100) NULL,
  status ENUM('success','pending','failed') NOT NULL DEFAULT 'success',
  notes VARCHAR(500) NULL,
  recorded_by INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_pt_company (company_id, payment_date),
  KEY idx_pt_date (status, payment_date),
  CONSTRAINT fk_pt_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
  CONSTRAINT fk_pt_invoice FOREIGN KEY (invoice_id) REFERENCES subscription_invoices(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE payment_refunds (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  payment_id INT UNSIGNED NOT NULL,
  company_id INT UNSIGNED NOT NULL,
  amount DECIMAL(12,2) NOT NULL,
  refund_date DATE NOT NULL,
  reason VARCHAR(500) NOT NULL,
  reference VARCHAR(100) NULL,
  recorded_by INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_ref_company (company_id, refund_date),
  CONSTRAINT fk_ref_payment FOREIGN KEY (payment_id) REFERENCES payment_transactions(id),
  CONSTRAINT fk_ref_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Free access personally granted by the owner. Never generates payments or revenue.
CREATE TABLE sponsored_companies (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id INT UNSIGNED NOT NULL,
  plan_id INT UNSIGNED NOT NULL,                 -- subscription-equivalent plan
  features LONGTEXT NOT NULL,                    -- JSON array of feature keys granted
  employee_limit INT NULL,
  user_limit INT NULL,
  start_date DATE NOT NULL,
  expiry_date DATE NULL,                         -- NULL = lifetime
  monthly_value DECIMAL(12,2) NOT NULL DEFAULT 0, -- commercial value of the access (tracked separately from revenue)
  status ENUM('active','suspended','revoked','expired','converted') NOT NULL DEFAULT 'active',
  note VARCHAR(500) NULL,
  granted_by INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  -- only one non-ended sponsorship per company
  open_company_id INT UNSIGNED AS (IF(status IN ('active','suspended'), company_id, NULL)) STORED,
  UNIQUE KEY uq_sponsor_open (open_company_id),
  KEY idx_sp_company (company_id),
  CONSTRAINT fk_sp_company FOREIGN KEY (company_id) REFERENCES companies(id),  -- no CASCADE: MySQL 8/TiDB forbid it on a generated-column base
  CONSTRAINT fk_sp_plan FOREIGN KEY (plan_id) REFERENCES subscription_plans(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE sponsored_access_history (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  sponsorship_id INT UNSIGNED NOT NULL,
  company_id INT UNSIGNED NOT NULL,
  action VARCHAR(40) NOT NULL,
  details LONGTEXT NULL,
  owner_id INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_sah_company (company_id),
  CONSTRAINT fk_sah_sp FOREIGN KEY (sponsorship_id) REFERENCES sponsored_companies(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE owner_notifications (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  type VARCHAR(40) NOT NULL,
  title VARCHAR(200) NOT NULL,
  message VARCHAR(500) NULL,
  company_id INT UNSIGNED NULL,
  link VARCHAR(255) NULL,
  dedupe_key VARCHAR(120) NULL,
  is_read TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_on_dedupe (dedupe_key),
  KEY idx_on_read (is_read, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE owner_audit_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id INT UNSIGNED NULL,
  owner_email VARCHAR(190) NULL,
  action VARCHAR(60) NOT NULL,
  entity VARCHAR(50) NOT NULL,
  entity_id VARCHAR(60) NULL,
  company_id INT UNSIGNED NULL,
  old_value LONGTEXT NULL,
  new_value LONGTEXT NULL,
  ip_address VARCHAR(64) NULL,
  user_agent VARCHAR(255) NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_oal_entity (entity, created_at),
  KEY idx_oal_company (company_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TRIGGER trg_oal_no_update BEFORE UPDATE ON owner_audit_logs FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_audit_logs is append-only';
CREATE TRIGGER trg_oal_no_delete BEFORE DELETE ON owner_audit_logs FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_audit_logs is append-only';

-- Daily product-usage counters per company (no confidential payroll content)
CREATE TABLE company_usage_analytics (
  company_id INT UNSIGNED NOT NULL,
  activity_date DATE NOT NULL,
  logins INT NOT NULL DEFAULT 0,
  api_requests INT NOT NULL DEFAULT 0,
  employees_added INT NOT NULL DEFAULT 0,
  payroll_runs_completed INT NOT NULL DEFAULT 0,
  payslips_generated INT NOT NULL DEFAULT 0,
  attendance_records INT NOT NULL DEFAULT 0,
  leave_requests INT NOT NULL DEFAULT 0,
  reimbursements_processed INT NOT NULL DEFAULT 0,
  PRIMARY KEY (company_id, activity_date),
  CONSTRAINT fk_cua_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE company_module_usage (
  company_id INT UNSIGNED NOT NULL,
  activity_date DATE NOT NULL,
  module VARCHAR(40) NOT NULL,
  hits INT NOT NULL DEFAULT 0,
  PRIMARY KEY (company_id, activity_date, module),
  CONSTRAINT fk_cmu_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE user_daily_activity (
  user_id INT UNSIGNED NOT NULL,
  activity_date DATE NOT NULL,
  company_id INT UNSIGNED NOT NULL,
  PRIMARY KEY (user_id, activity_date),
  KEY idx_uda_company (company_id, activity_date),
  CONSTRAINT fk_uda_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- default plans (all values editable in the Owner Control Center) ----------
INSERT INTO subscription_plans (code, name, description, monthly_price, annual_price, is_custom_pricing, employee_limit, user_limit, trial_days, sort_order) VALUES
 ('free', 'Free', 'For small companies trying PayOre', 0, 0, 0, 5, 1, 0, 10),
 ('starter', 'Starter', 'Complete HR and monthly payroll for small teams', 499, 4990, 0, 15, 2, 14, 20),
 ('growth', 'Growth', 'Advanced payroll, reimbursements, tax and approvals', 999, 9990, 0, 50, 10, 14, 30),
 ('business_pro', 'Business Pro', 'Analytics, contractors, compliance and audit for growing businesses', 1999, 19990, 0, 150, 25, 14, 40),
 ('enterprise', 'Enterprise', 'Custom limits, onboarding and commercial agreement', NULL, NULL, 1, NULL, NULL, 0, 50);

INSERT INTO plan_features (plan_id, feature_key)
 SELECT p.id, f.k FROM subscription_plans p JOIN (
   SELECT 'employees' k UNION SELECT 'attendance' UNION SELECT 'leave' UNION SELECT 'payroll' UNION SELECT 'payslips'
 ) f WHERE p.code IN ('free','starter','growth','business_pro','enterprise');
INSERT INTO plan_features (plan_id, feature_key)
 SELECT p.id, 'salary_structures' FROM subscription_plans p WHERE p.code IN ('starter','growth','business_pro','enterprise');
INSERT INTO plan_features (plan_id, feature_key)
 SELECT p.id, f.k FROM subscription_plans p JOIN (
   SELECT 'reimbursements' k UNION SELECT 'tax_declarations' UNION SELECT 'advanced_attendance' UNION SELECT 'exports'
   UNION SELECT 'detailed_reports' UNION SELECT 'letters'
 ) f WHERE p.code IN ('growth','business_pro','enterprise');
INSERT INTO plan_features (plan_id, feature_key)
 SELECT p.id, f.k FROM subscription_plans p JOIN (
   SELECT 'contractors' k UNION SELECT 'compliance' UNION SELECT 'audit_logs' UNION SELECT 'advanced_permissions' UNION SELECT 'advanced_analytics'
   UNION SELECT 'priority_support'
 ) f WHERE p.code IN ('business_pro','enterprise');
INSERT INTO plan_features (plan_id, feature_key)
 SELECT p.id, 'custom_onboarding' FROM subscription_plans p WHERE p.code = 'enterprise';

-- existing companies start on the Free plan
INSERT INTO company_subscriptions (company_id, plan_id, billing_cycle, status, start_date)
 SELECT c.id, (SELECT id FROM subscription_plans WHERE code = 'free'), 'none', 'free', DATE(c.created_at) FROM companies c;
INSERT INTO subscription_history (company_id, action, to_plan_id, to_status, start_date, details)
 SELECT c.id, 'migrated', (SELECT id FROM subscription_plans WHERE code = 'free'), 'free', DATE(c.created_at), '{"note":"Existing company moved to Free plan during upgrade"}' FROM companies c;

INSERT INTO platform_settings (setting_key, setting_value) VALUES
 ('registration', '{"allowSelfRegistration":true,"defaultPlanCode":"free","startTrial":false}'),
 ('billing', '{"invoicePrefix":"POINV","paymentTermsDays":7,"gstNote":""}');
