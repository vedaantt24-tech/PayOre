from __future__ import annotations

import frappe

ADMIN_ROLES = {
	"System Manager",
	"HR Manager",
	"Payroll Manager",
	"Finance Manager",
	"Accounts Manager",
}
EMPLOYEE_ROLES = {"Employee", "Employee Self Service"}


def get_website_user_home_page(user: str) -> str | None:
	"""Send authenticated users to the portal their Frappe roles permit."""
	if not user or user == "Guest":
		return None

	roles = set(frappe.get_roles(user))
	if roles & ADMIN_ROLES:
		return "app/payore-dashboard"
	if roles & EMPLOYEE_ROLES:
		return "app/payore-employee-dashboard"

	user_type = frappe.db.get_value("User", user, "user_type")
	return "desk" if user_type == "System User" else None
