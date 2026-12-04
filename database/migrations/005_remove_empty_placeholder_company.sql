-- Before multi-company support, every install started with a placeholder company #1.
-- Remove it when it was never used (no users, no employees), so fresh installs start clean.
CREATE TEMPORARY TABLE tmp_unused_companies AS
  SELECT c.id FROM companies c
  WHERE c.registration_source = 'migration'
    AND NOT EXISTS (SELECT 1 FROM users u WHERE u.company_id = c.id)
    AND NOT EXISTS (SELECT 1 FROM employees e WHERE e.company_id = c.id);

DELETE ssc FROM salary_structure_components ssc
  JOIN salary_structures s ON s.id = ssc.structure_id
  WHERE s.company_id IN (SELECT id FROM tmp_unused_companies);

DELETE FROM companies WHERE id IN (SELECT id FROM tmp_unused_companies);

DROP TEMPORARY TABLE tmp_unused_companies;
