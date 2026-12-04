-- Before multi-company support, every install started with a placeholder company #1.
-- Remove it when it was never used (no users, no employees), so fresh installs start clean.
-- (Written without temporary tables so it also runs on hosted MySQL that requires primary keys.)
DELETE ssc FROM salary_structure_components ssc
  JOIN salary_structures s ON s.id = ssc.structure_id
  JOIN companies c ON c.id = s.company_id
  WHERE c.registration_source = 'migration'
    AND NOT EXISTS (SELECT 1 FROM users u WHERE u.company_id = c.id)
    AND NOT EXISTS (SELECT 1 FROM employees e WHERE e.company_id = c.id);

DELETE FROM companies
  WHERE registration_source = 'migration'
    AND NOT EXISTS (SELECT 1 FROM users u WHERE u.company_id = companies.id)
    AND NOT EXISTS (SELECT 1 FROM employees e WHERE e.company_id = companies.id);
