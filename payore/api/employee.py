from __future__ import annotations

import frappe
from frappe.utils import getdate, nowdate

EMPLOYEE_ROLES = {"Employee", "Employee Self Service"}


def _require_employee_role() -> None:
	if not EMPLOYEE_ROLES.intersection(frappe.get_roles()):
		frappe.throw("Employee access is required.", frappe.PermissionError)


@frappe.whitelist()
def get_employee_dashboard() -> dict:
	"""Return only the signed-in employee's attendance and submitted payslips."""
	_require_employee_role()
	user = frappe.session.user

	employees = frappe.get_list(
		"Employee",
		filters={"user_id": user, "status": "Active"},
		fields=["name", "employee_name"],
		page_length=2,
	)
	if len(employees) != 1:
		frappe.throw("Your user account is not linked to one active employee record. Contact HR.", frappe.PermissionError)

	employee = employees[0]
	today = getdate(nowdate())
	month_start = today.replace(day=1)
	attendance = frappe.get_list(
		"Attendance",
		filters={
			"employee": employee.name,
			"attendance_date": ["between", [month_start, today]],
			"docstatus": 1,
		},
		fields=["status"],
		page_length=1000,
	)
	payslips = frappe.get_list(
		"Salary Slip",
		filters={"employee": employee.name, "docstatus": 1},
		fields=["name", "start_date", "end_date", "net_pay"],
		order_by="start_date desc",
		page_length=6,
	)

	status_counts = {"Present": 0, "Absent": 0, "Half Day": 0, "On Leave": 0, "Work From Home": 0}
	for row in attendance:
		if row.status in status_counts:
			status_counts[row.status] += 1

	return {
		"employee_name": employee.employee_name,
		"period_start": str(month_start),
		"period_end": str(today),
		"attendance": status_counts,
		"payslips": payslips,
	}
