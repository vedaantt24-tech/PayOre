frappe.pages["payore-dashboard"].on_page_load = function (wrapper) {
	const page = frappe.ui.make_app_page({
		parent: wrapper,
		title: __("PayOre Overview"),
		single_column: true,
	});

	const $main = $(page.main);
	$main.empty().append(
		$(
			'<section class="payore-dashboard"><p class="text-muted payore-dashboard__status"></p><div class="payore-dashboard__grid"></div></section>',
		),
	);
	const $status = $main.find(".payore-dashboard__status");
	const $grid = $main.find(".payore-dashboard__grid");
	$status.text(__("Loading live HR and payroll data…"));

	frappe.call("payore.api.dashboard.get_admin_summary").then((response) => {
		const data = response.message;
		const cards = [
			[__("Active employees"), data.active_employees],
			[__("Employees on leave today"), data.employees_on_leave_today],
			[__("Pending leave requests"), data.pending_leave_requests],
			[__("Submitted salary slips"), data.submitted_salary_slips],
			[__("Gross payroll"), format_currency(data.gross_pay_total)],
			[__("Net payroll"), format_currency(data.net_pay_total)],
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

		$status.text(
			__("Attendance today: Present {0}, Absent {1}, Half Day {2}, Work From Home {3}.", [
				data.attendance_today.Present,
				data.attendance_today.Absent,
				data.attendance_today["Half Day"],
				data.attendance_today["Work From Home"],
			]),
		);
	}).catch(() => {
		$status.text(__("Could not load the dashboard. Check your role access and try again."));
	});
};
