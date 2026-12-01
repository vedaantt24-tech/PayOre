(() => {
	function addPortalChooser() {
		const loginSection = document.querySelector(".for-login");
		if (!loginSection || document.querySelector(".payore-portal-choice")) return;

		const chooser = document.createElement("section");
		chooser.className = "payore-portal-choice page-card flex flex-col gap-5";
		chooser.setAttribute("aria-labelledby", "payore-portal-title");
		chooser.innerHTML = `
			<div class="page-card-head flex flex-col items-start gap-3 text-left">
				<img class="app-logo" src="/assets/payore/images/payore-logo.jpeg" alt="PayOre">
				<div class="page-card-head-text">
					<h1 id="payore-portal-title">Welcome to PayOre</h1>
					<p>Choose your sign-in area.</p>
				</div>
			</div>
			<button type="button" class="es-button payore-portal-choice__button" data-portal="admin">
				<span class="payore-portal-choice__title">Admin</span>
				<span class="payore-portal-choice__description">HR, payroll, reports and company management</span>
			</button>
			<button type="button" class="es-button payore-portal-choice__button" data-portal="employee">
				<span class="payore-portal-choice__title">Employee</span>
				<span class="payore-portal-choice__description">Attendance, leave and payslips</span>
			</button>`;

		loginSection.parentNode.insertBefore(chooser, loginSection);
		loginSection.hidden = true;

		chooser.addEventListener("click", (event) => {
			const button = event.target.closest("[data-portal]");
			if (!button) return;

			const portal = button.dataset.portal;
			const loginUrl = new URL(window.location.href);
			loginUrl.searchParams.set(
				"redirect-to",
				portal === "admin" ? "/app/payore-dashboard" : "/app/payore-employee-dashboard",
			);
			window.history.replaceState({}, "", loginUrl);

			const title = loginSection.querySelector(".page-card-head-text h4");
			const subtitle = loginSection.querySelector(".page-card-subtitle");
			if (title) title.textContent = portal === "admin" ? "Admin sign in" : "Employee sign in";
			if (subtitle) subtitle.textContent = "Sign in with the account provided by your company.";

			chooser.hidden = true;
			loginSection.hidden = false;
			loginSection.dataset.payorePortal = portal;
		});
	}

	if (document.readyState === "loading") {
		document.addEventListener("DOMContentLoaded", addPortalChooser, { once: true });
	} else {
		addPortalChooser();
	}
})();
