from __future__ import annotations

from datetime import date, timedelta
from typing import Any

import frappe
from frappe.utils import flt, getdate, nowdate

_DASHBOARD_ROLES = {
	"System Manager",
	"HR Manager",
	"Payroll Manager",
	"Finance Manager",
	"Accounts Manager",
}
_READ_DOCTYPES = (
	"Employee",
	"Leave Application",
	"Attendance",
	"Salary Slip",
	"Salary Structure Assignment",
)
_PAGE_SIZE = 1000


def has_dashboard_access() -> bool:
	"""Return whether the current user has an HR/payroll dashboard role."""
	return bool(_DASHBOARD_ROLES.intersection(frappe.get_roles()))


def _require_dashboard_access() -> None:
	if not has_dashboard_access():
		frappe.throw("You are not permitted to view the PayOre dashboard.", frappe.PermissionError)


def _get_all(doctype: str, filters: dict, fields: list[str]) -> list[dict[str, Any]]:
	"""Fetch all permitted rows in bounded pages; get_list applies user permissions."""
	rows = []
	start = 0
	while True:
		page = frappe.get_list(
			doctype,
			filters=filters,
			fields=fields,
			start=start,
			page_length=_PAGE_SIZE,
		)
		rows.extend(page)
		if len(page) < _PAGE_SIZE:
			return rows
		start += _PAGE_SIZE


def _period(period_start: str | None, period_end: str | None) -> tuple[date, date]:
	if period_start and period_end:
		start = getdate(period_start)
		end = getdate(period_end)
	elif period_start or period_end:
		frappe.throw("Provide both period start and period end.", frappe.ValidationError)
	else:
		today = getdate(nowdate())
		start = today.replace(day=1)
		end = (start.replace(day=28) + timedelta(days=4)).replace(day=1) - timedelta(days=1)

	if start > end:
		frappe.throw("Period start must be on or before period end.", frappe.ValidationError)
	return start, end


@frappe.whitelist()
def get_admin_summary(period_start: str | None = None, period_end: str | None = None) -> dict:
	"""Return real, permission-filtered HR/payroll summary data for HR admins."""
	_require_dashboard_access()
	start, end = _period(period_start, period_end)
	today = nowdate()
	access = {
		doctype: bool(frappe.has_permission(doctype, "read")) for doctype in _READ_DOCTYPES
	}
	active_employees = (
		_get_all("Employee", {"status": "Active"}, ["name"]) if access["Employee"] else []
	)
	pending_leave = (
		_get_all("Leave Application", {"status": "Open", "docstatus": 0}, ["name"])
		if access["Leave Application"]
		else []
	)
	today_attendance = (
		_get_all("Attendance", {"attendance_date": today, "docstatus": 1}, ["status"])
		if access["Attendance"]
		else []
	)
	salary_slips = (
		_get_all(
			"Salary Slip",
			{
				"docstatus": 1,
				"start_date": [">=", start],
				"end_date": ["<=", end],
			},
			["gross_pay", "net_pay"],
		)
		if access["Salary Slip"]
		else []
	)
	salary_assignments = (
		_get_all(
			"Salary Structure Assignment",
			{"docstatus": 1, "from_date": ["<=", today]},
			["employee"],
		)
		if access["Salary Structure Assignment"]
		else []
	)
	assigned_employee_ids = {row.employee for row in salary_assignments}
	missing_salary_assignment_count = (
		sum(1 for employee in active_employees if employee.name not in assigned_employee_ids)
		if access["Employee"] and access["Salary Structure Assignment"]
		else None
	)

	attendance_counts = {
		status: sum(1 for row in today_attendance if row.status == status)
		for status in ("Present", "Absent", "On Leave", "Half Day", "Work From Home")
	}

	return {
		"period_start": str(start),
		"period_end": str(end),
		"access": {
			"employees": access["Employee"],
			"leave": access["Leave Application"],
			"attendance": access["Attendance"],
			"payroll": access["Salary Slip"],
			"salary_assignments": access["Salary Structure Assignment"],
		},
		"active_employees": len(active_employees),
		"pending_leave_requests": len(pending_leave),
		"attendance_today": attendance_counts,
		"employees_on_leave_today": attendance_counts["On Leave"],
		"submitted_salary_slips": len(salary_slips),
		"gross_pay_total": round(sum(flt(row.gross_pay) for row in salary_slips), 2),
		"net_pay_total": round(sum(flt(row.net_pay) for row in salary_slips), 2),
		"employees_missing_salary_assignment": missing_salary_assignment_count,
	}
