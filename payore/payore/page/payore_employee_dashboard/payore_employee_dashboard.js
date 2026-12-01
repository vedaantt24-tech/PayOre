frappe.pages["payore-employee-dashboard"].on_page_load = function (wrapper) {
	const page = frappe.ui.make_app_page({
		parent: wrapper,
		title: __("My PayOre"),
		single_column: true,
	});

	const $main = $(page.main);
	$main.empty().append(
		$('<section class="payore-dashboard"><p class="text-muted payore-dashboard__status"></p><nav class="payore-dashboard__quick-links"></nav><div class="payore-dashboard__grid"></div><div class="payore-dashboard__payslips"></div></section>'),
	);
	const $status = $main.find(".payore-dashboard__status");
	const $grid = $main.find(".payore-dashboard__grid");
	const $quickLinks = $main.find(".payore-dashboard__quick-links");
	const $payslips = $main.find(".payore-dashboard__payslips");
	const quickLinks = [
		[__("Apply for leave"), "/app/leave-application/new-leave-application-1"],
		[__("Submit an expense"), "/app/expense-claim/new-expense-claim-1"],
		[__("Tax regime and declarations"), "/app/tax-regime-selector"],
	];
	for (const [label, href] of quickLinks) {
		$quickLinks.append($('<a class="payore-dashboard__quick-link"></a>').attr("href", href).text(label));
	}
	$status.text(__("Loading your attendance and payslips…"));

	frappe.call("payore.api.employee.get_employee_dashboard").then((response) => {
		const data = response.message;
		const cards = [
			[__("Present this month"), data.attendance.Present],
			[__("Absent this month"), data.attendance.Absent],
			[__("Leave days this month"), data.attendance["On Leave"]],
			[__("Work from home"), data.attendance["Work From Home"]],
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

		$status.text(__("Attendance from {0} through {1}.", [data.period_start, data.period_end]));
		$payslips.empty().append($('<h3 class="payore-dashboard__section-title"></h3>').text(__("My recent payslips")));
		if (!data.payslips.length) {
			$payslips.append($('<p class="text-muted"></p>').text(__("No submitted payslips are available yet.")));
			return;
		}

		const $list = $('<div class="payore-dashboard__payslips-list"></div>');
		for (const slip of data.payslips) {
			const $row = $('<a class="payore-dashboard__payslip" target="_self"></a>');
			$row.attr("href", `/app/salary-slip/${encodeURIComponent(slip.name)}`);
			$row.append($('<span class="payore-dashboard__payslip-period"></span>').text(`${slip.start_date} – ${slip.end_date}`));
			$row.append($('<strong class="payore-dashboard__payslip-amount"></strong>').text(format_currency(slip.net_pay)));
			$list.append($row);
		}
		$payslips.append($list);
	}).catch(() => {
		$status.text(__("Could not load your records. Confirm your employee account is linked and contact HR if needed."));
	});
};
