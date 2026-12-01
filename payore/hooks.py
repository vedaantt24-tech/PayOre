app_name = "payore"
app_title = "PayOre"
app_publisher = "PayOre"
app_description = "Single-business HR and payroll extensions for PayOre"
app_email = ""
required_apps = ["frappe/hrms", "frappe/india_payroll"]
app_logo_url = "/assets/payore/images/payore-logo.jpeg"

app_include_css = "/assets/payore/css/payore.css"
app_include_js = "/assets/payore/js/payore_language_filter.js"
web_include_css = "/assets/payore/css/payore.css"
web_include_js = ["/assets/payore/js/payore_portal_login.js"]

home_page = "login"
get_website_user_home_page = "payore.api.portals.get_website_user_home_page"

add_to_apps_screen = [
	{
		"name": "payore",
		"logo": "/assets/payore/images/payore-logo.jpeg",
		"title": "PayOre",
		"route": "/app/payore-dashboard",
		"sequence_id": 35,
		"has_permission": "payore.api.dashboard.has_dashboard_access",
	}
]
