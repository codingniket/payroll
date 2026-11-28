# New Payroll

Payday Ledger is now a single Next.js application. The former `backend/` Flask service and `frontend/` application have been replaced by route handlers and server-side TypeScript at the repository root. No login or authentication is included, as requested for personal use.

## Run

```powershell
npm.cmd ci
npm.cmd run dev
```

Open `http://localhost:3000`. Development and production startup both use port 3000.

Run these commands from the repository root. Python and a separate API server are no longer required. For production, run `npm.cmd run build` followed by `npm.cmd start`.

## Neon database

Employee records and the active payroll are stored in Neon Postgres. The app never reads local JSON at runtime and never falls back to files if the database is unavailable. No authentication is included, as requested for personal use.

Set the private server variable DATABASE_URL in .env.local (see .env.example). Keep connection strings out of NEXT_PUBLIC_ variables, logs, screenshots, and Git. The existing neon.ts policy is retained for Neon CLI workflows; it does not authenticate the application or supply a connection automatically.

Run from the repository root:

```powershell
npm.cmd run db:migrate
npm.cmd run db:import -- --dry-run
npm.cmd run db:import
```

The explicit import reads data/employee.json and, when present, a valid Next.js data/data.json job. It validates records before writing, imports missing employees in file order, skips identical records, stops on conflicting records or payroll, and verifies saved values in the same transaction. Use --directory=PATH to import a different backup folder. Files are preserved. Startup never imports records automatically. If there is no active job file, start a new payroll through upload.

Migrations are versioned SQL under db/migrations with checksums. Run migrations deliberately before starting an updated app; startup and builds do not alter database schema. Missing DATABASE_URL or unavailable database returns a safe 503 message.

Employees have unique codes, nonnegative salaries, supported shift constraints, and explicit display order. One singleton payroll-state row holds the active job as JSONB and a storage revision. Every app operation acquires this row inside a transaction, keeping roster reads and job reads consistent across processes. Employee edits and payroll synchronization commit together. Existing job/revision checks reject stale browser changes. Upload replaces the active job; Exit clears it. There is no payroll history feature.

## Migration and deployment status

The 26 local employees were imported into the supplied Neon database and a repeat check skipped all 26 as identical. No active job file was present. Local files remain backups and are ignored by Git. Their previous versions remain recoverable from Git history. Production host selection and application deployment are deferred.

The old file-store process lock and PAYROLL_DATA_DIRECTORY setting have been removed. Database transactions now coordinate multiple Node processes. Each transaction releases its connection in finally; credentials are server-only. Keep an independent database backup/restore policy before production cutover. This project uses Node runtime route handlers for PDF parsing and database transactions.

## Editing and downloading

- Salary, shift, daily rate, attendance counts, and total hours are shared between base and overtime payroll.
- Increasing Present reduces Absent by the same amount, and vice versa. Changing Holidays opens a dialog asking you to reconcile Present and Absent so the counts total the month's days.
- Editing an upstream input recalculates dependent totals, replacing older manual overrides on those totals. Unrelated overrides remain. Reset restores the calculated value.
- Downloads save the focused field and wait for pending changes. Invalid or failed edits block downloading and show an error. Another tab's changes produce a conflict message instead of overwriting them; reload to work from the latest payroll.
- Employees in the master but missing from the upload remain visible as blank rows in both workbooks. Base payroll can be entered manually from the Base payroll page; attendance must be supplied to calculate overtime payroll.
- On Base payroll, choose **Enter payroll manually** for a missing-upload employee to enable direct edits to that employee's payroll values. This does not create, change, or mark attendance as uploaded; review the initialized values before downloading.
- A monthly count adjustment does not invent daily punches or overtime hours. Correct daily records or edit overtime hours separately when needed.

Attendance imports read the register's field labels, supporting both six-field reports without Shift/OT and eight-field reports. Blank In/Out positions remain blank. After updating from the older parser, re-upload the original register to replace incorrectly parsed values; existing saved payroll edits are not overwritten automatically. Genuine missing punches remain highlighted for correction before calculation.

See [the payroll audit](docs/payroll-audit.md) for formulas and prior findings, and [Neon verification](docs/neon-verification.md) for migration and test results.

## Verify

```powershell
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run test
npm.cmd run build
```

## Database and browser tests

```powershell
npm.cmd test
npm.cmd exec playwright install chromium
npm.cmd run build
npm.cmd run test:e2e
```

Tests prefer TEST_DATABASE_URL (a dedicated Neon test branch is recommended). If only DATABASE_URL is available, tests create a unique payroll_test_<random> schema on that database, run migrations there, and delete only that schema afterward. They never truncate public tables. Test workers use separate schemas, including the real HTTP/browser app. Do not set PAYROLL_TEST_SCHEMA for normal application use; it is a private test-harness setting. Stop leftover test servers before rerunning E2E; existing servers are never reused. The browser suite runs the built app on loopback port 3200 and stores failure evidence under ignored test-results/.

Database tests require a real connection and fail if unavailable; they are not silently skipped. The supplied connection currently allows schema creation. To enforce separation with database permissions as well, configure a dedicated TEST_DATABASE_URL before running in CI. Raw test errors can contain SQL diagnostics; never attach raw connection strings to bug reports.
