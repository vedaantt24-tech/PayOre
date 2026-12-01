from unittest.mock import patch

import frappe
from frappe.tests.utils import FrappeTestCase

from payore.api.dashboard import create_current_month_payroll_draft, get_admin_summary


class TestPayOreDashboard(FrappeTestCase):
	@patch("payore.api.dashboard.frappe.has_permission", return_value=True)
	@patch("payore.api.dashboard.frappe.get_roles", return_value=["HR Manager"])
	@patch("payore.api.dashboard.frappe.get_list")
	@patch("payore.api.dashboard.nowdate", return_value="2026-11-30")
	def test_summary_uses_live_records_and_sums_submitted_slips(
		self, nowdate, get_list, get_roles, has_permission
	):
		rows_by_doctype = {
			"Employee": [frappe._dict(name="EMP-0001"), frappe._dict(name="EMP-0002")],
			"Leave Application": [frappe._dict(name="HR-LAP-0001")],
			"Attendance": [
				frappe._dict(status="Present"),
				frappe._dict(status="On Leave"),
				frappe._dict(status="Half Day"),
			],
			"Salary Slip": [
				frappe._dict(gross_pay=50000, net_pay=45000),
				frappe._dict(gross_pay=60000, net_pay=54000),
			],
			"Salary Structure Assignment": [frappe._dict(employee="EMP-0001")],
		}
		get_list.side_effect = lambda doctype, **kwargs: rows_by_doctype[doctype]

		result = get_admin_summary("2026-11-01", "2026-11-30")

		self.assertEqual(result["active_employees"], 2)
		self.assertEqual(result["pending_leave_requests"], 1)
		self.assertEqual(result["employees_on_leave_today"], 1)
		self.assertEqual(result["submitted_salary_slips"], 2)
		self.assertEqual(result["gross_pay_total"], 110000)
		self.assertEqual(result["net_pay_total"], 99000)
		self.assertEqual(result["employees_missing_salary_assignment"], 1)
		self.assertEqual(
			result["access"],
			{
				"employees": True,
				"leave": True,
				"attendance": True,
				"payroll": True,
				"salary_assignments": True,
			},
		)
		self.assertEqual(get_list.call_count, 5)

	@patch(
		"payore.api.dashboard.frappe.has_permission",
		side_effect=lambda doctype, permission: doctype == "Salary Slip",
	)
	@patch("payore.api.dashboard.frappe.get_roles", return_value=["Finance Manager"])
	@patch("payore.api.dashboard._get_all")
	@patch("payore.api.dashboard.nowdate", return_value="2026-11-30")
	def test_finance_dashboard_reads_only_salary_slips_allowed_to_the_user(
		self, nowdate, get_all, get_roles, has_permission
	):
		get_all.return_value = [frappe._dict(gross_pay=50000, net_pay=45000)]

		result = get_admin_summary("2026-11-01", "2026-11-30")

		self.assertEqual(
			result["access"],
			{
				"employees": False,
				"leave": False,
				"attendance": False,
				"payroll": True,
				"salary_assignments": False,
			},
		)
		self.assertEqual(result["active_employees"], 0)
		self.assertEqual(result["gross_pay_total"], 50000)
		self.assertEqual(get_all.call_count, 1)
		self.assertEqual(get_all.call_args.args[0], "Salary Slip")

	@patch("payore.api.dashboard.frappe.get_roles", return_value=["Employee"])
	def test_employee_role_cannot_read_admin_dashboard(self, get_roles):
		with self.assertRaises(frappe.PermissionError):
			get_admin_summary("2026-11-01", "2026-11-30")

	def test_monthly_payroll_action_creates_only_a_draft_from_company_defaults(self):
		with (
			patch("payore.api.dashboard._require_dashboard_access"),
			patch("payore.api.dashboard.frappe.has_permission", return_value=True),
			patch("payore.api.dashboard.frappe.defaults.get_user_default", return_value="Example Co"),
			patch(
				"payore.api.dashboard._get_company_payroll_defaults",
				return_value=frappe._dict(
					default_currency="INR",
					cost_center="Main - EX",
					default_payroll_payable_account="Payroll Payable - EX",
				),
			),
			patch("payore.api.dashboard.frappe.get_list", return_value=[]),
			patch("payore.api.dashboard._insert_payroll_draft", return_value="HR-PRUN-0001") as insert_draft,
			patch("payore.api.dashboard.nowdate", return_value="2026-12-01"),
		):
			result = create_current_month_payroll_draft()

		self.assertTrue(result["ready"])
		self.assertTrue(result["created"])
		self.assertEqual(result["start_date"], "2026-12-01")
		self.assertEqual(result["end_date"], "2026-12-31")
		values = insert_draft.call_args.args[0]
		self.assertEqual(values["doctype"], "Payroll Entry")
		self.assertEqual(values["payroll_payable_account"], "Payroll Payable - EX")

	def test_monthly_payroll_action_reports_missing_company_defaults(self):
		with (
			patch("payore.api.dashboard._require_dashboard_access"),
			patch("payore.api.dashboard.frappe.has_permission", return_value=True),
			patch("payore.api.dashboard.frappe.defaults.get_user_default", return_value="Example Co"),
			patch(
				"payore.api.dashboard._get_company_payroll_defaults",
				return_value=frappe._dict(default_currency="INR", cost_center=None, default_payroll_payable_account=None),
			),
			patch("payore.api.dashboard._insert_payroll_draft") as insert_draft,
		):
			result = create_current_month_payroll_draft()

		self.assertFalse(result["ready"])
		self.assertEqual(len(result["missing"]), 2)
		insert_draft.assert_not_called()
