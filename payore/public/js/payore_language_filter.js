// Keep Urdu out of PayOre's language selectors while leaving Frappe's
// translation files untouched. This filters the boot language list used by
// the setup wizard, user preferences, and other Desk language controls.
(() => {
	const languageDictionary = window.frappe?.boot?.lang_dict;
	if (!languageDictionary) return;

	for (const [label, code] of Object.entries(languageDictionary)) {
		const normalizedLabel = String(label).trim().toLowerCase();
		const normalizedCode = String(code).trim().toLowerCase();
		if (normalizedLabel === "urdu" || normalizedCode === "ur" || normalizedCode.startsWith("ur-")) {
			delete languageDictionary[label];
		}
	}

	// Frappe builds and caches its sorted dropdown list from lang_dict.
	window.frappe.languages = null;
})();
