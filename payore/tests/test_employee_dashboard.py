from unittest.mock import patch

import frappe
from frappe.tests.utils import FrappeTestCase

from payore.api.employee import get_employee_dashboard
from payore.api.portals import get_website_user_home_page


class TestPayOrePortals(FrappeTestCase):
	@patch("payore.api.portals.frappe.get_roles", return_value=["Employee", "Payroll Manager"])
	def test_admin_access_takes_priority_for_users_with_both_roles(self, get_roles):
		self.assertEqual(get_website_user_home_page("person@example.com"), "app/payore-dashboard")

	@patch("payore.api.portals.frappe.get_roles", return_value=["Employee"])
	def test_employee_lands_on_employee_dashboard(self, get_roles):
		self.assertEqual(
			get_website_user_home_page("person@example.com"), "app/payore-employee-dashboard"
		)

	@patch("payore.api.employee.frappe.get_roles", return_value=["Employee"])
	@patch("payore.api.employee.frappe.get_list")
	@patch("payore.api.employee.frappe.session", frappe._dict(user="person@example.com"))
	@patch("payore.api.employee.nowdate", return_value="2026-11-30")
	def test_employee_dashboard_limits_queries_to_linked_employee(self, nowdate, get_list, get_roles):
		get_list.side_effect = [
			[frappe._dict(name="EMP-0001", employee_name="Example Employee")],
			[frappe._dict(status="Present")],
			[
				frappe._dict(
					name="SAL-SLIP-0001",
					start_date="2026-11-01",
					end_date="2026-11-30",
					net_pay=42000,
				)
			],
		]

		result = get_employee_dashboard()

		self.assertEqual(result["employee_name"], "Example Employee")
		self.assertEqual(result["attendance"]["Present"], 1)
		self.assertEqual(
			get_list.call_args_list[0].kwargs["filters"],
			{"user_id": "person@example.com", "status": "Active"},
		)
		self.assertEqual(get_list.call_args_list[1].kwargs["filters"]["employee"], "EMP-0001")
		self.assertEqual(get_list.call_args_list[2].kwargs["filters"]["employee"], "EMP-0001")

	@patch("payore.api.employee.frappe.get_roles", return_value=["Employee"])
	@patch("payore.api.employee.frappe.get_list", return_value=[])
	def test_employee_without_linked_record_is_denied(self, get_list, get_roles):
		with self.assertRaises(frappe.PermissionError):
			get_employee_dashboard()
