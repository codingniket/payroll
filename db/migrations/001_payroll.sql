CREATE TABLE employees (
  employee_code text PRIMARY KEY CHECK (length(trim(employee_code)) > 0),
  name text NOT NULL CHECK (length(trim(name)) > 0),
  salary numeric NOT NULL CHECK (salary >= 0 AND salary < 1000000000),
  shift_hours smallint NOT NULL CHECK (shift_hours IN (8, 10, 12)),
  display_order integer NOT NULL CHECK (display_order >= 0)
);
CREATE TABLE payroll_state (
  id smallint PRIMARY KEY CHECK (id = 1),
  job jsonb,
  storage_revision bigint NOT NULL DEFAULT 0,
  CHECK (job IS NULL OR (jsonb_typeof(job) = 'object' AND job ? 'jobId' AND job ? 'revision' AND job ? 'employees'))
);
INSERT INTO payroll_state (id) VALUES (1);
