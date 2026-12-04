-- Employees skipped during a payroll calculation (e.g. no salary assigned), shown in the run preview
ALTER TABLE payroll_runs ADD COLUMN skipped_json LONGTEXT NULL AFTER notes;
