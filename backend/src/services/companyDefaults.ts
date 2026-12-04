/** Default data created for every new customer company (mirrors migration 002). */
export const ROLE_DEFAULTS: Record<string, string[] | '*'> = {
  "super_admin": "*",
  "hr_admin": [
    "dashboard.company",
    "employees.view",
    "employees.manage",
    "employees.sensitive",
    "employees.exit",
    "documents.manage",
    "attendance.view_all",
    "attendance.manage",
    "leave.view_all",
    "leave.manage",
    "leave.approve_hr",
    "letters.manage",
    "reports.view",
    "approvals.view_all",
    "team.manage",
    "payslips.view_all",
    "tax.manage"
  ],
  "finance_admin": [
    "dashboard.company",
    "employees.view",
    "employees.sensitive",
    "payroll.view",
    "payroll.process",
    "payroll.approve",
    "payroll.finalize",
    "payroll.payments",
    "salary.view",
    "salary.manage",
    "salary.approve",
    "reimbursements.view_all",
    "reimbursements.approve_finance",
    "payslips.view_all",
    "payslips.regenerate",
    "tax.manage",
    "compliance.manage",
    "contractors.manage",
    "reports.view",
    "reports.financial",
    "approvals.view_all",
    "team.manage"
  ],
  "manager": [
    "team.manage"
  ],
  "employee": []
};

export const LETTER_TEMPLATES: { code: string; name: string; subject: string; body: string }[] = [
  {
    "code": "offer",
    "name": "Offer Letter",
    "subject": "Offer of Employment",
    "body": "Dear {{employee_name}},\\n\\nWe are pleased to offer you the position of {{designation}} in the {{department}} department at {{company_name}}.\\n\\nYour proposed date of joining is {{date_of_joining}}. Your annual Cost to Company (CTC) will be ₹{{annual_ctc}} ({{annual_ctc_words}}). A detailed salary breakup will be shared with you on joining.\\n\\nThis offer is subject to verification of your documents and background. Please sign and return a copy of this letter as a token of your acceptance.\\n\\nWe look forward to welcoming you to the team."
  },
  {
    "code": "appointment",
    "name": "Appointment Letter",
    "subject": "Letter of Appointment",
    "body": "Dear {{employee_name}},\\n\\nFurther to your acceptance of our offer, we are pleased to appoint you as {{designation}} in the {{department}} department with effect from {{date_of_joining}}. Your employee ID is {{employee_code}} and you will report to {{manager_name}}.\\n\\nYour annual CTC is ₹{{annual_ctc}}. Your employment will be governed by the policies of {{company_name}} as amended from time to time.\\n\\nWe wish you a rewarding career with us."
  },
  {
    "code": "confirmation",
    "name": "Employment Confirmation Letter",
    "subject": "Confirmation of Employment",
    "body": "Dear {{employee_name}},\\n\\nWe are pleased to inform you that, on successful completion of your probation period, your employment as {{designation}} with {{company_name}} is confirmed with effect from {{effective_date}}.\\n\\nAll other terms and conditions of your employment remain unchanged.\\n\\nCongratulations and best wishes."
  },
  {
    "code": "salary_revision",
    "name": "Salary Revision Letter",
    "subject": "Revision of Compensation",
    "body": "Dear {{employee_name}},\\n\\nIn recognition of your contribution, we are pleased to revise your annual Cost to Company to ₹{{annual_ctc}} ({{annual_ctc_words}}) with effect from {{effective_date}}.\\n\\nAll other terms of your employment remain unchanged. We look forward to your continued contribution to {{company_name}}."
  },
  {
    "code": "experience",
    "name": "Experience Letter",
    "subject": "Experience Certificate",
    "body": "To Whomsoever It May Concern\\n\\nThis is to certify that {{employee_name}} (Employee ID {{employee_code}}) was employed with {{company_name}} from {{date_of_joining}} to {{exit_date}}. At the time of leaving, {{first_name}} held the position of {{designation}} in the {{department}} department.\\n\\nDuring this tenure we found {{first_name}} to be sincere and hardworking. We wish {{first_name}} every success in future endeavours."
  },
  {
    "code": "relieving",
    "name": "Relieving Letter",
    "subject": "Relieving Letter",
    "body": "Dear {{employee_name}},\\n\\nThis is with reference to your resignation. We confirm that you have been relieved from your duties as {{designation}} at {{company_name}} with effect from the close of working hours on {{exit_date}}.\\n\\nWe confirm that your full and final settlement will be processed as per company policy. We thank you for your contributions and wish you the very best."
  },
  {
    "code": "verification",
    "name": "Employment Verification Letter",
    "subject": "Employment Verification",
    "body": "To Whomsoever It May Concern\\n\\nThis is to confirm that {{employee_name}} (Employee ID {{employee_code}}) is employed with {{company_name}} as {{designation}} in the {{department}} department since {{date_of_joining}}.\\n\\nThis letter is issued on the request of the employee for verification purposes as of {{today}}."
  }
];

export const SALARY_COMPONENTS = [
  { code: 'BASIC', name: 'Basic Salary', type: 'earning', calc_type: 'percent_of_ctc', default_value: 50, is_taxable: 1, is_prorated: 1, is_pf_wage: 1, is_system: 1, sort_order: 10, inStructure: true },
  { code: 'HRA', name: 'House Rent Allowance', type: 'earning', calc_type: 'percent_of_basic', default_value: 40, is_taxable: 1, is_prorated: 1, is_pf_wage: 0, is_system: 0, sort_order: 20, inStructure: true },
  { code: 'CONV', name: 'Conveyance Allowance', type: 'earning', calc_type: 'fixed', default_value: 1600, is_taxable: 1, is_prorated: 1, is_pf_wage: 0, is_system: 0, sort_order: 30, inStructure: true },
  { code: 'SPECIAL', name: 'Special Allowance', type: 'earning', calc_type: 'balancing', default_value: 0, is_taxable: 1, is_prorated: 1, is_pf_wage: 0, is_system: 0, sort_order: 90, inStructure: true },
  { code: 'MEDICAL', name: 'Medical Allowance', type: 'earning', calc_type: 'fixed', default_value: 1250, is_taxable: 1, is_prorated: 1, is_pf_wage: 0, is_system: 0, sort_order: 40, inStructure: false },
  { code: 'LWF', name: 'Labour Welfare Fund', type: 'deduction', calc_type: 'fixed', default_value: 0, is_taxable: 0, is_prorated: 0, is_pf_wage: 0, is_system: 0, sort_order: 200, inStructure: false },
] as const;

export const LEAVE_TYPES = [
  ['CL', 'Casual Leave', 1, 12, 'annual', 0, 0, 0, 0],
  ['SL', 'Sick Leave', 1, 12, 'annual', 0, 0, 0, 0],
  ['EL', 'Earned Leave', 1, 15, 'monthly', 1, 30, 1, 0],
  ['PL', 'Privilege Leave', 1, 0, 'none', 0, 0, 1, 0],
  ['LOP', 'Unpaid Leave (Loss of Pay)', 0, 0, 'none', 0, 0, 0, 1],
] as const;
