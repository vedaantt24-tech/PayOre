frappe.pages["payore-dashboard"].on_page_load = function (wrapper) {
	const page = frappe.ui.make_app_page({
		parent: wrapper,
		title: __("PayOre Admin"),
		single_column: true,
	});
	if (frappe.model.can_create("Payroll Entry")) {
		page.set_primary_action(
			__("Prepare Monthly Draft"),
			() => {
				frappe.call("payore.api.dashboard.create_current_month_payroll_draft").then((response) => {
					const result = response.message;
					if (!result.ready) {
						frappe.msgprint({
							title: __("Payroll setup incomplete"),
							message: result.missing.join("<br>"),
						});
						return;
					}
					frappe.set_route("Form", "Payroll Entry", result.name);
				});
			},
			"octicon octicon-play",
		);
	}

	const $main = $(page.main);
	$main.empty().append(
		$('<section class="payore-dashboard"><p class="text-muted payore-dashboard__status"></p><p class="payore-dashboard__readiness"></p><div class="payore-dashboard__grid"></div><h3 class="payore-dashboard__section-title"></h3><nav class="payore-dashboard__quick-links"></nav></section>'),
	);
	const $status = $main.find(".payore-dashboard__status");
	const $readiness = $main.find(".payore-dashboard__readiness");
	const $grid = $main.find(".payore-dashboard__grid");
	const $quickLinks = $main.find(".payore-dashboard__quick-links");
	$main.find(".payore-dashboard__section-title").text(__("HR and payroll workspace"));
	const links = [
		[__("Employee directory"), "/app/employee", "Employee"],
		[__("Attendance"), "/app/attendance", "Attendance"],
		[__("Leave approvals"), "/app/leave-application", "Leave Application"],
		[__("Payroll runs"), "/app/payroll-entry", "Payroll Entry"],
		[__("Salary structures"), "/app/salary-structure", "Salary Structure"],
		[__("Salary assignments"), "/app/salary-structure-assignment", "Salary Structure Assignment"],
		[__("Salary slips"), "/app/salary-slip", "Salary Slip"],
		[__("Salary register"), "/app/query-report/Salary%20Register", "Salary Slip", true],
		[__("Expense claims"), "/app/expense-claim", "Expense Claim"],
	];
	for (const [label, href, doctype, report] of links) {
		const allowed = report ? frappe.model.can_get_report(doctype) : frappe.model.can_read(doctype);
		if (!allowed) continue;
		$quickLinks.append($('<a class="payore-dashboard__quick-link"></a>').attr("href", href).text(label));
	}
	$status.text(__("Loading live HR and payroll data…"));

	frappe.call("payore.api.dashboard.get_admin_summary").then((response) => {
		const data = response.message;
		const cards = [
			[__("Active employees"), data.access.employees ? data.active_employees : __("Restricted")],
			[__("Employees on leave today"), data.access.attendance ? data.employees_on_leave_today : __("Restricted")],
			[__("Pending leave requests"), data.access.leave ? data.pending_leave_requests : __("Restricted")],
			[__("Submitted salary slips"), data.access.payroll ? data.submitted_salary_slips : __("Restricted")],
			[
				__("Employees missing salary assignment"),
				data.access.employees && data.access.salary_assignments
					? data.employees_missing_salary_assignment
					: __("Restricted"),
			],
			[__("Gross payroll"), data.access.payroll ? format_currency(data.gross_pay_total) : __("Restricted")],
			[__("Net payroll"), data.access.payroll ? format_currency(data.net_pay_total) : __("Restricted")],
		];

		$grid.empty();
		for (const [label, value] of cards) {
			const $card = $(
				'<article class="payore-dashboard__card"><div class="payore-dashboard__label"></div><div class="payore-dashboard__value"></div></article>',
			);
			$card.find(".payore-dashboard__label").text(label);
			$card.find(".payore-dashboard__value").text(value);
			$grid.append($card);
		}

		if (data.access.attendance) {
			$status.text(
				__("Attendance today: Present {0}, Absent {1}, Half Day {2}, Work From Home {3}.", [
				data.attendance_today.Present,
				data.attendance_today.Absent,
				data.attendance_today["Half Day"],
				data.attendance_today["Work From Home"],
				]),
			);
		} else {
			$status.text(__("Attendance details are limited by your account permissions."));
		}
		if (!data.access.employees || !data.access.salary_assignments) {
			$readiness.text(__("Payroll readiness is limited by your account permissions."));
		} else if (data.employees_missing_salary_assignment > 0) {
			$readiness.text(
				__("{0} active employees need a salary assignment before they can be included in payroll.", [
					data.employees_missing_salary_assignment,
				]),
			);
		} else {
			$readiness.text(__("Every visible active employee has a current salary assignment."));
		}
	}).catch(() => {
		$status.text(__("Could not load the dashboard. Check your role access and try again."));
	});
};
